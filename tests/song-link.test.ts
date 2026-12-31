import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("a song share is read-only until the recipient ranks the recording on their own list", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "song-link-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getSongLink } = await import("@/lib/ranking/song-link");
  const { getRanking } = await import("@/lib/ranking/queries");
  const { resolvePick } = await import("@/lib/ranking/pick");
  const { placePickedSong } = await import("@/lib/ranking/reorder");
  t.after(async () => {
    db.$client.close();
    await rm(dir, { recursive: true, force: true });
  });
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values([{ id: "sender" }, { id: "viewer" }, { id: "guest_trial" }]);
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem" },
    { id: 2, deezerArtistId: 75, name: "Lead" },
    { id: 3, deezerArtistId: 76, name: "Same name" },
    { id: 4, deezerArtistId: 77, name: "Same name" },
  ]);
  await db.insert(schema.songs).values([
    { id: 1, title: "Shared", primaryArtist: "Lead", catalogArtistId: 1, eminemRole: "feature" },
    { id: 2, title: "Already ranked", primaryArtist: "Lead", eminemRole: "primary" },
    { id: 3, title: "New artist", primaryArtist: "New", eminemRole: "primary" },
    { id: 4, title: "Homonym", primaryArtist: "Same name", eminemRole: "primary" },
  ]);
  await db.insert(schema.rankings).values([
    { userId: "sender", songId: 1, position: 1, listKey: "a:1" },
    { userId: "viewer", songId: 2, position: 1, listKey: "a:2" },
  ]);
  const original = await db.select().from(schema.rankings);

  for (const id of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 999]) {
    assert.equal(await getSongLink(id), null);
  }
  const link = await getSongLink(1);
  assert.ok(link?.artist);
  assert.deepEqual(link.artist, { key: "a:2", name: "Lead" });
  assert.equal((await getSongLink(3))?.artist, null);
  assert.equal((await getSongLink(4))?.artist, null);
  assert.equal((await db.select().from(schema.artists)).length, 4);
  assert.deepEqual(await db.select().from(schema.userArtists), []);
  assert.deepEqual(await db.select().from(schema.insertionSessions), []);
  assert.deepEqual(await db.select().from(schema.rankings), original);

  const input = { accountId: "viewer", songId: link.song.id, deezerId: null };
  const pick = await resolvePick({ ...input, destination: { kind: "artist" } }, null);
  assert.ok(pick);
  assert.equal(pick.list.key, link.artist.key);
  const comparison = await placePickedSong("viewer", pick.list.key, pick.song.id, { choices: [] });
  assert.ok(comparison.kind === "compare");
  assert.equal(comparison.opponent.id, 2);
  assert.deepEqual(await db.select().from(schema.rankings), original);
  const saved = await placePickedSong("viewer", pick.list.key, pick.song.id, {
    version: comparison.reorder.version, choices: ["target"],
  });
  assert.equal(saved.kind, "ranked");
  assert.deepEqual((await getRanking("viewer", "a:2")).map(r => r.song.id), [1, 2]);
  assert.deepEqual((await getRanking("sender", "a:1")).map(r => r.song.id), [1]);
  assert.deepEqual(await getRanking("viewer", "all"), []);

  const first = await placePickedSong("guest_trial", pick.list.key, pick.song.id, { choices: [] });
  assert.deepEqual(first, { kind: "ranked", count: 1 });
  const again = await placePickedSong("guest_trial", pick.list.key, pick.song.id, { choices: [] });
  assert.equal(again.kind, "solo");
  assert.deepEqual((await getRanking("guest_trial", "a:2")).map(r => r.song.id), [1]);
});
