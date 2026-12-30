import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("browsing one artist's songs keeps personal ranks separate", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getListInfo } = await import("@/lib/lists");
  const { getSongOptions, getSongRanks } = await import("@/lib/ranking/catalog");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values([{ id: "viewer" }, { id: "other" }, { id: "guest_trial" }]);
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem" },
    { id: 2, deezerArtistId: 42, name: "Dominic Fike" },
  ]);
  await db.insert(schema.songs).values([
    ...Array.from({ length: 25 }, (_, i) => ({
      id: i + 1, title: `Song ${i + 1}`, primaryArtist: "Eminem", eminemRole: "primary" as const,
      catalogArtistId: 1, previewUrl: i === 0 ? "https://example.org/song.mp3" : null,
    })),
    { id: 26, title: "3 Nights", primaryArtist: "Dominic Fike", deezerTrackId: 300, eminemRole: "feature" },
  ]);
  await db.insert(schema.rankings).values([
    { userId: "viewer", listKey: "a:1", songId: 2, position: 1, tiedWithSongId: 1 },
    { userId: "viewer", listKey: "a:1", songId: 1, position: 2, tiedWithSongId: 2 },
    { userId: "viewer", listKey: "a:1", songId: 3, position: 3 },
    { userId: "other", listKey: "a:1", songId: 5, position: 1 },
    { userId: "viewer", listKey: "a:2", songId: 26, position: 1 },
    { userId: "guest_trial", listKey: "a:1", songId: 5, position: 1 },
    { userId: "guest_trial", listKey: "a:1", songId: 2, position: 2 },
  ]);
  const curated = await getListInfo("a:1");
  const live = await getListInfo("a:2");
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    data: [
      { id: 300, title: "3 Nights", artist: { id: 42, name: "Dominic Fike" } },
      { id: 301, title: "3 Nights", artist: { id: 79, name: "Other" } },
    ],
  }));

  const options = await getSongOptions(curated);
  assert.equal(options.length, 25);
  assert.ok(options.every((song) => song.primaryArtist === "Eminem" && !("rank" in song)));
  assert.equal(options.find((song) => song.key === "s1")?.hasPreview, true);
  assert.equal(options.find((song) => song.key === "s2")?.hasPreview, false);
  assert.equal((await getSongOptions(curated, "song")).length, 20);
  assert.deepEqual(await getSongRanks("viewer", curated), {
    s1: { songId: 1, rank: 1 }, s2: { songId: 2, rank: 1 }, s3: { songId: 3, rank: 3 },
  });
  assert.deepEqual(await getSongRanks("viewer", live), { d300: { songId: 26, rank: 1 } });
  assert.deepEqual(await getSongRanks("other", live), {});
  const guest = await getSongRanks("guest_trial", curated);
  assert.deepEqual(Object.keys(guest), ["s2", "s5"], "catalog order must not reveal a guest ranking");
  assert.deepEqual(guest.s2, { songId: 2, rank: null });
  const { withRanks } = await import("@/lib/ranking/song-options");
  const guestSongs = withRanks(options, guest);
  assert.equal(guestSongs.find(s => s.songId === 2)?.ranked, true);
  assert.equal(guestSongs.find(s => s.songId === 1)?.ranked, undefined);
  assert.ok(guestSongs.every(s => s.rank === null));
  assert.equal(fetch.mock.callCount(), 0);

  const matches = await getSongOptions(live, "3 Nights");
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(matches.map((s) => [s.key, s.deezerId, s.hasPreview]), [["d300", 300, true]]);
});
