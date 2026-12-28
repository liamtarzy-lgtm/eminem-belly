import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("friend profile matches", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getProfileMatches } = await import("@/lib/friends/profile-matches");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values(
    ["me", "friend", "empty", "guest_1", "other", "sparse", "late"].map((id) => ({ id })),
  );
  await db.insert(schema.artists).values({ id: 1, deezerArtistId: 13, name: "Artist" });
  await db.insert(schema.songs).values(
    Array.from({ length: 15 }, (_, i) => ({
      id: i + 1, primaryArtist: "Artist", title: `Song ${i + 1}`, eminemRole: "primary" as const,
      artUrl: i === 1 ? "cover" : null,
    })),
  );
  await db.insert(schema.rankings).values([
    { userId: "me", listKey: "a:1", songId: 1, position: 1, tiedWithSongId: 2 },
    { userId: "me", listKey: "a:1", songId: 2, position: 2 },
    { userId: "me", listKey: "a:1", songId: 3, position: 3 },
    { userId: "me", listKey: "all", songId: 3, position: 1 },
    { userId: "friend", listKey: "a:1", songId: 3, position: 1 },
    { userId: "friend", listKey: "a:1", songId: 2, position: 2 },
    { userId: "friend", listKey: "all", songId: 1, position: 1 },
    { userId: "friend", listKey: "all", songId: 3, position: 2 },
    { userId: "guest_1", listKey: "a:1", songId: 1, position: 1 },
  ]);

  await t.test("empty profiles, guests on either side and self comparisons", async () => {
    const empty = { songs: 0, movies: 0, shows: 0, books: 0, highlights: [] };
    for (const id of ["", "me", "guest_1", "empty"]) {
      assert.deepEqual(await getProfileMatches("me", id), empty);
      assert.deepEqual(await getProfileMatches(id, "me"), empty);
    }
  });

  await t.test("counts distinct songs across lists but compares ranks on the same list", async () => {
    assert.deepEqual(await getProfileMatches("me", "friend"), {
      songs: 3, movies: 0, shows: 0, books: 0,
      highlights: [{
        key: "a:1", title: "Song 2", subtitle: "Artist", pictureUrl: "cover",
        viewerRank: 1, ownerRank: 2,
      }],
    });
  });

  await t.test("matches exact screen IDs and sorts a single favorite per category", async () => {
    await db.insert(schema.screenTitles).values([
      { kind: "movies", id: "m", title: "Shared film", genres: [], year: 2010, poster: "poster" },
      { kind: "movies", id: "x", title: "Second film", genres: [] },
      { kind: "movies", id: "y", title: "Other film", genres: [] },
      { kind: "shows", id: "y", title: "Other show", genres: [] },
      { kind: "shows", id: "s", title: "Shared series", genres: [], year: 2009 },
      { kind: "shows", id: "s:1", title: "Season 1", genres: [] },
      { kind: "shows", id: "s:2", title: "Season 2", genres: [] },
      { kind: "books", id: "m", title: "Novel", author: "Writer", genres: [], poster: "cover" },
      { kind: "books", id: "s", title: "Story", genres: [] },
    ]);
    await db.insert(schema.screenRankings).values([
      { userId: "me", kind: "movies", titleId: "y", position: 1, tieGroup: "a" },
      { userId: "me", kind: "movies", titleId: "m", position: 2, tieGroup: "a" },
      { userId: "me", kind: "movies", titleId: "x", position: 3 },
      { userId: "friend", kind: "movies", titleId: "m", position: 1 },
      { userId: "friend", kind: "movies", titleId: "x", position: 2 },
      { userId: "me", kind: "shows", titleId: "s:1", position: 1 },
      { userId: "me", kind: "shows", titleId: "s", position: 2 },
      { userId: "friend", kind: "shows", titleId: "s:2", position: 1, tieGroup: "b" },
      { userId: "friend", kind: "shows", titleId: "y", position: 2, tieGroup: "b" },
      { userId: "friend", kind: "shows", titleId: "s", position: 3 },
      { userId: "me", kind: "books", titleId: "m", position: 1, goodreadsRating: 5 },
      { userId: "friend", kind: "books", titleId: "s", position: 1 },
      { userId: "friend", kind: "books", titleId: "m", position: 2, goodreadsRating: 3 },
    ]);
    assert.deepEqual(await getProfileMatches("me", "friend"), {
      songs: 3, movies: 2, shows: 1, books: 1,
      highlights: [
        { key: "movies", title: "Shared film", subtitle: "Movie · 2010", pictureUrl: "poster", viewerRank: 1, ownerRank: 1 },
        { key: "books", title: "Novel", subtitle: "Book · Writer", pictureUrl: "cover", viewerRank: 1, ownerRank: 2 },
        { key: "a:1", title: "Song 2", subtitle: "Artist", pictureUrl: "cover", viewerRank: 1, ownerRank: 2 },
        { key: "shows", title: "Shared series", subtitle: "TV show · 2009", pictureUrl: null, viewerRank: 2, ownerRank: 3 },
      ],
    });
  });

  await t.test("lone picks count, but only meaningful top-ten ranks get featured", async () => {
    await db.insert(schema.rankings).values([
      { userId: "sparse", listKey: "all", songId: 12, position: 1 },
      { userId: "sparse", listKey: "all", songId: 11, position: 2 },
      ...Array.from({ length: 12 }, (_, i) => ({
        userId: "other", listKey: "all", songId: i + 1, position: (i + 1) * 5,
        tiedWithSongId: i === 10 ? 10 : null,
      })),
    ]);
    await db.insert(schema.screenRankings).values([
      { userId: "other", kind: "movies", titleId: "x", position: 1 },
      { userId: "sparse", kind: "movies", titleId: "x", position: 1 },
    ]);
    assert.deepEqual(await getProfileMatches("other", "sparse"), {
      songs: 2, movies: 1, shows: 0, books: 0,
      highlights: [{
        key: "all", title: "Song 11", subtitle: "All songs", pictureUrl: null,
        viewerRank: 10, ownerRank: 2,
      }],
    });

    await db.insert(schema.rankings).values([
      { userId: "late", listKey: "all", songId: 12, position: 1 },
      { userId: "late", listKey: "a:99", songId: 1, position: 1 },
      { userId: "other", listKey: "a:99", songId: 1, position: 1 },
      { userId: "other", listKey: "a:99", songId: 2, position: 2 },
    ]);
    await db.insert(schema.screenRankings).values([
      { userId: "late", kind: "movies", titleId: "x", position: 1 },
      { userId: "late", kind: "movies", titleId: "y", position: 2 },
    ]);
    // A #12 pick and a missing artist both count without producing a broken
    // link. A missing release year leaves a plain category label.
    assert.deepEqual(await getProfileMatches("late", "other"), {
      songs: 2, movies: 1, shows: 0, books: 0,
      highlights: [{
        key: "movies", title: "Second film", subtitle: "Movie", pictureUrl: null,
        viewerRank: 1, ownerRank: 1,
      }],
    });
  });
});
