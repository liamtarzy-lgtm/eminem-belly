import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupTrailer } from "@/lib/screen/trailers";
import { lookupTitle } from "@/lib/screen/catalog";

const video = "abc_DEf-g12";
const show = {
  type: "series",
  id: "tt1234567",
  name: "Some Series",
  genres: ["Comedy"],
  trailers: [
    { type: "Featurette", source: "aaaaaaaaaaa" },
    { type: "Trailer", source: "https://example.org/" },
    { type: "Trailer", source: video },
  ],
};

test("previews resolve a trailer ID for the exact title and keep it out of rankings", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "https://v3-cinemeta.strem.io/meta/series/tt1234567.json");
    return Response.json({ meta: show });
  });
  assert.equal(await lookupTrailer("shows", show.id), video);
  const title = await lookupTitle("shows", show.id);
  assert.ok(title && !("trailers" in title) && !("trailerStreams" in title));
});

test("movies can use a matching trailer stream when the catalog omits trailers", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.match(url, /\/meta\/movie\/tt1234567\.json$/);
    return Response.json({
      meta: {
        ...show,
        type: "movie",
        trailers: [],
        trailerStreams: [
          { ytId: "bbbbbbbbbbb", title: "Different Movie" },
          { ytId: "too-short" },
          { ytId: video, title: show.name },
        ],
      },
    });
  });
  assert.equal(await lookupTrailer("movies", show.id), video);
});

test("invalid input, mismatches, unsafe metadata and missing videos yield no preview", async (t) => {
  let meta: unknown = show;
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ meta }));
  assert.equal(await lookupTrailer("shows", "../tt1234567"), null);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(await lookupTrailer("movies", show.id), null);
  assert.equal(await lookupTrailer("shows", "tt9876543"), null);
  for (const change of [
    { adult: true },
    { poster: "https://live.metahub.space/fallback" },
    { trailers: [{ type: "Trailer", source: video + "?x=1" }] },
    { trailers: [{ type: "Featurette", source: video }], trailerStreams: [{ ytId: video }] },
    { trailers: [], trailerStreams: [null, { ytId: [video] }, { ytId: "javascript:" }] },
    { trailers: null },
  ]) {
    meta = { ...show, ...change };
    assert.equal(await lookupTrailer("shows", show.id), null);
  }
});

test("unavailable catalog degrades gracefully and curated previews are scoped to shows", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  assert.equal(await lookupTrailer("shows", show.id), null);
  assert.equal(await lookupTrailer("shows", "tt0386676"), "9VRpoC4TFMA");
  assert.equal(await lookupTrailer("shows", "tt3581920"), "uLtkt8BonwM");
  assert.equal(await lookupTrailer("movies", "tt0386676"), null);
});
