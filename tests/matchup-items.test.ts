import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("matchup snapshots use only catalog data, in the order shown", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  t.after(() => db.$client.close());
  const { resolveMatchupItems } = await import("@/lib/matchups/items");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));

  await db.insert(schema.songs).values([
    { id: 1, title: "First", primaryArtist: "Artist A", eminemRole: "primary" },
    { id: 2, title: "Second", primaryArtist: "Artist B", eminemRole: "feature", deezerTrackId: 33 },
  ]);
  assert.deepEqual(await resolveMatchupItems("songs", "2", "1"), [
    { id: "2", title: "Second", subtitle: "Artist B", image: null, hasPreview: true },
    { id: "1", title: "First", subtitle: "Artist A", image: null, hasPreview: false },
  ]);
  for (const other of ["1", "01", "2.0", "3", "tt1375666", "9007199254740992"]) {
    assert.equal(await resolveMatchupItems("songs", "1", other), null);
  }

  const bookId = "book:" + "a".repeat(32);
  const importedDune = "book:" + "b".repeat(32);
  await db.insert(schema.screenTitles).values([
    { kind: "shows", id: "tt2802850:s1", title: "Fargo · Season 1", year: 2014, genres: ["Drama"] },
    { kind: "books", id: bookId, title: "Imported", author: "Writer", year: 2020, genres: [] },
    { kind: "books", id: importedDune, title: "Dune (Dune, #1)", author: "Frank Herbert", genres: [] },
  ]);
  const shows = await resolveMatchupItems("shows", "tt0903747", "tt2802850:s1");
  assert.equal(shows?.[0].title, "Breaking Bad");
  assert.deepEqual(shows?.[1], {
    id: "tt2802850:s1", title: "Fargo · Season 1", subtitle: "2014", image: null, hasPreview: true,
  });
  assert.equal(await resolveMatchupItems("movies", "tt1375666", "tt2802850:s1"), null);
  const movies = await resolveMatchupItems("movies", "tt1375666", "tt0468569");
  assert.deepEqual(movies?.map((item) => item.title), ["Inception", "The Dark Knight"]);

  await db.insert(schema.users).values({ id: "reader" });
  await db.insert(schema.screenQueue).values({
    userId: "reader", kind: "books", titleId: bookId, goodreadsRating: 5,
  });
  const books = await resolveMatchupItems("books", "OL893414W", bookId);
  assert.equal(books?.[0].subtitle, "Frank Herbert");
  assert.deepEqual(books?.[1], {
    id: bookId, title: "Imported", subtitle: "Writer", image: null, hasPreview: false,
  });
  assert.equal(await resolveMatchupItems("books", "tt0903747", bookId), null);
  assert.equal(await resolveMatchupItems("books", "OL893414W", importedDune), null);
  assert.equal((await db.select().from(schema.screenTitles)).length, 3);
});
