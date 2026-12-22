import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";

test("re-ranking on a shared song list commits only a completed comparison", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "song-reorder-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getRanking, withDisplayRanks } = await import("@/lib/ranking/queries");
  const { resolveSharedSong } = await import("@/lib/ranking/shared");
  const { reorderSong } = await import("@/lib/ranking/reorder");
  t.after(async () => {
    db.$client.close();
    await rm(dir, { recursive: true, force: true });
  });
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  const { users, songs, rankings, insertionSessions } = schema;
  const viewer = { userId: "reader", isGuest: false };
  const userId = viewer.userId;
  const listKey = "all";
  const songId = 5;
  const input = { accountId: userId, ownerId: "owner", songId, listKey, reorder: { choices: [] } };
  await db.insert(users).values([{ id: "owner" }, { id: userId }]);
  await db.insert(songs).values([1, 2, 3, 4, 5, 6].map(id => ({
    id, title: "Song " + id, primaryArtist: "Artist", eminemRole: "primary" as const,
  })));
  await db.insert(rankings).values([
    { userId: "owner", listKey, position: 1, songId },
    { userId: "owner", listKey, position: 2, songId: 6 },
    ...[1, 2, 3, 4, 5].map(id => ({
      userId, listKey, position: id, songId: id, tiedWithSongId: id === 3 ? 2 : null,
    })),
  ]);
  const mine = async () => withDisplayRanks(await getRanking(userId, listKey))
    .map(row => [row.song.id, row.displayRank]);
  const before = await mine();
  const owner = await getRanking("owner", listKey);
  assert.equal((await resolveSharedSong(viewer, input)).kind, "reorder");
  assert.equal((await resolveSharedSong(viewer, { ...input, songId: 6 })).kind, "unavailable");
  assert.equal((await resolveSharedSong(viewer, { ...input, songId: 4 })).kind, "unavailable");
  assert.equal((await resolveSharedSong(null, input)).kind, "account-changed");

  const [session] = await db.insert(insertionSessions).values({
    userId, listKey, targetSongId: 6, low: 1, high: 3, questionsAsked: 1,
  }).returning();
  const start = await reorderSong(userId, listKey, songId, input.reorder);
  assert.equal(start.kind, "compare");
  assert.equal(start.opponent.id, 2);
  const { version } = start.reorder;
  const next = await reorderSong(userId, listKey, songId, { version, choices: ["target"] });
  assert.equal(next.kind, "compare");
  assert.equal(next.opponent.id, 1);
  assert.deepEqual(await mine(), before);
  const confirm = await reorderSong(userId, listKey, songId, { version, choices: ["tie"] });
  assert.deepEqual(confirm, { kind: "confirm", sessionId: session.id });
  assert.deepEqual(await mine(), before);
  assert.equal((await reorderSong(userId, listKey, songId, {
    version, choices: ["tie"],
  }, session.id)).kind, "ranked");
  assert.deepEqual(await mine(), [[1, 1], [2, 2], [3, 2], [5, 2], [4, 5]]);
  assert.equal((await db.select().from(insertionSessions).where(eq(insertionSessions.id, session.id)).get())?.status, "abandoned");
  assert.equal((await reorderSong(userId, listKey, songId, {
    version, choices: ["target", "target"],
  })).kind, "unavailable");

  // Pull the middle song out of a three-way tie and leave its partners tied.
  const again = await reorderSong(userId, listKey, 3, { choices: [] });
  assert.equal(again.kind, "compare");
  assert.equal((await reorderSong(userId, listKey, 3, {
    version: again.reorder.version, choices: ["target", "target"],
  })).kind, "ranked");
  assert.deepEqual(await mine(), [[3, 1], [1, 2], [2, 3], [5, 3], [4, 5]]);
  assert.deepEqual(await getRanking("owner", listKey), owner);
});
