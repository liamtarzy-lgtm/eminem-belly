import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as search } from "@/app/api/screen/route";
import { discoverTitles, lookupTitle, searchTitles } from "@/lib/screen/catalog";
import { SCREEN_GENRES, screenTitleLabel, type ScreenTitle } from "@/lib/screen/types";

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

test("movie discovery, search and placement keep same-name releases separate", async (t) => {
  const first = {
    type: "movie", id: "tt0087182", name: "Dune", releaseInfo: "1984", genres: ["Adventure", "Action"],
  };
  const second = { ...first, id: "tt1160419", releaseInfo: "2021", genres: ["Adventure", "Drama"] };
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path === "/catalog/movie/top/genre=Adventure.json") {
      return Response.json({ metas: [first, second, show, first] });
    }
    if (path === "/catalog/movie/top/search=Dune.json") {
      const hits = [second, first, second, { ...show, name: "Dune" }];
      return Response.json({ metas: hits.map(({ id, name, type }) => ({ id, name, type })) });
    }
    const meta = [first, second].find((row) => path === `/meta/movie/${row.id}.json`);
    return Response.json({ meta });
  });

  const discovered = await discoverTitles("movies", "Adventure");
  assert.deepEqual(discovered.filter((t) => t.title === "Dune").map(screenTitleLabel), [
    "Dune (1984)", "Dune (2021)",
  ]);
  const request = (genre: string) =>
    search(new Request(`https://example.org/api/screen?kind=movies&q=Dune&genre=${genre}`));
  const result = await request("Adventure");
  assert.equal(result.status, 200);
  const movies: ScreenTitle[] = await result.json();
  assert.deepEqual(movies.map(screenTitleLabel), ["Dune (2021)", "Dune (1984)"]);
  assert.equal(calls.length, 4);
  assert.deepEqual(await (await request("Drama")).json(), [movies[0]]);
  assert.deepEqual(await lookupTitle("movies", first.id), movies[1]);
  assert.deepEqual(await lookupTitle("movies", second.id), movies[0]);
  assert.equal(await lookupTitle("movies", `${second.id}:s1`), null);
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
