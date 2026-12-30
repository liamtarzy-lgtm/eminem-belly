import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("public ranking boundaries", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getVisibility, isScope, setVisibility } = await import("@/lib/friends/visibility");
  const { getPublicProfile, getRankingProfile, getSharedProfile, getFriendSummaries } = await import("@/lib/friends/profile");
  const { setProfileSharing } = await import("@/lib/friends/profile-settings");
  const { publicRankingPaths } = await import("@/lib/friends/public-pages");
  const { resolveSharedSong } = await import("@/lib/ranking/shared");
  const { createInvite, findInvite } = await import("@/lib/friends/data");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values([
    { id: "alice", name: "Alice", email: "never-public@example.org" },
    { id: "bob", name: "Bob" },
    { id: "guest_123" },
    { id: "empty" },
  ]);
  await db.insert(schema.friendships).values({ userA: "alice", userB: "bob", listKey: "a:1", senderId: "alice" });
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem" },
    { id: 2, deezerArtistId: 1, name: "The Beatles" },
  ]);
  await db.insert(schema.songs).values(["Stan", "Yesterday", "Hey Jude"].map((title, i) => ({
    id: i + 1, primaryArtist: "Artist", title, eminemRole: "primary" as const,
  })));
  await db.insert(schema.screenTitles).values([
    { id: "b", title: "A novel", genres: [], kind: "books" },
    { id: "m", title: "A movie", genres: [], kind: "movies" },
  ]);
  for (const userId of ["alice", "bob", "guest_123"]) {
    await db.insert(schema.rankings).values([
      { userId, listKey: "a:1", position: 1, songId: 1 },
      { userId, listKey: "a:2", position: 1, songId: 2 },
      { userId, listKey: "a:2", position: 2, songId: 3 },
      { userId, listKey: "all", position: 1, songId: 1 },
    ]);
    await db.insert(schema.screenRankings).values([
      { userId, kind: "books", titleId: "b", position: 1, goodreadsRating: 5 },
      { userId, kind: "movies", titleId: "m", position: 1 },
    ]);
  }
  const alicePaths = async () => (await publicRankingPaths(100)).filter((url) => url.includes("alice"));
  const shared = () => resolveSharedSong(null, { accountId: null, ownerId: "alice", listKey: "a:2", songId: 2 });

  await t.test("only valid scopes, real accounts, and populated public lists are discoverable", async () => {
    for (const value of ["saved", "a:01", "a:0", "a:123x", "all ", "", {}, null]) assert.equal(isScope(value), false);
    assert.equal(await setVisibility("guest_123", "books", "public"), false);
    assert.equal(await setVisibility("alice", "a:999", "private"), false);
    for (const id of ["guest_123", "missing", ""]) {
      assert.equal(await getPublicProfile(id, null), null);
      assert.equal((await getVisibility(id, "all")).audience, "private");
    }
    assert.deepEqual(await getVisibility("alice", "movies"), { audience: "public", profile: "public" });
    const profile = await getPublicProfile("alice", null);
    assert.ok(profile && !profile.own && !profile.editor && !profile.overlap);
    assert.doesNotMatch(JSON.stringify(profile), /never-public|goodreadsRating|shareToken/);
    assert.deepEqual(profile.counts, { songs: 3, books: 1, movies: 1, shows: 0 });
    assert.deepEqual(await alicePaths(), [
      "/u/alice", "/share/alice", "/share/alice?list=a%3A2", "/share/alice?list=all", "/u/alice/books", "/u/alice/movies",
    ]);
    assert.doesNotMatch((await publicRankingPaths(100)).join(" "), /guest_|empty/);
    assert.equal((await publicRankingPaths(3)).length, 3);
    assert.equal((await shared()).kind, "start");
  });

  const token = await setProfileSharing("alice", true);
  assert.ok(token);
  await t.test("private lists disappear from links, actions, comparisons and counts, including for friends", async () => {
    const invite = await createInvite("alice", "books");
    assert.ok(await setVisibility("alice", "a:2", "private"));
    assert.ok(await setVisibility("alice", "books", "private"));
    assert.equal(await findInvite(invite), null);
    assert.equal((await shared()).kind, "unavailable");
    assert.equal((await getVisibility("alice", "books")).audience, "private");
    for (const profile of [
      await getPublicProfile("alice", "bob"), await getRankingProfile("bob", "alice"), await getSharedProfile(token, "bob"),
    ]) {
      assert.ok(profile?.overlap);
      assert.deepEqual(profile.counts, { songs: 1, books: 0, movies: 1, shows: 0 });
      assert.equal(profile.overlap.songs, 1);
      assert.equal(profile.overlap.books, 0);
      assert.doesNotMatch(JSON.stringify(profile), /Yesterday|A novel|Beatles|a:2/);
    }
    assert.equal((await getFriendSummaries("bob"))[0].listCount, 3);
    assert.equal((await getRankingProfile("alice", "alice"))?.counts.songs, 3);
    assert.equal((await getPublicProfile("alice", "alice"))?.counts.songs, 1);
    assert.deepEqual(await alicePaths(), ["/u/alice", "/share/alice", "/share/alice?list=all", "/u/alice/movies"]);
  });

  await t.test("old unlisted items retain their prior audience without appearing on a public page", async () => {
    await db.insert(schema.rankingVisibility).values({ userId: "alice", scope: "movies", audience: "unlisted" });
    assert.equal((await getSharedProfile(token, "bob"))?.counts.movies, 1);
    assert.equal((await getRankingProfile("bob", "alice"))?.counts.movies, 1);
    assert.equal((await getPublicProfile("alice", "bob"))?.overlap?.movies, 0);
    assert.equal((await getPublicProfile("alice", null))?.counts.movies, 0);
    assert.deepEqual(await alicePaths(), ["/u/alice", "/share/alice", "/share/alice?list=all"]);
    await db.insert(schema.rankingVisibility).values({ userId: "alice", scope: "profile", audience: "unlisted" });
    assert.equal(await getPublicProfile("alice", null), null);
    assert.ok(await getSharedProfile(token, null));
    assert.deepEqual(await alicePaths(), ["/share/alice", "/share/alice?list=all"]);
  });

  await t.test("a private profile overrides all lists, revokes tokens, and preserves individual settings", async () => {
    const invite = await createInvite("alice", "a:1");
    assert.ok(await setVisibility("alice", "profile", "private"));
    assert.equal((await getVisibility("alice", "movies")).audience, "private");
    assert.equal(await setVisibility("alice", "movies", "public"), false);
    assert.equal((await getVisibility("alice", "shows")).ifPublished, "public");
    assert.equal(await setVisibility("alice", "shows", "private"), true);
    assert.equal(await getSharedProfile(token, "bob"), null);
    assert.equal(await getPublicProfile("alice", "bob"), null);
    assert.equal(await getRankingProfile("bob", "alice"), null);
    assert.ok((await getRankingProfile("alice", "alice"))?.own);
    assert.deepEqual(await alicePaths(), []);
    const [summary] = await getFriendSummaries("bob");
    assert.equal(summary.private, true);
    assert.equal(summary.listCount, 0);
    assert.equal(summary.commonArtists, 0);
    assert.ok(await setVisibility("alice", "profile", "public"));
    assert.equal((await getVisibility("alice", "shows")).audience, "private");
    assert.equal(await findInvite(invite), null);
    assert.equal(await getSharedProfile(token, null), null);
    assert.deepEqual(await alicePaths(), ["/u/alice", "/share/alice", "/share/alice?list=all"]);
    assert.ok(await setVisibility("alice", "books", "public"));
    assert.equal((await getPublicProfile("alice", null))?.counts.books, 1);
  });
});
