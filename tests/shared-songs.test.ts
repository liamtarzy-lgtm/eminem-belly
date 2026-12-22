import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("rank a song from another person's list", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { resolveSharedSong } = await import("@/lib/ranking/shared");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));
  const viewer = { userId: "bob", isGuest: false };
  const input = { accountId: "bob", ownerId: "alice", listKey: "a:2", songId: 1 };
  await db.insert(schema.users).values([{ id: "alice" }, { id: "bob" }]);
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem" },
    { id: 2, deezerArtistId: 42, name: "Other" },
  ]);
  await db.insert(schema.songs).values([1, 2].map((id) => ({
    id, title: `Song ${id}`, primaryArtist: "Other", eminemRole: "primary" as const,
  })));
  const rows = [
    { userId: "alice", listKey: "a:2", songId: 1, position: 1 },
    { userId: "alice", listKey: "all", songId: 1, position: 1 },
    { userId: "bob", listKey: "all", songId: 1, position: 1 },
  ];
  await db.insert(schema.rankings).values(rows);

  await t.test("uses the shared artist and exact song for accounts and guests", async () => {
    for (const person of [viewer, { userId: "guest_123", isGuest: true }, null]) {
      const accountId = person && !person.isGuest ? person.userId : null;
      const target = await resolveSharedSong(person, { ...input, accountId });
      assert.equal(target.kind, "start");
      assert.equal(target.list.key, "a:2");
      assert.equal(target.target.id, 1);
    }
    assert.equal((await resolveSharedSong(viewer, { ...input, listKey: "all" })).kind, "ranked");
  });

  await t.test("rejects a changed account and a missing or mismatched shared row", async () => {
    assert.equal((await resolveSharedSong(null, input)).kind, "account-changed");
    assert.equal((await resolveSharedSong(viewer, { ...input, accountId: "cam" })).kind, "account-changed");
    for (const patch of [
      { ownerId: "bob" }, { ownerId: "unknown" }, { listKey: "a:1" }, { listKey: "movies" },
      { listKey: "a:02" }, { songId: 2 }, { songId: -1 },
    ]) {
      assert.equal((await resolveSharedSong(viewer, { ...input, ...patch })).kind, "unavailable");
    }
  });

  await t.test("resumes a matching comparison and requires consent to replace other answers", async () => {
    await db.insert(schema.insertionSessions).values({
      userId: viewer.userId, targetSongId: 1, listKey: input.listKey, low: 1, high: 2,
    });
    assert.equal((await resolveSharedSong(viewer, input)).kind, "resume");
    await db.update(schema.insertionSessions).set({ targetSongId: 2, questionsAsked: 1 });
    const decision = await resolveSharedSong(viewer, input);
    assert.equal(decision.kind, "confirm");
    assert.equal((await resolveSharedSong(viewer, { ...input, replaceSessionId: 0 })).kind, "confirm");
    const confirmed = await resolveSharedSong(viewer, { ...input, replaceSessionId: decision.sessionId });
    assert.equal(confirmed.kind, "start");
    assert.equal((await db.select().from(schema.rankings)).length, rows.length);
    assert.equal((await db.select().from(schema.insertionSessions))[0].status, "active");
  });

  await t.test("answers only the current opponent on the viewer's active shared song", async () => {
    await db.insert(schema.rankings).values({
      userId: viewer.userId, listKey: input.listKey, songId: 2, position: 1,
    });
    const [session] = await db.update(schema.insertionSessions)
      .set({ targetSongId: 1, questionsAsked: 0 }).returning();
    const answer = { sessionId: session.id, opponentSongId: 2, choice: "target" as const };
    for (const choice of ["target", "opponent", "tie"] as const) {
      const resolved = await resolveSharedSong(viewer, { ...input, answer: { ...answer, choice } });
      assert.equal(resolved.kind, "answer");
      assert.equal(resolved.session.id, session.id);
      assert.equal(resolved.list.key, input.listKey);
    }
    for (const patch of [
      { sessionId: session.id + 1 }, { opponentSongId: 1 }, { choice: "back" as const },
    ]) {
      const stale = await resolveSharedSong(viewer, { ...input, answer: { ...answer, ...patch } });
      assert.equal(stale.kind, "unavailable");
    }
    assert.equal((await resolveSharedSong(null, { ...input, answer })).kind, "account-changed");
    await db.update(schema.insertionSessions).set({ status: "abandoned" });
    assert.equal((await resolveSharedSong(viewer, { ...input, answer })).kind, "unavailable");
  });
});
