import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { and, eq } from "drizzle-orm";

test("friend invitations", async (t) => {
  // The application opens its singleton connection at import time.
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  t.after(() => db.$client.close());
  const {
    acceptInvite, areFriends, createInvite, findInvite, getFriends,
    getInviteStatus, getPendingInvites, removeFriend, revokeInvite,
  } = await import("@/lib/friends/data");
  const ddl = await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  );
  await db.$client.batch(ddl);

  const guest = "guest_00000000-0000-4000-8000-000000000000";
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem" },
    { id: 2, deezerArtistId: 42, name: "Zed" },
  ]);
  await db.insert(schema.songs).values([
    { id: 1, primaryArtist: "Eminem", title: "One", eminemRole: "primary" },
    { id: 2, primaryArtist: "Zed", title: "Two", eminemRole: "primary" },
  ]);
  await db.insert(schema.screenTitles).values([
    { id: "tt1234567", kind: "shows", title: "A show", genres: ["Comedy"] },
    { id: "tt2345678", kind: "movies", title: "A movie", genres: ["Drama"] },
  ]);
  t.beforeEach(async () => {
    // Foreign keys cascade to invites, friendships and rankings.
    await db.delete(schema.users);
    await db.insert(schema.users).values([
      { id: "alice", name: "Alice", email: "alice@example.org" },
      { id: "bob", name: "Bob", email: "bob@example.org" },
      { id: "cam", name: "Cam", email: "cam@example.org" },
      { id: guest },
    ]);
    await db.insert(schema.rankings).values([
      { userId: "alice", listKey: "all", songId: 1, position: 1 },
      { userId: "alice", listKey: "a:2", songId: 2, position: 1 },
      { userId: "bob", listKey: "a:1", songId: 1, position: 1 },
      { userId: guest, listKey: "all", songId: 1, position: 1 },
    ]);
  });

  await t.test("an invite or preview alone never adds a friend", async () => {
    const token = await createInvite("alice", "a:2");
    assert.deepEqual(await findInvite(token), { senderId: "alice", listKey: "a:2" });
    assert.equal(await getInviteStatus(token, "alice", "a:2", null), "available");
    assert.equal(await getInviteStatus(token, "alice", "a:2", "bob"), "available");
    assert.equal(await getInviteStatus(token, "alice", "a:2", "alice"), "self");
    assert.deepEqual(await getFriends("alice"), []);
    assert.deepEqual(await getFriends("bob"), []);
    assert.deepEqual(await getPendingInvites("bob"), []);
    const [pending] = await getPendingInvites("alice");
    assert.equal(pending.label, "Zed");
    assert.ok(pending.suffix && token.endsWith(pending.suffix));
    assert.equal(pending.expiresAt.getTime() - pending.createdAt.getTime(), 7 * 86_400_000);
    assert.ok(!JSON.stringify(pending).includes(token));
    assert.equal(await findInvite(pending.id), null);
  });

  for (const kind of ["shows", "movies"] as const) {
    await t.test(`${kind} invites require the matching list and explicit acceptance`, async () => {
      const other = kind === "shows" ? "movies" : "shows";
      const titleId = kind === "shows" ? "tt1234567" : "tt2345678";
      await assert.rejects(createInvite("alice", kind)); // Has songs only.
      await db.insert(schema.screenRankings).values({ userId: "cam", kind, titleId, position: 1 });
      await assert.rejects(createInvite("cam", other));
      const token = await createInvite("cam", kind);
      assert.deepEqual(await findInvite(token), { senderId: "cam", listKey: kind });
      assert.equal((await getPendingInvites("cam"))[0].label, kind === "shows" ? "TV shows" : "Movies");
      assert.equal(await getInviteStatus(token, "cam", kind, null), "available");
      assert.equal(await acceptInvite(token, "cam", other, "bob"), "invalid");
      assert.equal(await acceptInvite(token, "cam", kind, guest), "invalid");
      assert.equal(await areFriends("cam", "bob"), false);
      assert.equal(await acceptInvite(token, "cam", kind, "bob"), "friends");
      assert.equal(await areFriends("bob", "cam"), true);
      assert.equal(await acceptInvite(token, "cam", kind, "alice"), "used");
      const next = await createInvite("cam", kind);
      await db.delete(schema.screenRankings).where(eq(schema.screenRankings.userId, "cam"));
      assert.equal(await acceptInvite(next, "cam", kind, "alice"), "invalid");
    });
  }

  await t.test("only a real account can accept a matching, non-self invitation", async () => {
    await assert.rejects(createInvite(guest, "all"));
    await assert.rejects(createInvite("cam", "all")); // No ranked songs.
    const token = await createInvite("alice", "all");
    assert.equal(await acceptInvite("", "alice", "all", "bob"), "invalid");
    assert.equal(await acceptInvite(token, "cam", "all", "bob"), "invalid");
    assert.equal(await acceptInvite(token, "alice", "a:2", "bob"), "invalid");
    assert.equal(await acceptInvite(token, "alice", "all", guest), "invalid");
    assert.equal(await acceptInvite(token, "alice", "all", "missing"), "invalid");
    assert.equal(await acceptInvite(token, "alice", "all", "alice"), "self");
    assert.deepEqual(await getFriends("alice"), []);
    assert.equal(await getInviteStatus(token, "alice", "all", "bob"), "available");
  });

  await t.test("a list emptied after sharing cannot be used to add a friend", async () => {
    const token = await createInvite("alice", "a:2");
    const { rankings } = schema;
    await db.delete(rankings).where(and(eq(rankings.userId, "alice"), eq(rankings.listKey, "a:2")));
    assert.equal(await getInviteStatus(token, "alice", "a:2", "bob"), "invalid");
    assert.equal(await acceptInvite(token, "alice", "a:2", "bob"), "invalid");
    assert.deepEqual(await getFriends("bob"), []);
  });

  await t.test("acceptance adds both accounts once and keeps ranked lists current", async () => {
    await db.insert(schema.savedSongs).values({ userId: "alice", songId: 2 });
    const token = await createInvite("alice", "a:2");
    assert.equal(await acceptInvite(token, "alice", "a:2", "bob"), "friends");
    assert.equal(await acceptInvite(token, "alice", "a:2", "bob"), "friends");
    assert.ok(await areFriends("alice", "bob"));
    assert.ok(await areFriends("bob", "alice"));
    assert.deepEqual(await getPendingInvites("alice"), []);
    assert.deepEqual(await getFriends("cam"), []);
    assert.deepEqual(await getFriends("bob"), [{
      id: "alice", name: "Alice", image: null,
      lists: [
        { key: "a:2", label: "Zed", count: 1, pictureUrl: null },
        { key: "all", label: "All songs", count: 1, pictureUrl: null },
      ],
    }]);
    const [bob] = await getFriends("alice");
    assert.equal(bob.id, "bob");
    assert.equal(bob.lists[0].label, "Eminem");
    await db.insert(schema.rankings).values({
      userId: "alice", listKey: "all", songId: 2, position: 2,
    });
    assert.equal((await getFriends("bob"))[0].lists[1].count, 2);
    assert.equal(await removeFriend("cam", "alice"), false);
    assert.equal(await removeFriend("bob", "alice"), true);
    assert.deepEqual(await getFriends("bob"), []);
    assert.deepEqual(await getFriends("alice"), []);
    assert.equal(await acceptInvite(token, "alice", "a:2", "bob"), "used");
  });

  await t.test("only the sender can revoke and only the chosen link is revoked", async () => {
    const first = await createInvite("alice", "all");
    const [pending] = await getPendingInvites("alice");
    const second = await createInvite("alice", "all");
    assert.equal(await revokeInvite("bob", pending.id), false);
    assert.equal(await revokeInvite("alice", pending.id), true);
    assert.equal(await findInvite(first), null);
    assert.equal(await acceptInvite(first, "alice", "all", "bob"), "invalid");
    assert.equal(await acceptInvite(second, "alice", "all", "bob"), "friends");
  });

  await t.test("expired links disappear and cannot be accepted", async () => {
    const token = await createInvite("alice", "all");
    const [pending] = await getPendingInvites("alice");
    await db.update(schema.friendInvites).set({ expiresAt: new Date(0) })
      .where(eq(schema.friendInvites.id, pending.id));
    assert.deepEqual(await getPendingInvites("alice"), []);
    assert.equal(await getInviteStatus(token, "alice", "all", "bob"), "expired");
    assert.equal(await acceptInvite(token, "alice", "all", "bob"), "expired");
    assert.deepEqual(await getFriends("alice"), []);
  });

  await t.test("two simultaneous recipients cannot both redeem one link", async () => {
    const token = await createInvite("alice", "all");
    const results = await Promise.all([
      acceptInvite(token, "alice", "all", "bob"),
      acceptInvite(token, "alice", "all", "cam"),
    ]);
    assert.deepEqual(results.sort(), ["friends", "used"]);
    assert.equal((await getFriends("alice")).length, 1);
  });

  await t.test("crossed invitations still make a single mutual friendship", async () => {
    const fromAlice = await createInvite("alice", "all");
    const fromBob = await createInvite("bob", "a:1");
    await Promise.all([
      acceptInvite(fromBob, "bob", "a:1", "alice"),
      acceptInvite(fromAlice, "alice", "all", "bob"),
    ]);
    assert.equal((await getFriends("alice")).length, 1);
    assert.equal((await getFriends("bob")).length, 1);
    assert.equal(await removeFriend("alice", "bob"), true);
    assert.equal(await areFriends("bob", "alice"), false);
  });

  await t.test("a new recipient stays in Friends before ranking their first song", async () => {
    const token = await createInvite("alice", "all");
    assert.equal(await acceptInvite(token, "alice", "all", "cam"), "friends");
    const [cam] = await getFriends("alice");
    assert.equal(cam.id, "cam");
    assert.deepEqual(cam.lists, []);
    assert.equal((await getFriends("cam"))[0].lists[0].key, "all");
    await db.delete(schema.users).where(eq(schema.users.id, "cam"));
    assert.deepEqual(await getFriends("alice"), []);
    assert.equal(await acceptInvite(token, "alice", "all", "bob"), "used");
  });
});
