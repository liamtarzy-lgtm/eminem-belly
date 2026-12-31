import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { parseGoodreads, type RatedBook } from "@/lib/books/goodreads";
import { duplicateBooks } from "@/lib/books/duplicates";
import { starterBook } from "@/lib/books/catalog";
import { withScreenRanks } from "@/lib/screen/placement";
import { rankingNavigation } from "@/lib/screen/navigation";

test("parses personal stars from Goodreads, excluding notes, library fields, duplicates and unrated works", async () => {
  const csv = [
    '\uFEFFBook Id,Title,Author,ISBN,ISBN13,My Rating,Average Rating,Original Publication Year,My Review',
    '1,"Dune (Dune, #1)",Frank Herbert,,"=""9780441172719""",4,4.8,1965,"private,\r\nmultiline ""text"""',
    '2,Untouched Book,A Writer,,,0,5,2022,',
    '3,"The ""Other"" Book",Q. Writer,"=""015123455X""",,5,3.1,,',
    '4,Dune,Frank Herbert,,,1,4,1965,',
    '5,Dune,Different Author,,="9780441172719",2,5,2001,',
    '6,Invalid,Somebody,,,6,3,1999,',
  ].join("\r\n");
  const { books, skipped } = await parseGoodreads(csv);
  assert.equal(skipped, 3);
  assert.deepEqual(books, [
    { title: 'The "Other" Book', author: "Q. Writer", rating: 5, isbn: "015123455X", year: null },
    { title: "Dune (Dune, #1)", author: "Frank Herbert", rating: 4, isbn: "9780441172719", year: 1965 },
    { title: "Dune", author: "Different Author", rating: 2, isbn: "9780441172719", year: 2001 },
  ]);
  assert.ok(!JSON.stringify(books).includes("private"));
});

test("invalid exports never infer personal stars from community scores", async () => {
  await assert.rejects(parseGoodreads("Title,Author,Average Rating\nA,B,5"), /My Rating/);
  await assert.rejects(parseGoodreads("Title,Author,My Rating\nA,B,0"), /No books/);
  await assert.rejects(parseGoodreads('Title,Author,My Rating\n"A,B,1'), /CSV/);
});

test("books navigation always points to the full book list", () => {
  assert.deepEqual(rankingNavigation("/books", "Drama", "tiers"), {
    ranking: "/books", list: "/books?view=tiers", listActive: true, rankingActive: false,
  });
});

function rated(title: string, rating: number, author = "A Writer"): RatedBook {
  return { title, rating, author, isbn: null, year: null };
}

test("library import and guided reranking", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getOwnScreenRanking, getScreenRanking, startScreenRerank, getScreenQueue,
    moveScreenTitle, placeScreenTitle, removeScreenTitle } = await import("@/lib/screen/data");
  const { saveGoodreads } = await import("@/lib/books/import");
  const { screenTitles, users } = schema;
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  t.beforeEach(async () => {
    await db.delete(users);
    await db.delete(screenTitles);
    await db.insert(users).values([{ id: "one" }, { id: "two" }]);
  });
  const list = () => getOwnScreenRanking("one", "books");
  const queued = () => getScreenQueue("one", "books");
  const sample = [
    rated("Another", 2), rated("Dune (Dune, #1)", 5, "Frank Herbert"), rated("Fiction", 5),
    rated("One More", 4), rated("Fiction", 3),
  ];

  await t.test("orders by stars with real ties, keeps other readers' stars private and reuses catalog works", async () => {
    assert.deepEqual(await saveGoodreads("one", sample), { added: 4, matched: 0 });
    assert.deepEqual(withScreenRanks(await list()).map((b) => [b.title, b.goodreadsRating, b.rank]), [
      ["Dune", 5, 1], ["Fiction", 5, 1], ["One More", 4, 3], ["Another", 2, 4],
    ]);
    assert.equal((await list())[0].id, "OL893414W");
    assert((await getScreenRanking("one", "books")).every((b) => !("goodreadsRating" in b)));
    await saveGoodreads("two", [rated("Another", 3)]);
    assert.equal((await getOwnScreenRanking("two", "books"))[0].goodreadsRating, 3);
    assert.equal((await list())[3].goodreadsRating, 2);
    assert.equal((await db.select().from(screenTitles)).length, 4);
  });

  await t.test("moving a book out of a tie preserves its stars and the remaining partners", async () => {
    await saveGoodreads("one", [...sample, rated("Third", 5)]);
    const rows = await list();
    assert(await moveScreenTitle(
      "one", "books", rows[1].id, 4, rows.map((row) => row.id), rows.map((row) => row.tieGroup ?? null),
    ));
    assert.deepEqual(withScreenRanks(await list()).map((row) => [row.title, row.rank, row.goodreadsRating]), [
      ["Dune", 1, 5], ["Third", 1, 5], ["One More", 3, 4], ["Another", 4, 2], ["Fiction", 5, 5],
    ]);
  });

  await t.test("profile covers are restricted to Goodreads book images and stars stay private", async () => {
    await saveGoodreads("one", [
      { ...rated("A", 5), coverKey: "123l/456" },
      { ...rated("B", 3), coverKey: "https://example.com/image" },
    ]);
    const shared = await getScreenRanking("one", "books");
    assert.equal(shared[0].poster, "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/123l/456._SY75_.jpg");
    assert.equal(shared[1].poster, null);
    assert(shared.every((row) => !("goodreadsRating" in row)));
    assert.deepEqual((await list()).map((row) => row.goodreadsRating), [5, 3]);
  });

  await t.test("refresh preserves manual order and ties, adding only missing works", async () => {
    const dune = starterBook(sample[1])!;
    assert(await placeScreenTitle("one", "books", dune, 0, []));
    assert.deepEqual(await saveGoodreads("one", sample), { added: 3, matched: 1 });
    const original = await list();
    assert(await placeScreenTitle("one", "books", original[3], 0, original.map(b => b.id)));
    const reordered = await list();
    assert.equal(reordered[0].goodreadsRating, 2);
    assert.deepEqual(await saveGoodreads("one", [rated("Another", 1), ...sample]), { added: 0, matched: 4 });
    assert.deepEqual((await list()).map(b => b.id), reordered.map(b => b.id));
    assert.equal((await list())[0].goodreadsRating, 1);
  });

  const manual = { id: "manual", title: "Einstein", author: "Walter Isaacson", year: 2007, genres: [], poster: null };
  const biography = rated("Einstein: His Life and Universe", 5, "Walter Isaacson");

  await t.test("matches subtitles to the manual pick in either direction without changing #1", async () => {
    assert(await placeScreenTitle("one", "books", manual, 0, []));
    assert.deepEqual(await saveGoodreads("one", [biography, rated("Another", 5)]), { added: 1, matched: 1 });
    assert.deepEqual((await list()).map(b => [b.id, b.goodreadsRating, b.tieGroup])[0], ["manual", 5, null]);
    assert.deepEqual(await saveGoodreads("one", [{ ...biography, author: "Isaacson, Walter", rating: 3 }]), { added: 0, matched: 1 });
    assert.deepEqual((await list()).map(b => [b.title, b.goodreadsRating]), [["Einstein", 3], ["Another", 5]]);
    await saveGoodreads("two", [biography]);
    assert.deepEqual(await saveGoodreads("two", [rated("Einstein", 4, manual.author)]), { added: 0, matched: 1 });
    assert.equal((await getOwnScreenRanking("two", "books"))[0].goodreadsRating, 4);
    assert.ok((await getScreenRanking("one", "books")).every(b => !("goodreadsRating" in b)));
  });

  await t.test("keeps different authors, volumes and ambiguous subtitles distinct", async () => {
    assert(await placeScreenTitle("one", "books", manual, 0, []));
    const other = [biography, rated("Einstein: Another Work", 3, manual.author), rated("Einstein", 1, "Another Author")];
    assert.deepEqual(await saveGoodreads("one", other), { added: 3, matched: 0 });
    assert.equal((await list())[0].goodreadsRating, null);
    assert.equal(duplicateBooks(await list()).length, 0);
    const csv = await parseGoodreads("Title,Author,My Rating\nA Tale,Writer,5\nA Tale: Volume 2,Writer,4");
    assert.equal(csv.books.length, 2);
  });

  await t.test("merges an old import into #1, preserves the other ties and can restore the original list", async () => {
    process.env.AUTH_SECRET = "test-only-merge";
    const { mergeBooks, undoBookMerge } = await import("@/lib/books/merge");
    await saveGoodreads("one", [rated("A", 5), biography, rated("B", 5), rated("C", 3), rated("D", 3)]);
    await saveGoodreads("two", [biography]);
    const before = await list();
    assert(await placeScreenTitle("one", "books", manual, 0, before.map(b => b.id), before.map(b => b.tieGroup ?? null)));
    const original = await list();
    const [pair] = duplicateBooks(original);
    assert.equal(pair.keep.id, manual.id);
    assert.equal(pair.imported.title, biography.title);
    const merge = () => mergeBooks("one", manual.id, pair.imported.id, 5);
    assert.equal(await mergeBooks("one", manual.id, pair.imported.id, 3), null);
    assert.equal(await mergeBooks("one", manual.id, before[0].id, 5), null);
    const undo = await merge();
    assert(undo);
    assert.equal(await merge(), null);
    assert.deepEqual(withScreenRanks(await list()).map(b => [b.title, b.rank, b.goodreadsRating]), [
      ["Einstein", 1, 5], ["A", 2, 5], ["B", 2, 5], ["C", 4, 3], ["D", 4, 3],
    ]);
    assert.equal(await undoBookMerge("two", undo), false);
    assert.equal(await undoBookMerge("one", { ...undo, index: 0 }), false);
    assert.equal(await undoBookMerge("one", undo), true);
    assert.deepEqual(await list(), original);
    assert.equal(await undoBookMerge("one", undo), false);
    const again = await merge();
    assert(again);
    assert.deepEqual(await saveGoodreads("one", [{ ...biography, rating: 4 }]), { added: 0, matched: 1 });
    assert.equal(await undoBookMerge("one", again), false);
    assert.equal((await list())[0].goodreadsRating, 4);
    assert.equal((await getOwnScreenRanking("two", "books"))[0].goodreadsRating, 5);
  });

  await t.test("a merge clears a single remaining tie and refuses a pending rerank", async () => {
    const { mergeBooks, undoBookMerge } = await import("@/lib/books/merge");
    await saveGoodreads("one", [biography, rated("B", 5)]);
    const before = await list();
    assert(await placeScreenTitle("one", "books", manual, 0, before.map(b => b.id), before.map(b => b.tieGroup ?? null)));
    const original = await list();
    const merge = () => mergeBooks("one", manual.id, before[0].id, 5);
    const undo = await merge();
    assert(undo);
    assert.equal((await list())[1].tieGroup, null);
    assert(await undoBookMerge("one", undo));
    assert.deepEqual(await list(), original);
    const queuedBook = starterBook(sample[1])!;
    await db.insert(screenTitles).values({ ...queuedBook, kind: "books" });
    await db.insert(schema.screenQueue).values({ userId: "one", kind: "books", titleId: queuedBook.id });
    assert.equal(await merge(), null);
    assert.deepEqual(await list(), original);
  });

  await t.test("stale confirmations cannot erase new ties or an active queue, and ratings follow each placement", async () => {
    await saveGoodreads("one", sample);
    const before = await list();
    const ids = before.map(b => b.id);
    const ties = before.map(b => b.tieGroup ?? null);
    assert.equal(await startScreenRerank("one", "books", ids, ids.map(() => null)), false);
    assert.deepEqual(await list(), before);
    assert(await startScreenRerank("one", "books", ids, ties));
    assert.equal(await startScreenRerank("one", "books", ids, ties), false);
    assert.equal(await saveGoodreads("one", [rated("Blocked", 5)]), null);
    assert.equal((await list()).length, 1);
    assert.equal((await queued()).length, 3);
    assert.equal((await db.select().from(screenTitles)).length, 4);
    for (const item of await queued()) {
      const current = await list();
      assert(await placeScreenTitle("one", "books", item, 0, current.map(b => b.id)));
    }
    assert.deepEqual(await queued(), []);
    const result = await list();
    assert(result.every(b => !b.tieGroup));
    assert.deepEqual(new Map(result.map(b => [b.id, b.goodreadsRating])), new Map(before.map(b => [b.id, b.goodreadsRating])));
  });

  await t.test("reranking movies only touches that user's movie list and keeps queued catalog entries", async () => {
    const items = ["tt1000001", "tt1000002", "tt1000003"].map(id => ({
      id, title: id, genres: [], year: null, poster: null,
    }));
    const ids = items.map(item => item.id);
    for (const [i, item] of items.entries()) {
      for (const [id, kind] of [["one", "movies"], ["two", "movies"], ["one", "shows"]] as const) {
        assert(await placeScreenTitle(id, kind, item, i, ids.slice(0, i)));
      }
    }
    assert(await startScreenRerank("one", "movies", ids, ids.map(() => null)));
    const pending = await getScreenQueue("one", "movies");
    assert.equal((await getScreenRanking("one", "shows")).length, 3);
    assert.equal((await getScreenRanking("two", "movies")).length, 3);
    await removeScreenTitle("two", "movies", pending[0].id);
    assert.deepEqual(await getScreenQueue("one", "movies"), pending);
    await removeScreenTitle("one", "movies", (await getScreenRanking("one", "movies"))[0].id);
    assert.equal((await getScreenRanking("one", "movies"))[0].id, pending[0].id);
    assert.deepEqual(await getScreenQueue("one", "movies"), pending.slice(1));
  });
});
