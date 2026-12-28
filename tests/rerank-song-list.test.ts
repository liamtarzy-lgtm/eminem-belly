import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { and, eq } from "drizzle-orm";

let dir: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "rerank-song-list-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values([{ id: "owner" }, { id: "other" }]);
  await db.insert(schema.songs).values([1, 2, 3, 4, 5].map(id => ({
    id, title: "Song " + id, primaryArtist: "Artist", eminemRole: "primary" as const,
  })));
  await db.insert(schema.savedSongs).values({ userId: "owner", songId: 1 });
  for (const [userId, listKey] of [["owner", "all"], ["owner", "a:1"], ["other", "all"]]) {
    await db.insert(schema.rankings).values([1, 2, 3, 4].map(songId => ({
      userId, listKey, songId, position: songId, tiedWithSongId: songId === 3 ? 2 : null,
    })));
    const [session] = await db.insert(schema.insertionSessions).values({
      userId, listKey, targetSongId: 5, low: 1, high: 3, questionsAsked: 1,
    }).returning();
    await db.insert(schema.comparisons).values({
      userId, listKey, sessionId: session.id, winnerSongId: 5, loserSongId: 3,
    });
  }
});

after(async () => {
  const { db } = await import("@/db");
  db.$client.close();
  await rm(dir, { recursive: true, force: true });
});

test("rerank erases only the confirmed music list and queues precisely its songs", async () => {
  const { db, schema } = await import("@/db");
  const { nextQueuedSong, resetSongList, songListVersion } = await import("@/lib/ranking/rerank");
  const { getRanking, getActiveSession, getStats, getSavedSongIds } = await import("@/lib/ranking/queries");
  const { placeQueuedSong } = await import("@/lib/ranking/reorder");
  const user = "owner", list = "all";
  const mine = () => getRanking(user, list);
  const original = await mine();
  const active = await getActiveSession(user, list);
  assert.ok(active);
  const version = songListVersion(user, list, original, active);
  const unaffected = () => Promise.all([
    getRanking("other", list), getActiveSession("other", list), getStats("other", list),
    getRanking(user, "a:1"), getActiveSession(user, "a:1"), getStats(user, "a:1"),
    getSavedSongIds(user),
  ]);
  const before = await unaffected();
  assert.equal(await resetSongList("other", list, version), false);
  assert.equal(await resetSongList(user, "a:1", version), false);
  assert.equal(await resetSongList(user, list, songListVersion(user, list, original)), false);
  const inList = and(eq(schema.rankings.listKey, list), eq(schema.rankings.userId, user));
  await db.update(schema.rankings).set({ tiedWithSongId: null }).where(inList);
  assert.equal(await resetSongList(user, list, version), false);
  assert.deepEqual(await getActiveSession(user, list), active);
  const current = songListVersion(user, list, await mine(), active);
  assert.equal(await resetSongList(user, list, current), true);
  assert.equal(await resetSongList(user, list, current), false);
  assert.equal((await getStats(user, list)).comparisons, 0);
  assert.equal(await getActiveSession(user, list), undefined);
  assert.deepEqual((await mine()).map(row => [row.position, row.tiedWithSongId]), [[1, null]]);
  assert.deepEqual(await unaffected(), before);

  for (let remaining = 3; remaining; remaining--) {
    const queued = await nextQueuedSong(user, list);
    assert.ok(queued);
    assert.equal(queued.remaining, remaining);
    const { song, id } = queued;
    const first = await placeQueuedSong(user, list, song.id, id, { choices: [] });
    assert.equal(first.kind, "compare");
    const answer = { version: first.reorder.version, choices: ["tie" as const] };
    assert.equal((await placeQueuedSong(user, list, song.id, id + 1, answer)).kind, "unavailable");
    assert.deepEqual(await nextQueuedSong(user, list), queued);
    assert.equal((await placeQueuedSong(user, list, song.id, id, answer)).kind, "ranked");
    assert.equal((await placeQueuedSong(user, list, song.id, id, answer)).kind, "unavailable");
    const partial = songListVersion(user, list, await mine());
    if (remaining > 1) assert.equal(await resetSongList(user, list, partial), false);
  }
  assert.equal(await nextQueuedSong(user, list), undefined);
  assert.equal((await getStats(user, list)).comparisons, 3);
  assert.deepEqual((await mine()).map(row => row.song.id).sort(), [1, 2, 3, 4]);
  assert.deepEqual((await mine()).map(row => row.position), [1, 2, 3, 4]);
  assert.deepEqual(await unaffected(), before);
});

test("artist reranks also count placements made through the ordinary song picker", async () => {
  const { db, schema } = await import("@/db");
  const { nextQueuedSong, resetSongList, songListVersion } = await import("@/lib/ranking/rerank");
  const { getRanking, getActiveSession } = await import("@/lib/ranking/queries");
  const { placePickedSong } = await import("@/lib/ranking/reorder");
  const user = "owner", list = "a:1";
  const version = songListVersion(user, list, await getRanking(user, list), await getActiveSession(user, list));
  assert.equal(await resetSongList(user, list, version), true);
  const queued = await nextQueuedSong(user, list);
  assert.ok(queued);
  assert.deepEqual(await nextQueuedSong(user, list, true), queued);
  await db.insert(schema.insertionSessions).values({
    userId: user, listKey: list, targetSongId: queued.song.id, low: 1, high: 2, status: "abandoned",
  });
  const swap = await nextQueuedSong(user, list, true);
  assert.ok(swap);
  assert.notEqual(swap.song.id, queued.song.id);
  assert.deepEqual(await nextQueuedSong(user, list), queued);
  const start = await placePickedSong(user, list, queued.song.id, { choices: [] });
  assert.equal(start.kind, "compare");
  const end = await placePickedSong(user, list, queued.song.id, {
    version: start.reorder.version, choices: ["target"],
  });
  assert.equal(end.kind, "ranked");
  assert.equal((await nextQueuedSong(user, list))?.remaining, 2);
  assert.equal(await nextQueuedSong(user, "all"), undefined);
});
