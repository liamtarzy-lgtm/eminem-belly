import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverTitles, lookupTitle, searchTitles } from "@/lib/screen/catalog";
import { SCREEN_GENRES } from "@/lib/screen/types";

const show = {
  id: "tt1234567",
  name: "A Show",
  type: "series",
  genres: ["Drama"],
  releaseInfo: "2001–2004",
};

test("discovery filters genres, adult titles, duplicate IDs and other media", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      metas: [
        show,
        show,
        { ...show, id: "tt1111111", type: "movie" },
        { ...show, id: "tt2222222", genres: ["Comedy"] },
        { ...show, id: "tt3333333", genres: ["Adult", "Drama"] },
        { ...show, id: "tt4444444", adult: true },
      ],
    }),
  );
  const results = await discoverTitles("shows", "Drama");
  assert.deepEqual(
    results.filter((title) => title.title === "A Show"),
    [
      {
        id: show.id,
        title: show.name,
        genres: show.genres,
        year: 2001,
        poster: "https://images.metahub.space/poster/small/tt1234567/img",
      },
    ],
  );
  assert.ok(results.every((title) => title.genres.includes("Drama")));
});

test("search hydrates distinct hits and filters by the verified genre", async (t) => {
  const calls: string[] = [];
  const sparse = { ...show, genres: undefined };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(url);
    if (url.includes("/catalog/")) {
      return Response.json({ metas: [sparse, sparse, { ...sparse, id: "tt8888888" }] });
    }
    return Response.json({
      meta: url.includes(show.id) ? show : { ...show, id: "tt8888888", genres: ["Action"] },
    });
  });
  const results = await searchTitles("shows", "A Show", "Drama");
  assert.match(calls[0], /series\/top\/search=A%20Show.json$/);
  assert.equal(calls.length, 3);
  assert.deepEqual(
    results.map((title) => title.id),
    [show.id],
  );
});

test("placement cannot substitute a different ID or media type", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ meta: show }));
  assert.equal(await lookupTitle("shows", "../other"), null);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(await lookupTitle("movies", show.id), null);
  assert.equal(await lookupTitle("shows", "tt2222222"), null);
});

test("outages leave starter picks available for each genre without fabricating search hits", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  for (const kind of ["movies", "shows"] as const) {
    for (const genre of SCREEN_GENRES) {
      const [title] = await discoverTitles(kind, genre);
      assert.ok(title.genres.includes(genre));
      assert.deepEqual(await lookupTitle(kind, title.id), title);
    }
  }
  assert.equal((await searchTitles("shows", "Breaking Bad", "Crime"))[0].title, "Breaking Bad");
  await assert.rejects(searchTitles("movies", "unavailable title", null));
  assert.equal(await lookupTitle("shows", show.id), null);
});
