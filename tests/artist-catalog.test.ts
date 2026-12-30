import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { after, test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { alternateTitleKey, catalogArtistIds, isBandCredit } from "@/lib/artist-catalog";
import { withRanks } from "@/lib/ranking/song-options";

// Exercise the real cache wrappers, with an isolated miss on each request.
Object.assign(globalThis, {
  AsyncLocalStorage,
  __incrementalCache: { generateCacheKey: async (key: string) => key, get: async () => null, set: async () => {} },
});
after(() => { Reflect.deleteProperty(globalThis, "__incrementalCache"); });

const solo = { id: 5229, name: "Tom Petty" };
const band = { id: 2110, name: "Tom Petty And The Heartbreakers" };
const snoop = { id: 3, name: "Snoop Dogg" };
const original = {
  id: 588236412, title: "Mary Jane’s Last Dance", artist: band, rank: 50,
  album: { id: 1, title: "Greatest Hits" }, duration: 273,
};
const sample = {
  id: 3136766021, title: "Last Dance With Mary Jane", artist: snoop, rank: 100,
  contributors: [snoop, solo].map(c => ({ ...c, role: "Main" })),
};
const duet = {
  id: 135364586, title: "I Will Run to You", artist: { id: 71, name: "Stevie Nicks" },
  contributors: [solo], rank: 1,
};

function fixture(url: string) {
  const path = new URL(url).pathname;
  if (path === "/artist/5229/top") return Response.json({ data: [sample, duet] });
  if (path === "/artist/2110/top") return Response.json({ data: [original, { ...original, id: 8, rank: 5 }] });
  if (path === "/artist/3/top") return Response.json({ data: [sample] });
  if (path === "/artist/2110/albums") return Response.json({ data: [
    { id: 11, title: "A Studio Album", record_type: "album" },
  ] });
  if (path === "/album/11/tracks") return Response.json({ data: [
    { id: 12, title: "Album Track", artist: band }, { id: 13, title: "Not Credited", artist: snoop },
  ] });
  if (path === "/search") return Response.json({ data: [sample, original] });
  if (path === "/track/" + original.id) return Response.json(original);
  return Response.json({ data: [] });
}

test("top, full, preview, and both ways of searching prefer the band original even when the sample ranks higher", async t => {
  const { buildArtistPreview, buildFullCatalog, buildTopTracks, searchAllTracks, searchArtistTracks } =
    await import("@/lib/deezer");
  t.mock.method(globalThis, "fetch", async (url: string) => fixture(url));
  const top = await buildTopTracks(solo.id);
  assert.deepEqual(top.map(s => s.deezerId), [original.id, duet.id]);
  assert.equal(top[0].primaryArtist, band.name);
  assert.equal(top[0].album, "Greatest Hits");
  assert.deepEqual((await buildArtistPreview(solo.id)).map(s => s.deezerId), [original.id]);
  const full = await buildFullCatalog(solo.id, solo.name);
  assert.deepEqual(full.map(s => s.deezerId), [original.id, duet.id, 12]);
  for (const query of [original.title, sample.title, "Mary Jane", "last dance"]) {
    const hits = await searchArtistTracks(solo.id, solo.name, query);
    assert.deepEqual(hits.map(s => s.deezerId), [original.id], query);
  }
  assert.deepEqual((await buildTopTracks(snoop.id)).map(s => s.deezerId), [sample.id]);
  assert.deepEqual((await searchAllTracks("Mary Jane")).map(s => s.deezerId), [sample.id, original.id]);
});

test("a matching title alone never admits an unrelated credit or hides a distinct duet", async t => {
  const { buildTopTracks } = await import("@/lib/deezer");
  const tina = { id: 1454, name: "Tina Turner" };
  const kygo = { id: 51, name: "Kygo" };
  const title = "What's Love Got to Do with It";
  t.mock.method(globalThis, "fetch", async (url: string) => Response.json({ data: url.includes("/top") ? [
    { id: 1, artist: kygo, title, contributors: [kygo, tina], rank: 100 },
    { id: 2, artist: tina, title: title + " (Remastered 2015)" },
    { id: 3, artist: kygo, title: "A Different Song", contributors: [{ ...tina, id: 999 }] },
    { id: 4, artist: { id: 8, name: "Bryan Adams" }, title: "It's Only Love", contributors: [tina] },
    { id: 5, artist: kygo, title: "A Plain Title (feat. Tina Turner)" },
    { id: 6, artist: kygo, title: "Misfiled" },
  ] : [] }));
  const top = await buildTopTracks(tina.id);
  assert.deepEqual(top.filter(s => !s.manualOnly).map(s => s.deezerId), [2, 4, 5]);
  assert.deepEqual(top.filter(s => s.manualOnly).map(s => s.deezerId), [1]);
});

test("another billing of a band's lead song appears once, but a guest rendition remains searchable", async t => {
  const { buildTopTracks, searchArtistTracks } = await import("@/lib/deezer");
  const singer = { id: 9982, name: "Gladys Knight" };
  const pips = { id: 9999, name: "Gladys Knight & The Pips" };
  const frank = { id: 617, name: "Frank Sinatra" };
  const title = "For Once In My Life";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("/9982/top")) return Response.json({ data: [
      { id: 1, title, artist: singer, rank: 1 },
      { id: 2, title, artist: frank, rank: 90, contributors: [frank, singer] },
    ] });
    if (url.includes("/9999/top")) return Response.json({ data: [
      { id: 3, title, artist: pips, rank: 60 },
      { id: 4, title: "Unrelated Guest", artist: frank, contributors: [pips] },
    ] });
    return Response.json({ data: [] });
  });
  const top = await buildTopTracks(singer.id);
  assert.deepEqual(top.map(s => s.deezerId), [3, 2]);
  assert.deepEqual(top[0].otherLeadIds, [1]);
  assert.equal(top[1].manualOnly, true);
  const [saved] = withRanks([{
    key: "d3", deezerId: 3, songId: null, otherLeadIds: top[0].otherLeadIds,
    title, primaryArtist: pips.name, album: null, artUrl: null, isFeature: false, hasPreview: true,
  }], { d1: { songId: 8, rank: 5 } });
  assert.deepEqual([saved.songId, saved.deezerId, saved.rank], [8, 1, 5]);
  const hits = await searchArtistTracks(singer.id, singer.name, title);
  assert.deepEqual(hits.map(s => s.deezerId), [3, 2]);
});

test("a failed backing band feed keeps solo leads available without promoting a sample", async t => {
  const { getTopTracks } = await import("@/lib/deezer");
  t.mock.method(globalThis, "fetch", async (url: string) => url.includes("/5229/top")
    ? Response.json({ data: [sample, { id: 1, title: "Wildflowers", artist: solo }] })
    : new Response(null, { status: 503 }));
  assert.deepEqual((await getTopTracks(solo.id)).map(s => s.title), ["Wildflowers"]);
});

test("band links are directional and limited to reviewed IDs, rearrangements need all the words", async t => {
  const { getDeezerTrack } = await import("@/lib/deezer");
  t.mock.method(globalThis, "fetch", async () => Response.json({ ...original, artist: { ...band, id: 99 } }));
  assert.equal(await getDeezerTrack(original.id, { deezerArtistId: solo.id, name: solo.name }), null);
  assert.deepEqual(catalogArtistIds(band.id), [band.id]);
  assert.deepEqual(catalogArtistIds(380367), [380367, 2039]);
  assert.deepEqual(catalogArtistIds(13), [13]);
  assert.equal(isBandCredit(solo.id, band.name), true);
  assert.equal(isBandCredit(band.id, solo.name), false);
  assert.ok(alternateTitleKey(original.title));
  assert.equal(alternateTitleKey(original.title), alternateTitleKey(sample.title));
  assert.notEqual(alternateTitleKey(original.title), alternateTitleKey("Last Night With Mary Jane"));
  assert.equal(alternateTitleKey("Last Dance"), "");
});

test("a band pick stays on the solo list, and ranking it never lets the sample back into the queue", async t => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getListInfo } = await import("@/lib/lists");
  const { getSongOptions } = await import("@/lib/ranking/catalog");
  const { resolvePick } = await import("@/lib/ranking/pick");
  const { nextCandidate } = await import("@/lib/ranking/candidates");
  t.after(() => db.$client.close());
  t.mock.method(globalThis, "fetch", async (url: string) => fixture(url));
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values({ id: "listener" });
  await db.insert(schema.artists).values({ id: 1, deezerArtistId: solo.id, name: solo.name });
  const list = await getListInfo("a:1");
  const options = await getSongOptions(list, sample.title);
  assert.deepEqual(options.map(s => [s.deezerId, s.isFeature]), [[original.id, false]]);
  const pick = await resolvePick({
    accountId: "listener", songId: null, deezerId: original.id,
    destination: { kind: "browse", listKey: list.key },
  }, list);
  assert.ok(pick);
  assert.equal(pick.list.key, list.key);
  assert.equal(pick.song.primaryArtist, band.name);
  await db.insert(schema.rankings).values({
    userId: "listener", listKey: list.key, songId: pick.song.id, position: 1,
  });
  const next = await nextCandidate("listener", list);
  assert.equal(next?.deezerTrackId, duet.id);
  assert.ok(next);
  assert.equal((await nextCandidate("listener", list, [next]))?.deezerTrackId, 12);
  assert.deepEqual((await db.select().from(schema.rankings)).map(r => r.songId), [pick.song.id]);
});
