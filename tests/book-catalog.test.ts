import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { GET } from "@/app/api/screen/route";
import { bookPicks, lookupBook, starterBook, storedBookId } from "@/lib/books/catalog";
import { bookKey, isBookId, isCatalogBookId } from "@/lib/books/identity";

// The mock provider does not need the real API's request spacing.
let clock = Date.now();
beforeEach((t) => {
  if ("mock" in t) t.mock.method(Date, "now", () => (clock += 1_000));
});

test("the starter grid works offline and uses the same work across imports and manual picks", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  const { items, nextOffset } = await bookPicks("");
  assert.equal(nextOffset, null);
  assert.ok(items.length >= 15);
  assert.equal(items.length, new Set(items.map(bookKey)).size);
  for (const item of items) {
    assert.ok(isCatalogBookId(item.id));
    assert.deepEqual(await lookupBook(item.id), item);
    assert.ok(item.author);
  }
  assert.equal(fetch.mock.callCount(), 0);
  const imported = starterBook({ title: "The Hobbit (The Hobbit, #1)", author: "J. R. R. Tolkien" });
  assert.equal(imported?.id, "OL27482W");
  assert.deepEqual((await bookPicks("Tolkien")).items.find((item) => item.id === imported.id), imported);
  assert.equal(starterBook({ title: "The Hobbit", author: "Different Writer" }), undefined);
  assert.notEqual(bookKey({ title: "Part One" }), bookKey({ title: "Part Two" }));
  assert.notEqual(bookKey({ title: "星" }), bookKey({ title: "花" }));
});

const hit = {
  key: "/works/OL991W", title: "A New Story", author_name: ["R. Reader"],
  first_publish_year: 2019, cover_i: 123,
};

test("search keeps distinct authors, rejects non-works, and advances by raw hits", async (t) => {
  const docs = [
    hit, hit, { ...hit, key: "OL992W" }, { ...hit, key: "OL993W", author_name: ["J. Writer"], cover_i: null },
    { ...hit, key: "/books/OL994M" }, { ...hit, key: "/works/OL995W", title: "" }, null,
  ];
  const calls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(new URL(url));
    return Response.json({ numFound: 50, docs });
  });
  const { items, nextOffset } = await bookPicks("New Story", 20);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].hostname, "openlibrary.org");
  assert.equal(calls[0].searchParams.get("q"), "new story");
  assert.equal(calls[0].searchParams.get("offset"), "20");
  assert.equal(nextOffset, 20 + docs.length);
  assert.deepEqual(items.map((item) => item.id), ["OL991W", "OL993W"]);
  assert.equal(items[0].poster, "https://covers.openlibrary.org/b/id/123-M.jpg?default=false");
  assert.equal(items[1].poster, null);
  assert.equal(items[0].rankingId, storedBookId({ title: "A New Story (Volume, #1)", author: "R Reader" }));
  assert.notEqual(items[0].rankingId, items[1].rankingId);
});

test("placement only accepts a matching work, never an unverified import or another media ID", async (t) => {
  const calls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(new URL(url));
    return Response.json({ num_found: 1, docs: [hit] });
  });
  const imported = `book:${"a".repeat(32)}`;
  assert.ok(isBookId(imported));
  assert.ok(!isBookId("book:invalid"));
  for (const id of [imported, "../other", "tt1234567", "OL991W:s2", "OL991M", ""]) {
    assert.equal(await lookupBook(id), null);
  }
  assert.equal(calls.length, 0);
  assert.equal(await lookupBook("OL998W"), null);
  assert.equal((await lookupBook("OL991W"))?.author, "R. Reader");
  assert.equal(calls[1].searchParams.get("q"), 'key:"/works/OL991W"');
});

test("the public books route rejects video filters and reports outages for unknown titles", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  const request = (query: string) => GET(new Request(`https://example.org/api/screen?kind=books&${query}`));
  assert.equal((await request("genre=Drama")).status, 400);
  assert.equal((await request("offset=0")).status, 200);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await request("q=unavailable+book")).status, 503);
  assert.equal(await lookupBook("OL777W"), null);
});
