import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import artists from "../mobile/artists.json";
import { GET } from "@/app/play/[[...artist]]/route";
import { placementScript, roundScript } from "@/app/play/round";
import { featuredArtists } from "@/lib/featured-artists";
import { SITE_URL, slugify } from "@/lib/site";

test("the offline song sets use the same artist identities and links as the site", () => {
  assert.equal(new Set(artists.map(artist => artist.id)).size, artists.length);
  for (const artist of artists) {
    assert.equal(featuredArtists.find(row => row.id === artist.id)?.name, artist.name);
    assert.equal(artist.slug, slugify(artist.name));
    assert.match(artist.color, /^#[a-f0-9]{6}$/i);
    assert.equal(artist.songs.length, 10);
    assert.equal(new Set(artist.songs.map(song => song.title)).size, 10);
    for (const song of artist.songs) {
      assert.ok(song.title.trim().length && song.album.trim().length);
      assert.match(song.artURL, /^https:\/\/cdn-images\.dzcdn\.net\/images\/cover\//);
    }
  }
});

function request(...artist: string[]) {
  return GET(new Request(SITE_URL + "/play"), {
    params: Promise.resolve(artist.length ? { artist } : {}),
  });
}

test("every quick play link opens just its own first five songs without the app runtime", async () => {
  const chooser = await (await request()).text();
  assert.doesNotMatch(chooser, /<script/);
  for (const artist of artists) {
    assert(chooser.includes(`href="/play/${artist.slug}"`));
    const response = await request(artist.slug);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    const doc = await response.text();
    assert(doc.includes(`href="/rank/${artist.slug}"`));
    assert(doc.includes(`href="${SITE_URL}/play/${artist.slug}"`));
    const titles = [...doc.matchAll(/<strong>(.*?)<\/strong>/g)].map(
      ([, title]) => title.replaceAll("&#39;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"'),
    );
    assert.deepEqual(titles, artist.songs.slice(0, 5).map(song => song.title));
    assert.equal(titles.length, 5);
    const script = doc.match(/<script>([^]*?)<\/script>/)?.[1];
    assert.equal(script, roundScript);
    const digest = createHash("sha256").update(script).digest("base64");
    assert(response.headers.get("content-security-policy")?.includes(`'sha256-${digest}'`));
    assert.doesNotMatch(doc, /_next\/|<script src=/);
  }
});

test("unknown and nested play links return a safe artist chooser with a 404", async () => {
  for (const path of [["<script>alert(1)</script>"], ["eminem", "extra"]]) {
    const response = await request(...path);
    assert.equal(response.status, 404);
    const doc = await response.text();
    assert.doesNotMatch(doc, /<script/);
    assert.match(doc, /Pick an artist/);
  }
});

test("all 541 possible rankings of five songs, including ties, finish in at most eight picks", () => {
  const place: (votes: string[]) => { next: number; groups: number[][]; opponent: number[] } =
    runInNewContext(placementScript + "\nplace");
  const outcomes = new Set<string>();
  function visit(votes: string[]) {
    const { groups, next, opponent } = place(votes);
    assert(votes.length <= 8);
    assert.deepEqual(Array.from(groups.flat()).sort(), [0, 1, 2, 3, 4].slice(0, next));
    if (next === 5) {
      outcomes.add(JSON.stringify(groups));
      return;
    }
    assert(groups.includes(opponent));
    for (const vote of ["challenger", "opponent", "tie"]) visit([...votes, vote]);
  }
  visit([]);
  assert.equal(outcomes.size, 541);
  assert.equal(JSON.stringify(place(["challenger", "opponent", "tie"]).groups), "[[1],[0,3],[2]]");
});
