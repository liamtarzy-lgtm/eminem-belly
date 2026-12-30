import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

const guest = "guest_00000000-0000-4000-8000-000000000000";
const account = "reader";
const kind = "books" as const;

test("signing in with a guest library", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { users, screenTitles, screenRankings, screenQueue } = schema;
  const { claimGuest } = await import("@/lib/guest");
  const { saveGoodreads } = await import("@/lib/books/import");
  const {
    getOwnScreenRanking, getScreenRanking, getScreenQueue, startScreenRerank, placeScreenTitle,
  } = await import("@/lib/screen/data");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));
  t.beforeEach(async () => {
    await db.delete(users);
    await db.delete(screenTitles);
    await db.insert(users).values([{ id: account }, { id: guest }, { id: "other" }]);
  });

  await t.test("a new account resumes a guest rerank with the same private stars and pending order", async () => {
    await saveGoodreads(guest, ["One", "Two", "Three", "Four"].map((title, i) => ({
      title, author: "A. Writer", isbn: null, year: null, rating: 5 - i,
    })));
    const list = await getOwnScreenRanking(guest, kind);
    assert(await startScreenRerank(guest, kind, list.map((item) => item.id), list.map(() => null)));
    const ranked = await getOwnScreenRanking(guest, kind);
    const pending = await getScreenQueue(guest, kind);
    assert.equal(pending.length, 3);
    await claimGuest(guest, account);
    assert.deepEqual(await getScreenQueue(account, kind), pending);
    assert.deepEqual(await getOwnScreenRanking(account, kind), ranked);
    assert.deepEqual(await getScreenQueue(guest, kind), []);
    assert.deepEqual(await getOwnScreenRanking(guest, kind), []);
    assert(await placeScreenTitle(account, kind, pending[0], 1, [ranked[0].id]));
    assert.equal((await getOwnScreenRanking(account, kind))[1].goodreadsRating, pending[0].goodreadsRating);
    assert.deepEqual(await getScreenQueue(account, kind), pending.slice(1));
    assert.ok((await getScreenRanking(account, kind)).every((row) => !("goodreadsRating" in row)));
  });

  await t.test("matches editions across both lists and queues, filling only missing account stars", async () => {
    const books = [
      ["a", "First"], ["b", "Second"], ["c", "Third"], ["d", "Fourth"],
      ["ag", "First (My series, #1)"], ["bg", "SECOND"], ["cg", "Third"],
      ["e", "Fifth"], ["f", "Sixth"], ["eg", "Fifth"],
    ];
    await db.insert(screenTitles).values(books.map(([id, title]) => ({
      kind, id, title, author: "A. Writer", genres: [],
    })));
    await db.insert(screenRankings).values([
      { userId: account, kind, titleId: "a", position: 1 },
      { userId: account, kind, titleId: "b", position: 2, goodreadsRating: 2 },
      { userId: guest, kind, titleId: "cg", position: 1, goodreadsRating: 5 },
      { userId: guest, kind, titleId: "bg", position: 2, goodreadsRating: 4, tieGroup: "tie" },
      { userId: guest, kind, titleId: "e", position: 3, tieGroup: "tie" },
    ]);
    await db.insert(screenQueue).values([
      { userId: guest, kind, titleId: "ag", goodreadsRating: 1 },
      { userId: guest, kind, titleId: "d", goodreadsRating: 4 },
      { userId: guest, kind, titleId: "f", goodreadsRating: 3 },
      { userId: guest, kind, titleId: "eg", goodreadsRating: 2 },
      { userId: account, kind, titleId: "c" },
      { userId: account, kind, titleId: "d", goodreadsRating: 1 },
      { userId: "other", kind, titleId: "cg", goodreadsRating: 3 },
    ]);
    await claimGuest(guest, account);
    const ranked = await getOwnScreenRanking(account, kind);
    assert.deepEqual(ranked.map((row) => [row.id, row.goodreadsRating]), [["a", 1], ["b", 2], ["e", 2]]);
    assert.equal(ranked[2].tieGroup, null);
    const queued = await getScreenQueue(account, kind);
    assert.deepEqual(queued.map((row) => [row.id, row.goodreadsRating]), [["c", 5], ["d", 1], ["f", 3]]);
    assert.equal((await getScreenQueue("other", kind))[0].goodreadsRating, 3);
    const remaining = await db.select({ id: screenTitles.id }).from(screenTitles);
    assert.deepEqual(remaining.map(({ id }) => id).sort(), ["a", "b", "c", "cg", "d", "e", "f"]);
  });

  await t.test("signed-out imports fill a short account title without appending the subtitle", async () => {
    const book = { id: "manual", title: "Einstein", author: "Walter Isaacson", year: 2007, poster: null, genres: [] };
    assert(await placeScreenTitle(account, kind, book, 0, []));
    await saveGoodreads(guest, [{ title: "Einstein: His Life and Universe", author: book.author, year: null, isbn: null, rating: 5 }]);
    await claimGuest(guest, account);
    assert.deepEqual((await getOwnScreenRanking(account, kind)).map(b => [b.id, b.goodreadsRating]), [["manual", 5]]);
  });

  await t.test("queued series and seasons take precedence and other waiting titles survive", async () => {
    const shows = ["tt5673782", "tt5673782:s1", "tt5673782:s2", "tt2802850", "tt2802850:s1"];
    await db.insert(screenTitles).values([
      ...shows.map((id) => ({ id, title: id, kind: "shows" as const, genres: [] })),
      { id: "tt5673782", title: "Movie", kind: "movies", genres: [] },
    ]);
    await db.insert(screenRankings).values([
      { userId: guest, kind: "shows", titleId: "tt5673782", position: 1 },
      { userId: account, kind: "shows", titleId: "tt2802850", position: 1 },
    ]);
    await db.insert(screenQueue).values([
      { userId: account, kind: "shows", titleId: "tt5673782:s1" },
      { userId: guest, kind: "shows", titleId: "tt5673782:s2" },
      { userId: guest, kind: "shows", titleId: "tt2802850:s1" },
      { userId: guest, kind: "movies", titleId: "tt5673782" },
      { userId: "other", kind: "shows", titleId: "tt2802850:s1" },
    ]);
    await claimGuest(guest, account);
    assert.deepEqual((await getScreenRanking(account, "shows")).map((row) => row.id), ["tt2802850"]);
    assert.deepEqual((await getScreenQueue(account, "shows")).map((row) => row.id), [
      "tt5673782:s1", "tt5673782:s2",
    ]);
    assert.equal((await getScreenQueue(account, "movies"))[0].id, "tt5673782");
    assert.equal((await getScreenQueue("other", "shows"))[0].id, "tt2802850:s1");
  });
});
