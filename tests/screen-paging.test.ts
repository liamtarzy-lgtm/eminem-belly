import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "@/app/api/screen/route";
import { initialPicks } from "@/lib/screen/catalog";
import { appendTitlePage, rankedTitlePage, type TitlePage } from "@/lib/screen/paging";
import type { ScreenTitle } from "@/lib/screen/types";

const page = (params: string) => GET(new Request("https://example.org/api/screen?" + params));
const movie = (i: number) => ({
  type: "movie", id: `tt${1000000 + i}`, name: `Movie ${i}`, genres: ["Action"], year: 2010,
});

test("sortable book pages finish short ties and flag longer ties that continue offscreen", () => {
  const rows = [1, 2, 2, 2, 5].map((rank) => ({ rank }));
  assert.deepEqual(rankedTitlePage(rows, 2, 2), { visible: rows.slice(0, 4), partialTie: false });
  assert.deepEqual(rankedTitlePage(rows, 2, 1), { visible: rows.slice(0, 3), partialTie: true });
  assert.deepEqual(rankedTitlePage(rows, 2, 0).visible, rows.slice(0, 2));
  assert.deepEqual(rankedTitlePage(rows, 6, 2), { visible: rows, partialTie: false });
  assert.deepEqual(rankedTitlePage([], 0, 0), { visible: [], partialTie: false });
});

test("popular picks advance by Cinemeta windows, independent of starters, duplicates or short pages", async (t) => {
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url).pathname;
    paths.push(path);
    if (path.endsWith("/genre=Action.json")) return Response.json({ metas: [movie(0)] });
    if (path.endsWith("/genre=Action&skip=50.json")) {
      return Response.json({ metas: [
        movie(0), movie(1), movie(1), { ...movie(2), adult: true }, { ...movie(3), genres: ["Comedy"] },
      ] });
    }
    return Response.json({ metas: [] });
  });
  const first = await initialPicks("movies", "Action");
  assert.equal(first.nextOffset, 50);
  assert(first.items.some((item) => item.title === "Inception"));
  const next = await page("kind=movies&genre=Action&offset=50");
  assert.equal(next.headers.get("x-next-offset"), "100");
  const items: ScreenTitle[] = await next.json();
  assert.deepEqual(items.map((item) => item.title), ["Movie 0", "Movie 1"]);
  const combined = appendTitlePage(first, { items, nextOffset: 100 });
  assert.deepEqual(combined.items, [...first.items, items[1]]);
  const last = await page("kind=movies&genre=Action&offset=100");
  assert.equal(last.headers.get("x-next-offset"), null);
  assert.deepEqual(await last.json(), []);
  assert.deepEqual(paths, [
    "/catalog/movie/top/genre=Action.json",
    "/catalog/movie/top/genre=Action&skip=50.json",
    "/catalog/movie/top/genre=Action&skip=100.json",
  ]);
});

test("TV search continues past the first eight hits and through batches with no genre matches", async (t) => {
  const shows = Array.from({ length: 21 }, (_, i) => ({
    ...movie(i), name: `Show ${i}`, type: "series", genres: [i < 8 ? "Action" : "Drama"],
  }));
  const paths: string[] = [];
  const details: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url).pathname;
    if (path.includes("/catalog/")) {
      paths.push(path);
      const hits = path.endsWith("&skip=20.json") ? shows.slice(20) : shows.slice(0, 20);
      return Response.json({ metas: hits.map(({ id, name, type }) => ({ id, name, type })) });
    }
    const id = path.split("/").at(-1)!.split(".")[0];
    details.push(id);
    return Response.json({ meta: shows.find((show) => show.id === id) });
  });
  let results: TitlePage = { items: [], nextOffset: 0 };
  for (const expected of [8, 16, 20, null]) {
    const response = await page(`kind=shows&q=Show&genre=Drama&offset=${results.nextOffset}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-next-offset"), expected?.toString() ?? null);
    const items: ScreenTitle[] = await response.json();
    if (expected === 8) assert.deepEqual(items, []);
    results = appendTitlePage(results, { items, nextOffset: expected });
    assert.equal(results.nextOffset, expected);
  }
  assert.deepEqual(results.items.map((item) => item.id), shows.slice(8).map((show) => show.id));
  assert.deepEqual(details, shows.map((show) => show.id));
  assert.equal(paths.at(-1), "/catalog/series/top/search=Show&skip=20.json");
});

test("only a distinct page with a forward cursor keeps scrolling", () => {
  const item = { ...movie(1), title: "Movie 1", poster: null };
  const current = { items: [item], nextOffset: 50 };
  const repeated = appendTitlePage(current, { items: [item], nextOffset: 100 });
  assert.deepEqual(repeated, { items: [item], nextOffset: null });
  for (const nextOffset of [0, 50, null]) {
    assert.equal(appendTitlePage(current, { items: [], nextOffset }).nextOffset, null);
  }
});

test("reject bad cursors and keep outages retryable without injecting fallback titles into later pages", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  for (const params of ["offset=-1", "offset=", "offset=1.2", "offset=Infinity", "offset=1e2", "genre=fake", "q=%20"]) {
    assert.equal((await page("kind=shows&" + params)).status, 400);
  }
  assert.equal(fetch.mock.callCount(), 0);
  const initial = await initialPicks("shows", "Comedy");
  assert(initial.items.length > 0);
  assert.equal(initial.nextOffset, 0);
  assert.equal((await page("kind=shows&offset=0")).status, 503);
  assert.equal((await page("kind=movies&offset=50")).status, 503);
  assert.equal((await page("kind=movies&q=Inception&offset=8")).status, 503);
});
