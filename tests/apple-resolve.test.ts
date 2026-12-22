import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { recordingScore } from "@/lib/apple/match";
import type { AppleTrack } from "@/lib/apple/types";

const apple: AppleTrack = {
  id: "1001", title: "Hit Me Up", artist: "Omar Apollo, Dominic Fike & Kenny Beats",
  album: "Apple release", durationMs: 181250, isrc: "US-Z99-24-00001", artwork: "apple-art",
};
const lead = { id: 1, name: "Omar Apollo" };
const track = {
  id: 21, title: "Hit Me Up", artist: lead, duration: 181, isrc: "USZ992400001",
  contributors: [lead, { id: 2, name: "Dominic Fike" }, { id: 3, name: "Kenny Beats" }],
  album: { title: "Deezer release", cover_xl: "deezer-art" },
};

test("match co-credits across services, without stripping recording versions", () => {
  const song = { title: "HIT ME UP (feat. Kenny Beats & Dominic Fike)", artist: lead.name };
  assert.notEqual(recordingScore(apple, song), null);
  assert.notEqual(recordingScore(song, apple), null);
  assert.notEqual(recordingScore(apple, { title: apple.title, artist: lead.name }), null);
  for (const version of ["(Remix)", " - Live", "[Acoustic]", "(Radio Edit)", "(Clean)", "(Remastered)"]) {
    assert.equal(recordingScore(apple, { ...song, title: song.title + " " + version }), null);
  }
  assert.equal(recordingScore(apple, { ...song, title: "Hit Me Up (feat. Different Guest)" }), null);
  assert.equal(recordingScore(apple, { ...song, artist: "Other Artist" }), null);
  assert.equal(recordingScore(apple, { ...song, durationMs: 185000 }), null);
  assert.notEqual(recordingScore({ title: "夢", artist: "Beyoncé" }, { title: "夢", artist: "Beyonce" }), null);
  assert.equal(recordingScore({ title: "夢", artist: "Artist" }, { title: "歌", artist: "Artist" }), null);
});

test("Apple catalog picks resolve to local song IDs without importing listening history", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "apple-resolve-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { resolveAppleTrack } = await import("@/lib/apple/resolve");
  t.after(async () => {
    db.$client.close();
    await rm(dir, { recursive: true, force: true });
  });
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  const { songs } = schema;
  const local = {
    title: track.title, primaryArtist: lead.name, durationMs: 181000, eminemRole: "feature" as const,
  };
  const routes = new Map<string, unknown>();
  const requests = t.mock.method(globalThis, "fetch", async (url: string) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "https://api.deezer.com");
    return routes.has(pathname) ? Response.json(routes.get(pathname)) : new Response(null, { status: 404 });
  });
  const byCode = "/track/isrc:" + track.isrc;
  t.beforeEach(async () => {
    await db.delete(songs);
    requests.mock.resetCalls();
    routes.clear();
    routes.set(byCode, track);
    routes.set("/track/21", track);
  });
  await t.test("stores Deezer metadata and confirmed Apple ID, then reuses the same song", async () => {
    const result = await resolveAppleTrack(apple);
    assert.ok(result);
    const [row] = await db.select().from(songs);
    assert.deepEqual(result, { songId: row.id, deezerId: 21, title: track.title, primaryArtist: lead.name });
    assert.equal(row.album, track.album.title);
    assert.equal(row.artUrl, track.album.cover_xl);
    assert.equal(row.appleMusicTrackId, 1001);
    assert.equal(row.durationMs, 181000);
    requests.mock.resetCalls();
    assert.deepEqual(await resolveAppleTrack(apple), result);
    assert.equal(requests.mock.callCount(), 0);
    assert.equal((await db.select().from(songs)).length, 1);
    assert.deepEqual(await db.select().from(schema.rankings), []);
  });
  await t.test("an alternate Deezer release reuses the original without replacing existing Apple IDs", async () => {
    await db.insert(songs).values({ id: 31, ...local, deezerTrackId: 22, appleMusicTrackId: 1030 });
    routes.set("/track/22", { ...track, id: 22 });
    const pick = await resolveAppleTrack(apple);
    assert.equal(pick?.songId, 31);
    assert.equal(pick?.deezerId, 22);
    const rows = await db.select().from(songs);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].appleMusicTrackId, 1030);
  });
  await t.test("concurrent picks of one recording share one catalog row", async () => {
    const [first, second] = await Promise.all([resolveAppleTrack(apple), resolveAppleTrack(apple)]);
    assert.ok(first);
    assert.deepEqual(first, second);
    assert.equal((await db.select().from(songs)).length, 1);
  });
  await t.test("rejects ambiguous or contradictory local matches", async () => {
    await db.insert(songs).values({ ...local, deezerTrackId: 22 });
    routes.set("/track/22", { ...track, id: 22, isrc: "USZ992499999" });
    assert.equal(await resolveAppleTrack(apple), null);
    await db.insert(songs).values({ ...local, deezerTrackId: 23 });
    assert.equal(await resolveAppleTrack(apple), null);
    assert.equal((await db.select().from(songs)).length, 2);
  });
  await t.test("bad legacy Apple preview ID and an incorrect ISRC result do not add a song", async () => {
    await db.insert(songs).values({ ...local, title: "Hit Me Up (Live)", appleMusicTrackId: 1001 });
    routes.set("/track/21", { ...track, isrc: "USZ992499999" });
    assert.equal(await resolveAppleTrack(apple), null);
    assert.equal((await db.select().from(songs)).length, 1);
  });
  await t.test("a strict search can match missing codes but cannot override a conflicting ISRC", async () => {
    routes.delete(byCode);
    routes.set("/search", { data: [track] });
    routes.set("/track/21", { ...track, isrc: "USZ992499999" });
    assert.equal(await resolveAppleTrack(apple), null);
    assert.equal(await resolveAppleTrack({ ...apple, isrc: undefined, durationMs: undefined }), null);
    assert.deepEqual(await db.select().from(songs), []);
    const result = await resolveAppleTrack({ ...apple, isrc: undefined });
    assert.equal(result?.deezerId, 21);
    const [row] = await db.select().from(songs);
    assert.equal(row.appleMusicTrackId, null);
  });
});
