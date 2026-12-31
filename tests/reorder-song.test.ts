import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";

let dir: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "song-reorder-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values([{ id: "owner" }, { id: "reader" }]);
  await db.insert(schema.songs).values([1, 2, 3, 4, 5, 6].map(id => ({
    id, title: "Song " + id, primaryArtist: "Artist", eminemRole: "primary" as const,
  })));
});

after(async () => {
  const { db } = await import("@/db");
  db.$client.close();
  await rm(dir, { recursive: true, force: true });
});

test("manual moves pass whole ties, reconnect old peers and leave unrelated links intact", async () => {
  const { db, schema } = await import("@/db");
  const { getRanking, withDisplayRanks, getStats } = await import("@/lib/ranking/queries");
  const { songListVersion } = await import("@/lib/ranking/rerank");
  const { moveSongInList } = await import("@/lib/ranking/reorder");
  const userId = "owner", listKey = "a:31";
  await db.insert(schema.rankings).values([null, 3, 4, 3, 6, 5].map((tie, i) => ({
    userId, listKey, songId: i + 1, position: i + 1, tiedWithSongId: tie,
  })));
  const mine = () => getRanking(userId, listKey);
  const original = await mine();
  const version = songListVersion(userId, listKey, original);
  const move = async (songId: number, to: number) => {
    const current = songListVersion(userId, listKey, await mine());
    assert.equal(await moveSongInList(userId, listKey, current, songId, to), "ok");
    const rows = withDisplayRanks(await mine());
    assert.deepEqual(rows.map(row => row.position), [1, 2, 3, 4, 5, 6]);
    return rows.map(row => [row.song.id, row.displayRank]);
  };
  assert.equal(await moveSongInList(userId, listKey, version, 3, 2), "ok");
  assert.deepEqual(await mine(), original);
  assert.deepEqual(await move(3, 4), [[1, 1], [2, 2], [4, 2], [5, 4], [6, 4], [3, 6]]);
  assert.deepEqual((await mine()).map(row => row.tiedWithSongId), [null, null, 2, 6, 5, null]);
  assert.equal(await moveSongInList(userId, listKey, version, 3, 0), "stale");
  assert.deepEqual(await move(3, 4), [[1, 1], [2, 2], [4, 2], [3, 4], [5, 5], [6, 5]]);
  assert.deepEqual(await move(2, 2), [[1, 1], [4, 2], [2, 3], [3, 4], [5, 5], [6, 5]]);
  assert.deepEqual(await move(6, 0), [[6, 1], [1, 2], [4, 3], [2, 4], [3, 5], [5, 6]]);
  assert.equal((await getStats(userId, listKey)).comparisons, 0);
});

test("manual moves reject bad destinations and stale accounts, lists, ties and comparisons", async () => {
  const { db, schema } = await import("@/db");
  const { getRanking, getActiveSession } = await import("@/lib/ranking/queries");
  const { songListVersion } = await import("@/lib/ranking/rerank");
  const { moveSongInList } = await import("@/lib/ranking/reorder");
  const userId = "owner", listKey = "a:32";
  for (const [user, key] of [[userId, listKey], ["reader", listKey], [userId, "a:33"]]) {
    await db.insert(schema.rankings).values([1, 2, 3].map(id => ({
      userId: user, listKey: key, songId: id, position: id,
    })));
  }
  const mine = () => getRanking(userId, listKey);
  const others = () => Promise.all([getRanking("reader", listKey), getRanking(userId, "a:33")]);
  const before = await others();
  const initial = await mine();
  const version = songListVersion(userId, listKey, initial);
  for (const [songId, to] of [[4, 0], [1, -1], [1, 0.5], [1, 3], [1, NaN]]) {
    assert.equal(await moveSongInList(userId, listKey, version, songId, to), "stale");
  }
  assert.equal(await moveSongInList("reader", listKey, version, 3, 0), "stale");
  assert.equal(await moveSongInList(userId, "a:33", version, 3, 0), "stale");
  assert.deepEqual(await mine(), initial);
  // This old, nonadjacent link must never turn into a tie after moving song 2.
  await db.update(schema.rankings).set({ tiedWithSongId: 3 })
    .where(eq(schema.rankings.id, initial[0].rankingId));
  assert.equal(await moveSongInList(userId, listKey, version, 2, 2), "stale");
  const [active] = await db.insert(schema.insertionSessions).values({
    userId, listKey, targetSongId: 4, low: 1, high: 4, skippedOpponentIds: [1],
  }).returning();
  const current = songListVersion(userId, listKey, await mine(), active);
  assert.equal(await moveSongInList(userId, listKey, current, 2, 2), "ok");
  const moved = await mine();
  assert.deepEqual(moved.map(r => [r.song.id, r.tiedWithSongId]), [[1, null], [3, null], [2, null]]);
  assert.deepEqual(await getActiveSession(userId, listKey), active);
  const [answered] = await db.update(schema.insertionSessions).set({ questionsAsked: 1, high: 2 })
    .where(eq(schema.insertionSessions.id, active.id)).returning();
  assert.equal(await moveSongInList(userId, listKey, songListVersion(userId, listKey, moved, active), 3, 0), "stale");
  assert.equal(await moveSongInList(userId, listKey, songListVersion(userId, listKey, moved, answered), 3, 0), "busy");
  assert.deepEqual(await getActiveSession(userId, listKey), answered);
  assert.deepEqual(await mine(), moved);
  assert.deepEqual(await others(), before);
});

test("re-ranking on a shared song list commits only a completed comparison", async () => {
  const { db, schema } = await import("@/db");
  const { getRanking, withDisplayRanks } = await import("@/lib/ranking/queries");
  const { resolveSharedSong } = await import("@/lib/ranking/shared");
  const { reorderSong } = await import("@/lib/ranking/reorder");
  const { rankings, insertionSessions } = schema;
  const viewer = { userId: "reader", isGuest: false };
  const userId = viewer.userId;
  const listKey = "all";
  const songId = 5;
  const input = { accountId: userId, ownerId: "owner", songId, listKey, reorder: { choices: [] } };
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
  const moved = await reorderSong(userId, listKey, songId, {
    version, choices: ["tie"],
  }, session.id);
  assert.equal(moved.kind, "ranked");
  assert.equal(moved.count, undefined, "a reorder must not count as a new placement");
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

test("a first browse pick replaces an unasked pair and requires no comparison", async () => {
  const { db, schema } = await import("@/db");
  const { placePickedSong, reorderSong } = await import("@/lib/ranking/reorder");
  const { getRanking, getActiveSession } = await import("@/lib/ranking/queries");
  const userId = "reader", listKey = "a:1";
  await db.insert(schema.insertionSessions).values({
    userId, listKey, targetSongId: 1, pairSongId: 2, low: 1, high: 1,
  });
  const draft = { choices: [] };
  assert.equal((await reorderSong(userId, listKey, 3, draft)).kind, "unavailable");
  assert.deepEqual(await placePickedSong(userId, listKey, 3, draft), { kind: "ranked", count: 1 });
  assert.equal(await getActiveSession(userId, listKey), undefined);
  assert.equal((await placePickedSong(userId, listKey, 3, draft)).kind, "solo");
  assert.equal((await reorderSong(userId, listKey, 3, draft)).kind, "unavailable");
  const rows = await getRanking(userId, listKey);
  assert.deepEqual(rows.map(r => [r.song.id, r.position]), [[3, 1]]);
  assert.equal((await db.select().from(schema.comparisons)
    .where(eq(schema.comparisons.listKey, listKey))).length, 0);
});

test("artist browsing borrows a starter opponent and saves just the two compared songs", async () => {
  const { db, schema } = await import("@/db");
  const { placePickedSong } = await import("@/lib/ranking/reorder");
  const { getActiveSession, getRanking, withDisplayRanks } = await import("@/lib/ranking/queries");
  const userId = "reader";
  for (const [listKey, songId, opponent, choice, expected] of [
    ["a:6", 1, 2, "target",   [[1, 1], [2, 2]]],
    ["a:7", 2, 1, "opponent", [[1, 1], [2, 2]]],
    ["a:8", 3, 1, "tie",      [[3, 1], [1, 1]]],
  ] as const) {
    const [starter] = await db.insert(schema.insertionSessions).values({
      userId, listKey, targetSongId: 1, pairSongId: 2, low: 1, high: 1,
    }).returning();
    const pick = await placePickedSong(userId, listKey, songId, { choices: [] }, undefined, true);
    assert.equal(pick.kind, "compare");
    assert.equal(pick.opponent.id, opponent);
    assert.deepEqual(pick.progress, { current: 1, max: 1 });
    assert.deepEqual(await getActiveSession(userId, listKey), starter);
    assert.deepEqual(await getRanking(userId, listKey), []);
    const result = await placePickedSong(userId, listKey, songId, {
      version: pick.reorder.version, choices: [choice],
    }, undefined, true);
    assert.equal(result.kind, "ranked");
    assert.equal(result.count, 2, "count placements, including both members of a tie");
    assert.deepEqual(withDisplayRanks(await getRanking(userId, listKey))
      .map(row => [row.song.id, row.displayRank]), expected);
    assert.equal(await getActiveSession(userId, listKey), undefined);
    const [, done] = await db.select().from(schema.insertionSessions)
      .where(eq(schema.insertionSessions.listKey, listKey)).orderBy(schema.insertionSessions.id);
    assert.equal(done.pairSongId, opponent);
    assert.equal(done.isRecompare, false);
    assert.equal(done.status, "completed");
  }
});

test("a starter swap invalidates the dialog and an empty list without a starter accepts a solo pick", async () => {
  const { db, schema } = await import("@/db");
  const { placePickedSong } = await import("@/lib/ranking/reorder");
  const { getRanking } = await import("@/lib/ranking/queries");
  const userId = "reader", listKey = "a:9";
  const [starter] = await db.insert(schema.insertionSessions).values({
    userId, listKey, targetSongId: 1, pairSongId: 2, low: 1, high: 1,
  }).returning();
  const pick = await placePickedSong(userId, listKey, 1, { choices: [] }, undefined, true);
  assert.equal(pick.kind, "compare");
  await db.update(schema.insertionSessions).set({ pairSongId: 3 }).where(eq(schema.insertionSessions.id, starter.id));
  assert.equal((await placePickedSong(userId, listKey, 1, {
    version: pick.reorder.version, choices: ["opponent"],
  }, undefined, true)).kind, "unavailable");
  assert.deepEqual(await getRanking(userId, listKey), []);
  assert.equal((await placePickedSong(userId, "a:10", 4, { choices: [] }, undefined, true)).kind, "ranked");
  assert.deepEqual((await getRanking(userId, "a:10")).map(row => [row.song.id, row.position]), [[4, 1]]);
});

test("browse drafts cannot cross accounts, lists or selected songs with identical rankings", async () => {
  const { db, schema } = await import("@/db");
  const { placePickedSong } = await import("@/lib/ranking/reorder");
  const { getRanking } = await import("@/lib/ranking/queries");
  for (const [userId, listKey] of [["reader", "a:2"], ["reader", "a:3"], ["owner", "a:2"]] as const) {
    await db.insert(schema.rankings).values({ userId, listKey, songId: 1, position: 1 });
  }
  const pick = await placePickedSong("reader", "a:2", 2, { choices: [] });
  assert.equal(pick.kind, "compare");
  const { version } = pick.reorder;
  for (const [userId, listKey, songId] of [
    ["owner", "a:2", 2], ["reader", "a:3", 2], ["reader", "a:2", 3],
  ] as const) {
    assert.equal((await placePickedSong(userId, listKey, songId, { version, choices: ["target"] })).kind, "unavailable");
    assert.equal((await getRanking(userId, listKey)).length, 1);
  }
  assert.equal((await placePickedSong("reader", "a:2", 2, { version, choices: ["opponent"] })).kind, "ranked");
  assert.equal((await placePickedSong("reader", "a:2", 2, { version, choices: ["target"] })).kind, "unavailable");
  assert.deepEqual((await getRanking("reader", "a:2")).map(r => r.song.id), [1, 2]);
});

test("browse compares against whole ties and protects unfinished sessions through the last pick", async () => {
  const { db, schema } = await import("@/db");
  const { placePickedSong } = await import("@/lib/ranking/reorder");
  const { getActiveSession, getRanking, withDisplayRanks } = await import("@/lib/ranking/queries");
  const userId = "reader", listKey = "a:4";
  const mine = async () => withDisplayRanks(await getRanking(userId, listKey))
    .map(r => [r.song.id, r.position, r.displayRank]);
  await db.insert(schema.rankings).values([1, 2, 3, 4].map(songId => ({
    userId, listKey, songId, position: songId, tiedWithSongId: songId === 3 ? 2 : null,
  })));
  const [same, other] = await db.insert(schema.insertionSessions)
    .values([listKey, "a:5"].map(key => ({
      userId, listKey: key, targetSongId: 6, low: 1, high: 3, questionsAsked: 1,
    }))).returning();
  const before = await mine();
  const start = await placePickedSong(userId, listKey, 5, { choices: [] });
  assert.equal(start.kind, "compare");
  assert.equal(start.opponent.id, 2);
  const { version } = start.reorder;
  const next = await placePickedSong(userId, listKey, 5, { version, choices: ["target"] });
  assert.equal(next.kind, "compare");
  assert.equal(next.opponent.id, 1);
  assert.deepEqual(await mine(), before);
  assert.deepEqual(await getActiveSession(userId, listKey), same);
  const save = (id?: number) => placePickedSong(userId, listKey, 5, { version, choices: ["tie"] }, id);
  assert.deepEqual(await save(), { kind: "confirm", sessionId: same.id });
  assert.deepEqual(await save(other.id), { kind: "confirm", sessionId: same.id });
  assert.deepEqual(await mine(), before);
  assert.equal((await save(same.id)).kind, "ranked");
  assert.deepEqual(await mine(), [[1, 1, 1], [2, 2, 2], [3, 3, 2], [5, 4, 2], [4, 5, 5]]);
  assert.equal(await getActiveSession(userId, listKey), undefined);
  assert.deepEqual(await getActiveSession(userId, "a:5"), other);

  const rerank = await placePickedSong(userId, listKey, 5, { choices: [] });
  assert.equal(rerank.kind, "compare");
  assert.equal((await placePickedSong(userId, listKey, 5, {
    version: rerank.reorder.version, choices: ["target", "target"],
  })).kind, "ranked");
  assert.deepEqual(await mine(), [[5, 1, 1], [1, 2, 2], [2, 3, 3], [3, 4, 3], [4, 5, 5]]);
});
