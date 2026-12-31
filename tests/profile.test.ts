import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { openMusicPath, profileListPath, profilePath, tasteCardPath } from "@/lib/friends/links";
import { overallUnlock } from "@/lib/friends/overall-unlock";

test("profile links keep the selected list and route the owner to their own rankings", () => {
  const id = "a/b?c";
  assert.equal(openMusicPath("a:13", "browse"), "/list/open?list=a%3A13&view=browse");
  assert.equal(profilePath(id), "/friends/a%2Fb%3Fc");
  assert.equal(tasteCardPath(id), "/friends/a%2Fb%3Fc#taste-card");
  assert.equal(profileListPath(id, "a:13"), "/share/a%2Fb%3Fc?list=a%3A13");
  assert.equal(profileListPath(id, "all"), "/share/a%2Fb%3Fc?list=all");
  assert.equal(profileListPath(id, "a:13", true), "/list/open?list=a%3A13");
  assert.equal(profileListPath(id, "all", true), "/list/open?list=all");
  for (const kind of ["movies", "shows", "books"] as const) {
    assert.equal(profileListPath(id, kind), `/friends/a%2Fb%3Fc/${kind}`);
    assert.equal(profileListPath(id, kind, true), `/${kind}?view=list`);
  }
});

test("ranking profiles and friend summaries", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getRankingProfile, getFriendSummaries, getSharedProfile, getOwnerTasteProgress } = await import("@/lib/friends/profile");
  const { saveProfileSettings, setProfileSharing } = await import("@/lib/friends/profile-settings");
  const { removeFriend } = await import("@/lib/friends/data");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));

  const image = "https://lh3.googleusercontent.com/avatar=s96-c";
  await db.insert(schema.users).values([
    { id: "me", name: "Me" },
    { id: "liam", name: "Liam", image },
    { id: "new", name: "private@example.org", image: "https://example.org/private" },
    { id: "pending" },
    { id: "stranger" },
    { id: "guest_123" },
  ]);
  await db.insert(schema.friendships).values([
    { userA: "liam", userB: "me", senderId: "liam", listKey: "a:2" },
    { userA: "me", userB: "new", senderId: "me", listKey: "" },
    { userA: "guest_123", userB: "stranger", senderId: "stranger", listKey: "" },
  ]);
  await db.insert(schema.friendRequests).values({
    id: "request", userA: "me", userB: "pending", senderId: "pending",
  });
  await db.insert(schema.artists).values([
    { id: 1, name: "Eminem", deezerArtistId: 13, pictureUrl: "artist" },
    { id: 2, name: "Zed", deezerArtistId: 2 },
    { id: 3, name: "alpha", deezerArtistId: 3 },
  ]);
  await db.insert(schema.songs).values(
    ["One", "Two", "Three", "Four", "Five"].map((title, i) => ({
      id: i + 1, title, primaryArtist: "Artist", eminemRole: "primary" as const, artUrl: `cover-${i + 1}`,
    })),
  );
  const placements = (userId: string, listKey: string, ids: number[]) =>
    ids.map((songId, i) => ({ userId, listKey, songId, position: i + 1 }));
  await db.insert(schema.rankings).values([
    ...placements("liam", "a:1", [2, 1, 3]),
    ...placements("liam", "a:2", [4]),
    ...placements("liam", "a:3", [5]),
    ...placements("liam", "all", [3, 4]),
    ...placements("me", "a:1", [1, 2]),
    ...placements("me", "a:2", [4]),
    ...placements("me", "all", [2, 1, 4]),
    ...placements("pending", "a:1", [1]),
  ]);
  await db.insert(schema.screenTitles).values([
    { kind: "shows", id: "1", title: "Series", poster: "series", genres: [] },
    { kind: "movies", id: "1", title: "Film", poster: "film", genres: [] },
    { kind: "movies", id: "2", title: "Sequel", genres: [] },
    { kind: "books", id: "1", title: "Novel", author: "Author", poster: "cover", genres: [] },
  ]);
  await db.insert(schema.screenRankings).values([
    { userId: "liam", kind: "movies", titleId: "2", position: 2 },
    { userId: "liam", kind: "movies", titleId: "1", position: 1 },
    { userId: "liam", kind: "shows", titleId: "1", position: 1 },
    { userId: "liam", kind: "books", titleId: "1", position: 1, goodreadsRating: 4 },
    { userId: "me", kind: "movies", titleId: "1", position: 1 },
  ]);

  await t.test("the Friends teaser matches the signed-in profile, including for an empty account", async () => {
    for (const id of ["liam", "new", "me"]) {
      const profile = await getRankingProfile(id, id);
      assert.ok(profile);
      const { nextArtist, ...progress } = overallUnlock(profile);
      assert.deepEqual(await getOwnerTasteProgress(id), {
        ...progress, nextArtist: nextArtist && { key: nextArtist.key, label: nextArtist.label, count: nextArtist.count },
      });
    }
    assert.equal(await getOwnerTasteProgress("guest_123"), null);
    assert.equal(await getOwnerTasteProgress(""), null);
  });

  await t.test("anonymous, pending and unrelated viewers have no access", async () => {
    for (const id of ["", "pending", "stranger"]) {
      assert.equal(await getRankingProfile(id, "me"), null);
      assert.equal(await getRankingProfile("me", id), null);
    }
    assert.deepEqual(await getFriendSummaries("pending"), []);
  });

  await t.test("guests never appear even with a stale friendship", async () => {
    assert.equal(await getRankingProfile("guest_123", "guest_123"), null);
    assert.equal(await getRankingProfile("guest_123", "stranger"), null);
    assert.equal(await getRankingProfile("stranger", "guest_123"), null);
    assert.deepEqual(await getFriendSummaries("guest_123"), []);
    assert.deepEqual(await getFriendSummaries("stranger"), []);
  });

  await t.test("summary counts each list once and excludes All songs from artist overlap", async () => {
    assert.deepEqual(await getFriendSummaries("me"), [
      { id: "liam", name: "Liam", image, listCount: 7, commonArtists: 2 },
      { id: "new", name: "SongRanker user", image: null, listCount: 0, commonArtists: 0 },
    ]);
  });

  await t.test("self sees deduplicated totals, first picks and ordered lists without comparisons", async () => {
    const profile = await getRankingProfile("liam", "liam");
    assert.ok(profile?.own);
    assert.equal(profile.overlap, null);
    assert.deepEqual(profile.counts, { songs: 5, movies: 2, shows: 1, books: 1 });
    assert.deepEqual(profile.artists, [
      { key: "a:1", label: "Eminem", count: 3, first: "Two", pictureUrl: "artist" },
      { key: "a:3", label: "alpha", count: 1, first: "Five", pictureUrl: null },
      { key: "a:2", label: "Zed", count: 1, first: "Four", pictureUrl: null },
    ]);
    assert.deepEqual(profile.general, [
      { key: "all", label: "All songs", count: 2, first: "Three · Artist", pictureUrl: "cover-3" },
      { key: "books", label: "Books", count: 1, first: "Novel · Author", pictureUrl: "cover" },
      { key: "movies", label: "Movies", count: 2, first: "Film", pictureUrl: "film" },
      { key: "shows", label: "TV shows", count: 1, first: "Series", pictureUrl: "series" },
    ]);
  });

  await t.test("empty friends retain a private profile with zero overlap", async () => {
    assert.deepEqual(await getRankingProfile("me", "new"), {
      id: "new", own: false, name: "SongRanker user", image: null, bio: "", editor: null,
      counts: { songs: 0, movies: 0, shows: 0, books: 0 }, artists: [], general: [],
      overlap: { songs: 0, movies: 0, shows: 0, books: 0, common: [], sameTop: null, highlights: [] },
    });
  });

  await t.test("a screen-only friend gains a list without adding music or common artists", async () => {
    await db.insert(schema.screenRankings).values({
      userId: "new", kind: "shows", titleId: "1", position: 1,
    });
    const friend = (await getFriendSummaries("me")).find(({ id }) => id === "new");
    assert.equal(friend?.listCount, 1);
    assert.equal(friend.commonArtists, 0);
    const profile = await getRankingProfile("me", "new");
    assert.deepEqual(profile?.counts, { songs: 0, movies: 0, shows: 1, books: 0 });
    assert.deepEqual(profile?.artists, []);
    assert.deepEqual(profile?.general.map(({ key }) => key), ["shows"]);
  });

  await t.test("both people must have a unique most-ranked artist for sameTop", async () => {
    const profile = await getRankingProfile("me", "liam");
    assert.ok(profile?.overlap);
    assert.equal(profile.own, false);
    const { songs, movies, shows, common, sameTop } = profile.overlap;
    assert.deepEqual({ songs, movies, shows }, { songs: 3, movies: 1, shows: 0 });
    assert.deepEqual(common.map((list) => list.key), ["a:1", "a:2"]);
    assert.deepEqual(sameTop, profile.artists[0]);
    assert.equal((await getRankingProfile("liam", "me"))?.overlap?.sameTop?.key, "a:1");

    // Both sorting rules still put Eminem first, but the viewer now has a tie.
    await db.insert(schema.rankings).values({ userId: "me", listKey: "a:2", songId: 5, position: 2 });
    assert.equal((await getRankingProfile("me", "liam"))?.overlap?.sameTop, null);
    assert.equal((await getRankingProfile("liam", "me"))?.overlap?.sameTop, null);

    // Two different artists with the same number of placements aren't a match either.
    await db.insert(schema.rankings).values({ userId: "me", listKey: "a:2", songId: 3, position: 3 });
    assert.equal((await getRankingProfile("me", "liam"))?.overlap?.sameTop, null);
  });

  await t.test("a profile link grants scoped access and never exposes owner settings or friends", async () => {
    const form = new FormData();
    form.set("bio", "I grew up on mixtapes.");
    form.set("avatar", "initials");
    await saveProfileSettings("liam", form);
    assert.equal(await getSharedProfile("liam", "stranger"), null);
    const token = await setProfileSharing("liam", true);
    assert.ok(token);
    const publicView = await getSharedProfile(token, null);
    assert.ok(publicView);
    assert.equal(publicView.bio, form.get("bio"));
    assert.equal(publicView.image, null);
    assert.equal(publicView.editor, null);
    assert.equal(publicView.overlap, null);
    assert.deepEqual(publicView.general.find((list) => list.key === "books"), {
      key: "books", label: "Books", count: 1, first: "Novel · Author", pictureUrl: "cover",
    });
    assert.equal((await getSharedProfile(token, "guest_123"))?.overlap, null);
    assert.equal((await getSharedProfile(token, "pending"))?.overlap?.songs, 1);
    assert.equal(await getRankingProfile("pending", "liam"), null);
    assert.equal((await getRankingProfile("liam", "liam"))?.editor?.shareToken, token);
    assert.ok(!JSON.stringify(await getRankingProfile("me", "liam")).includes(token));
    assert.equal((await getFriendSummaries("me"))[0].image, null);
    assert.equal(profileListPath("liam", "movies", false, token), `/p/${token}/movies`);
    assert.equal(profileListPath("liam", "books", false, token), `/p/${token}/books`);
    await setProfileSharing("liam", false);
    assert.equal(await getSharedProfile(token, "pending"), null);
    assert.equal((await getRankingProfile("me", "liam"))?.bio, form.get("bio"));
  });

  await t.test("removing a friend immediately revokes access in both directions", async () => {
    await removeFriend("liam", "me");
    assert.equal(await getRankingProfile("liam", "me"), null);
    assert.equal(await getRankingProfile("me", "liam"), null);
    assert.deepEqual(await getFriendSummaries("liam"), []);
    assert.deepEqual((await getFriendSummaries("me")).map(({ id }) => id), ["new"]);
  });
});
