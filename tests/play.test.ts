import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import artists from "../mobile/artists.json";
import { GET } from "@/app/play/[[...artist]]/route";
import { GET as search } from "@/app/api/play/artists/route";
import { placementScript, roundScript } from "@/app/play/round";
import { searchScript } from "@/app/play/search";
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
  const picker = await request();
  const chooser = await picker.text();
  assert.match(chooser, /type="search"/);
  assert.equal(chooser.match(/<script>([^]*?)<\/script>/)?.[1], searchScript);
  const searchHash = createHash("sha256").update(searchScript).digest("base64");
  const policy = picker.headers.get("content-security-policy");
  assert(policy?.includes(`'sha256-${searchHash}'`));
  assert(policy?.includes("connect-src 'self'"));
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
    assert.equal(doc.match(/<script>([^]*?)<\/script>/)?.[1], searchScript);
    assert.doesNotMatch(doc, /alert\(1\)/);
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

function live(artist: string, query = "") {
  return GET(new Request(SITE_URL + "/play/artist/" + artist + query), {
    params: Promise.resolve({ artist: ["artist", artist] }),
  });
}

test("search and round URLs reject invalid queries before catalog access", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  for (const q of ["", "  ", "a".repeat(101)]) {
    assert.equal((await search(new Request(SITE_URL + "/api/play/artists?q=" + q))).status, 400);
  }
  for (const id of ["0", "-1", "NaN", "1e8", "999999999999999999999"]) {
    assert.equal((await live(id)).status, 404);
  }
  for (const q of ["1", "1,1", "1,2&songs=3,4", "1,2,3,4,5,6", "9,-3", "1,abc"]) {
    assert.equal((await live("27", "?songs=" + q)).status, 404);
  }
  const local = await (await live("13")).text();
  assert.ok(local.includes('href="https://songranker.com/play/eminem"'));
  assert.equal(fetch.mock.callCount(), 0);
});

test("search rounds use distinct artist tracks, retain non-Latin titles and pin share order", async (t) => {
  const artist = { id: 27, name: "Artist & Band" };
  const tracks = ["一", "二", "Three", "Four", "Five", "Six"].map((title, index) =>
    ({ title, artist, id: index + 1, rank: 50 - index }));
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "https://api.deezer.com/artist/27/top?limit=100");
    return Response.json({ data: [
      ...tracks, { title: "Four (feat. Friends)", artist, id: 7, rank: 40 },
      { title: "Other artist", artist: { ...artist, id: 123 }, id: 8, rank: 100 },
      { title: "One (Remix)", artist, id: 9, rank: 99 },
      { title: "Intro", duration: 18, artist, id: 10, rank: 98 },
    ] });
  });
  const first = await live("27", "?fbclid=x");
  const html = await first.text();
  assert.equal(first.status, 200);
  assert.match(html, /Artist &amp; Band/);
  const query = "?songs=1,2,3,4,5";
  assert.ok(html.includes('href="' + SITE_URL + '/play/artist/27' + query + '"'));
  assert.deepEqual([...html.matchAll(/<strong>(.*?)<\/strong>/g)].map(m => m[1]),
    ["一", "二", "Three", "Four", "Five"]);
  tracks[5].rank = 500;
  tracks[2].rank = 1;
  assert.equal(await (await live("27", query)).text(), html);
  const removed = await live("27", "?songs=1,8");
  assert.equal(removed.status, 404);
  assert.match(await removed.text(), /Play current songs/);
});

test("short catalogs allow a smaller round, reject a single song and escape provider data", async (t) => {
  const artist = { id: 27, name: 'A"><script>bad()</script>' };
  const data = [1, 2].map(id => ({ id, artist, title: "Song <" + id + ">",
    album: { title: "A & B", cover_xl: 'https://untrusted.example/image.jpg' } }));
  t.mock.method(globalThis, "fetch", async () => Response.json({ data }));
  const html = await (await live("27")).text();
  assert.match(html, /Rank 2 A&quot;&gt;&lt;script&gt;/);
  assert.doesNotMatch(html, /untrusted.example|<script>bad/);
  assert.match(html, /Share my ranking/);
  assert.equal(html.match(/<template>/g)?.length, 2);
  data.pop();
  const response = await live("27");
  assert.equal(response.status, 404);
  assert.match(await response.text(), /two different songs/);
});

test("a provider outage offers retry and the working picker without caching failure", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: 500 } }));
  const response = await live("27");
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const html = await response.text();
  assert.match(html, /Try again/);
  assert.match(html, /type="search"/);
});
