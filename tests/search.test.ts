import assert from "node:assert/strict";
import { test } from "node:test";
import { buildArtistPreview, CatalogUnavailableError } from "@/lib/deezer";
import { featuredArtists } from "@/lib/featured-artists";
import { mergeArtists } from "@/lib/popular";
import { slugify } from "@/lib/site";

test("published artists keep unique, routable names even when the chart is offline", () => {
  const directory = mergeArtists([]);
  assert.equal(directory.length, featuredArtists.length);
  for (const row of directory) {
    assert.match(row.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.equal(slugify(row.name), row.slug);
    assert.ok(Number.isSafeInteger(row.deezerId) && row.deezerId > 0);
  }
  for (const slug of ["eminem", "donny-hathaway", "j-cole", "beyonce", "daryl-hall-and-john-oates"]) {
    assert.ok(directory.some((a) => a.slug === slug), slug);
  }
});

test("a real ranking wins slug and ID collisions without losing its friend list ID", () => {
  const ranked = { name: "Beyoncé", artistId: 7, deezerId: 145, picture: null, rankers: 2 };
  const artists = mergeArtists([ranked], [
    { name: "Beyonce", id: 9 },
    { name: "Other spelling", id: 145 },
    { name: "!!!", id: 2 },
    { name: "Another Artist", id: 10 },
  ]);
  assert.deepEqual(artists.map((a) => a.slug), ["beyonce", "another-artist"]);
  assert.deepEqual(artists[0], { ...ranked, slug: "beyonce" });
  assert.equal(artists[1].artistId, null);
});

test("public previews use one metadata request and match credits by ID, not spelling", async (t) => {
  const calls: string[] = [];
  const artist = { name: "System of A Down", id: 458 };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(url);
    return Response.json({ data: [
      { id: 1, title: "First", artist, rank: 1 },
      { id: 2, title: "First", artist, rank: 2 },
      { id: 3, title: "Different artist", artist: { ...artist, id: 27 } },
      { id: 4, title: "Second", artist: { ...artist, name: "System of a Down" } },
    ] });
  });
  const tracks = await buildArtistPreview(458);
  assert.deepEqual(calls, ["https://api.deezer.com/artist/458/top?limit=100"]);
  assert.deepEqual(tracks.map((track) => track.deezerId), [2, 4]);
});

test("catalog errors inside successful HTTP responses cannot be cached as empty previews", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: 500 } }));
  await assert.rejects(buildArtistPreview(13), CatalogUnavailableError);
});
