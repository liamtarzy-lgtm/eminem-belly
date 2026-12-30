import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@libsql/client";
import type { CatalogTrack } from "@/lib/deezer";
import { parseFanCatalog } from "@/lib/ranking/fan-catalog";
import { fanConfig, publicCatalog } from "@/lib/ranking/fan-model";

const artist = { name: "The Example Band", deezerArtistId: 775 };
const tracks: CatalogTrack[] = Array.from({ length: 20 }, (_, i) => ({
  deezerId: 100 + i, title: "Track " + (i + 1), primaryArtist: artist.name,
  primaryArtistId: artist.deezerArtistId, featuredArtists: [], album: null,
  releaseDate: null, durationMs: null, artUrl: null, popularity: 500 - i,
}));
const groups = [
  { type: "Brass bandleader", trait: "punchy horn breaks", detail: "The brass section trades bright riffs with the lead vocal.", songs: [1,2,3,4,5,6,7,8] },
  { type: "Fireside regular", trait: "fingerpicked ballads", detail: "The soft pulse comes from the guitar itself.", songs: [9,10,11,12,13,14,15,16,17,18,19,20] },
];
const input = publicCatalog(artist, tracks);
const good = { model: "meta/muse-ember", tracks: input.index, groups };

function rank(order = tracks) {
  return order.map((t, i) => ({
    displayRank: i + 1,
    song: { ...t, deezerTrackId: t.deezerId },
  }));
}

function gateway(t: TestContext, response: unknown, status = 200) {
  const old = { ...process.env };
  process.env.AI_GATEWAY_API_KEY = "test-only";
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "20";
  delete process.env.FAN_ANALYSIS_MODEL;
  Object.assign(globalThis, {
    AsyncLocalStorage,
    __incrementalCache: { generateCacheKey: async (key: string) => key, get: async () => null, set: async () => {} },
  });
  const db = createClient({ url: "file::memory:" });
  t.after(() => {
    db.close();
    Reflect.deleteProperty(globalThis, "__incrementalCache");
    for (const key of ["AI_GATEWAY_API_KEY", "FAN_ANALYSIS_MODEL", "FAN_ANALYSIS_DAILY_LIMIT"]) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  });
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (url.startsWith("https://api.deezer.com/")) return Response.json({ data: [] });
    assert.equal(url, "https://ai-gateway.vercel.sh/v1/chat/completions");
    requests.push(String(options.body));
    if (status !== 200) return Response.json(response, { status });
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(response) } }] });
  });
  return { db, requests };
}

test("an account rejection pauses all cold artists but still serves warm catalogs", async t => {
  const { db, requests } = gateway(t, { error: { message: "No credits" } }, 403);
  const { fanCatalogVersion } = await import("@/lib/ranking/fan-catalog");
  const { requestCatalog } = await import("@/lib/ranking/fan-service");
  const { ensureFanCache, claimFanCache, saveFanCache } = await import("@/lib/ranking/fan-cache");
  await ensureFanCache(db);
  const token = await claimFanCache(db, 123, fanCatalogVersion, 20);
  assert.ok(token);
  await saveFanCache(db, 123, fanCatalogVersion, token, JSON.stringify(good));
  await assert.rejects(requestCatalog(db, artist, tracks), { code: "gateway 403 credits" });
  assert.equal(await requestCatalog(db, { ...artist, deezerArtistId: 777 }, tracks), null);
  assert.deepEqual(await requestCatalog(db, { ...artist, deezerArtistId: 123 }, tracks), good);
  assert.equal(requests.length, 1);
  assert.equal((await db.execute("SELECT attempts FROM fan_daily_usage")).rows[0].attempts, 2);
  const { rows } = await db.execute("SELECT retry_at - unixepoch() AS seconds FROM fan_artist_cache WHERE artist_id = 0");
  assert.ok(Number(rows[0].seconds) > 3595 && Number(rows[0].seconds) <= 3600);
  await db.execute("UPDATE fan_artist_cache SET retry_at = unixepoch() - 1 WHERE payload IS NULL");
  assert.ok(await claimFanCache(db, artist.deezerArtistId, fanCatalogVersion, 20));
});

test("a cold artist is classified once across users, order changes and later visits", async t => {
  const { db, requests } = gateway(t, { groups });
  const { requestCatalog, cachedCatalog } = await import("@/lib/ranking/fan-service");
  const { fanType } = await import("@/lib/ranking/fan-type");
  assert.equal(await cachedCatalog(db, artist.deezerArtistId), null);
  const first = await requestCatalog(db, artist, tracks);
  assert.ok(first);
  const reversed = tracks.slice().reverse();
  const next = await requestCatalog(db, artist, reversed);
  assert.deepEqual(next, first);
  assert.equal(requests.length, 1);
  const request = JSON.parse(requests[0]);
  assert.equal(request.model, "meta/muse-ember");
  assert.equal(request.max_tokens, 2400);
  assert.equal(request.response_format.type, "json_schema");
  assert.deepEqual(request.messages[1].content, input.content);
  const a = fanType(artist, rank(), tracks, first);
  const b = fanType(artist, rank(reversed), tracks, next);
  assert.equal(a?.type, "Brass bandleader");
  assert.equal(a?.assisted, true);
  assert.equal(b?.type, "Fireside regular");
  assert.equal(b?.examples[0].title, "Track 20");
  assert.equal(b?.examples[0].rank, 1);
  assert.equal(fanType(artist, rank().slice(0, 19), tracks, first), null);
  assert.ok(!JSON.stringify(next).includes("displayRank"));
});

test("disabled, invalid or editorial requests cannot generate an analysis", async t => {
  const { db, requests } = gateway(t, { groups });
  const { requestCatalog } = await import("@/lib/ranking/fan-service");
  for (const id of [1, 13, 13864157]) {
    assert.equal(await requestCatalog(db, { ...artist, deezerArtistId: id }, tracks), null);
  }
  process.env.FAN_ANALYSIS_MODEL = "unreviewed/model";
  assert.equal(fanConfig(), null);
  process.env.FAN_ANALYSIS_MODEL = "meta/muse-spark-open";
  assert.equal(fanConfig()?.model, "meta/muse-spark-open");
  for (const limit of ["0", "-1", "NaN", ".5"]) {
    process.env.FAN_ANALYSIS_DAILY_LIMIT = limit;
    assert.equal(await requestCatalog(db, artist, tracks), null);
  }
  assert.equal(requests.length, 0);
});

test("reject untrusted model claims, malformed references and duplicate evidence", async t => {
  for (const invalid of [
    { ...groups[0], songs: [0, 1] }, { ...groups[0], songs: [1, 1] },
    { ...groups[0], songs: [1, 21] }, { ...groups[0], type: "Balanced fan" },
    { ...groups[0], detail: "Click https://example.org" },
    { ...groups[0], type: "<b>Music fan</b>" }, { ...groups[0], detail: "3 of your top 5 songs" },
    { ...groups[0], rank: 1 }, { ...groups[0], type: "" },
  ]) assert.equal(parseFanCatalog({ ...good, groups: [invalid] }), null);
  assert.equal(parseFanCatalog({ ...good, groups: [groups[0], groups[0]] }), null);
  const { db, requests } = gateway(t, { groups: [{ ...groups[0], songs: [1000] }] });
  const { requestCatalog, cachedCatalog } = await import("@/lib/ranking/fan-service");
  await assert.rejects(requestCatalog(db, artist, tracks), { code: "format" });
  assert.equal(await requestCatalog(db, artist, tracks), null);
  assert.equal(await cachedCatalog(db, artist.deezerArtistId), null);
  assert.equal(requests.length, 1);
});

test("one unsupported description cannot spoil the usable tags in an artist batch", async t => {
  const { db } = gateway(t, { groups: [groups[0], { ...groups[0], songs: [10] }, groups[1]] });
  const { requestCatalog } = await import("@/lib/ranking/fan-service");
  const catalog = await requestCatalog(db, artist, tracks);
  assert.deepEqual(catalog?.groups, groups);
});

test("a bounded artist request never serializes user, ranking or private song fields", () => {
  const many = Array.from({ length: 300 }, (_, i) => ({
    ...tracks[0], deezerId: 131 + i, userId: "private", rank: 1,
    artUrl: "secret", featuredArtists: ["private"], rating: "private",
  }));
  const prompt = publicCatalog({ ...artist, ...{ email: "private" } }, many);
  assert.equal(prompt.index.length, 100);
  assert.doesNotMatch(prompt.content, /private|secret|email|rank|rating|artUrl|deezer/i);
  assert.ok(Buffer.byteLength(publicCatalog(artist, many.map(t => ({ ...t, title: "夜".repeat(200) }))).content) < 9000);
  assert.equal(publicCatalog(artist, [{ ...many[0], manualOnly: true }]).index.length, 0);
});

test("sparse labels, ambiguous credits and ubiquitous traits do not prove taste", async () => {
  const { fanType } = await import("@/lib/ranking/fan-type");
  assert.ok(!fanType(artist, rank(), tracks, { ...good, groups: [groups[0]] })?.assisted);
  const everywhere = { ...groups[0], songs: tracks.map((_, i) => i + 1) };
  assert.ok(!fanType(artist, rank(), tracks, { ...good, groups: [everywhere] })?.assisted);
  const rows = rank();
  rows.forEach(r => { r.song.deezerTrackId += 5000; r.song.title += " (Remastered 2020)"; });
  assert.equal(fanType(artist, rows, tracks, good)?.type, groups[0].type);
  for (const r of rows.slice(0, 7)) r.song.primaryArtist = "A cover band";
  assert.ok(!fanType(artist, rows, tracks, good)?.assisted);
  const tied = rank();
  tied[7].displayRank = 7;
  assert.match(fanType(artist, tied, tracks, good)!.description, /8 of your top 8/);
  tied.forEach(r => { r.displayRank = 1; });
  assert.ok(!fanType(artist, tied, tracks, good)?.assisted);
});

test("a varied top gets a musical comparison without claiming a dominant sound", async () => {
  const { fanType } = await import("@/lib/ranking/fan-type");
  const order = [1,9,2,10,11,3,12,4,5,6,7,8,13,14,15,16,17,18,19,20];
  const rows = rank(order.map(i => tracks[i - 1]));
  const result = fanType(artist, rows, tracks, good);
  assert.equal(result?.type, fanType(artist, rows, tracks)?.type);
  assert.equal(result?.assisted, true);
  assert.match(result!.note!.text, /Track 1.*punchy horn breaks.*Track 9.*fingerpicked ballads/);
});

test("a record can sweep the first three while the wider favorites are mixed", async () => {
  const { fanType } = await import("@/lib/ranking/fan-type");
  const rows = rank();
  rows.forEach((p, i) => { p.song.album = i < 3 || (i >= 7 && i <= 10) ? "Day" : "Disc " + i; });
  const result = fanType(artist, rows, []);
  assert.equal(result?.type, "Album loyalist");
  assert.match(result!.description, /top 3 all come from Day/);
  assert.equal(fanType(artist, rows, [], good)?.type, "Brass bandleader");
  rows[3].displayRank = 3;
  assert.notEqual(fanType(artist, rows, [])?.type, "Album loyalist");
});

test("catalog sampling preserves distinct non-Latin song names for classification", async t => {
  const { buildArtistPreview } = await import("@/lib/deezer");
  const titles = ["夜に駆ける", "群青", "花 1", "空 1"];
  t.mock.method(globalThis, "fetch", async () => Response.json({
    data: titles.map((title, i) => ({ id: 1000 + i, title, artist: { id: 8888, name: "歌手" } })),
  }));
  const preview = await buildArtistPreview(8888);
  assert.deepEqual(publicCatalog({ deezerArtistId: 8888, name: "歌手" }, preview).index.map(t => t.title), titles);
});
