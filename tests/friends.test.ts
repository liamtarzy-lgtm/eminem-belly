import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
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
    getInviteStatus, getPendingInvites, openInvite, removeFriend, revokeInvite,
  } = await import("@/lib/friends/data");
  function browser(token: string) {
    return { token, browserKey: randomBytes(32).toString("base64url") };
  }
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
    { id: "novel", kind: "books", title: "A book", genres: [] },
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
    const ticket = browser(await createInvite("alice", "a:2"));
    assert.deepEqual(await findInvite(ticket.token), { senderId: "alice", listKey: "a:2", canOpen: true });
    assert.equal(await getInviteStatus(ticket, "alice", "a:2", null), "unclaimed");
    assert.equal(await getInviteStatus(ticket, "alice", "a:2", "bob"), "unclaimed");
    assert.equal(await getInviteStatus(ticket, "alice", "a:2", "alice"), "self");
    assert.deepEqual(await getFriends("alice"), []);
    assert.deepEqual(await getFriends("bob"), []);
    assert.deepEqual(await getPendingInvites("bob"), []);
    const [pending] = await getPendingInvites("alice");
    assert.equal(pending.label, "Zed");
    assert.equal(pending.opened, false);
    assert.ok(pending.suffix && ticket.token.endsWith(pending.suffix));
    assert.equal(pending.expiresAt.getTime() - pending.createdAt.getTime(), 7 * 86_400_000);
    assert.ok(!JSON.stringify(pending).includes(ticket.token));
    assert.equal(await findInvite(pending.id), null);
  });

  await t.test("previews don't reserve a link and returning visits can't replace the winning cookie", async () => {
    const { GET } = await import("@/app/invite/[token]/route");
    const { inviteCookie, parseInviteCookie } = await import("@/lib/friends/invitation");
    const token = await createInvite("alice", "all");
    const ref = token.slice(-12);
    const visit = () => GET(new Request(`https://example.org/invite/${token}`), {
      params: Promise.resolve({ token }),
    });
    const preview = await visit();
    assert.equal(preview.status, 303);
    assert.equal(preview.headers.get("location"), `/share/alice?list=all&request=${ref}`);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");
    assert.equal(preview.headers.get("referrer-policy"), "no-referrer");
    assert.equal((await getPendingInvites("alice"))[0].opened, false);
    const first = await visit();
    const cookie = first.cookies.get(inviteCookie(ref));
    assert.ok(cookie?.httpOnly);
    assert.equal(cookie.path, "/share/alice");
    assert.equal(parseInviteCookie(ref, token), null);
    const ticket = parseInviteCookie(ref, cookie.value);
    assert.ok(ticket);
    assert.notEqual(cookie.value, preview.cookies.get(inviteCookie(ref))?.value);
    assert.equal(await openInvite(ticket, "alice", "all", "bob"), "available");
    const repeat = await visit();
    assert.equal(repeat.headers.get("location"), first.headers.get("location"));
    assert.equal(repeat.headers.get("set-cookie"), null);
    assert.equal(await acceptInvite(ticket, "alice", "all", "bob"), "accepted");
    assert.equal((await visit()).headers.get("set-cookie"), null);
  });

  await t.test("the first browser keeps the invite through sign-in, even if forwarded before acceptance", async () => {
    const ticket = browser(await createInvite("alice", "all"));
    const forwarded = browser(ticket.token);
    assert.equal(await openInvite(ticket, "alice", "all", null), "available");
    assert.equal((await findInvite(ticket.token))?.canOpen, false);
    const [pending] = await getPendingInvites("alice");
    assert.equal(pending.opened, true);
    assert.ok(!JSON.stringify(pending).includes(ticket.browserKey));
    assert.equal(await openInvite(forwarded, "alice", "all", "cam"), "used");
    assert.equal(await acceptInvite(forwarded, "alice", "all", "cam"), "used");
    assert.equal(await getInviteStatus(ticket, "alice", "all", "bob"), "unclaimed");
    assert.equal(await openInvite(ticket, "alice", "all", "bob"), "available");
    assert.equal(await openInvite(ticket, "alice", "all", "cam"), "used");
    assert.equal(await acceptInvite(ticket, "alice", "all", "cam"), "used");
    assert.equal(await acceptInvite(forwarded, "alice", "all", "bob"), "used");
    assert.deepEqual(await getFriends("alice"), []);
    assert.equal(await acceptInvite(ticket, "alice", "all", "bob"), "accepted");
  });

  await t.test("existing friends silently consume a fresh invite without creating a new friendship", async () => {
    const first = browser(await createInvite("alice", "all"));
    await openInvite(first, "alice", "all", "bob");
    await acceptInvite(first, "alice", "all", "bob");
    const again = browser(await createInvite("alice", "a:2"));
    assert.equal(await openInvite(again, "alice", "a:2", "bob"), "friends");
    assert.equal(await getInviteStatus(first, "alice", "all", "bob"), "friends");
    assert.deepEqual(await getPendingInvites("alice"), []);
    assert.equal((await getFriends("alice")).length, 1);
    assert.equal(await openInvite(browser(again.token), "alice", "a:2", "cam"), "used");
    await removeFriend("bob", "alice");
    assert.equal(await acceptInvite(again, "alice", "a:2", "bob"), "used");
  });

  for (const [kind, titleId, label] of [
    ["shows", "tt1234567", "TV shows"],
    ["movies", "tt2345678", "Movies"],
    ["books", "novel", "Books"],
  ] as const) {
    await t.test(`${kind} invites require the matching list and explicit acceptance`, async () => {
      const other = kind === "shows" ? "movies" : "shows";
      await assert.rejects(createInvite("alice", kind)); // Has songs only.
      await db.insert(schema.screenRankings).values({ userId: "cam", kind, titleId, position: 1 });
      await assert.rejects(createInvite("cam", other));
      const ticket = browser(await createInvite("cam", kind));
      assert.deepEqual(await findInvite(ticket.token), { senderId: "cam", listKey: kind, canOpen: true });
      assert.equal((await getPendingInvites("cam"))[0].label, label);
      assert.equal(await openInvite(ticket, "cam", kind, "bob"), "available");
      assert.equal(await acceptInvite(ticket, "cam", other, "bob"), "invalid");
      assert.equal(await acceptInvite(ticket, "cam", kind, guest), "invalid");
      assert.equal(await areFriends("cam", "bob"), false);
      assert.equal(await acceptInvite(ticket, "cam", kind, "bob"), "accepted");
      assert.equal(await areFriends("bob", "cam"), true);
      assert.equal(await acceptInvite(ticket, "cam", kind, "alice"), "used");
      const next = browser(await createInvite("cam", kind));
      await db.delete(schema.screenRankings).where(eq(schema.screenRankings.userId, "cam"));
      assert.equal(await acceptInvite(next, "cam", kind, "alice"), "invalid");
    });
  }

  await t.test("only a real account can accept a matching, non-self invitation", async () => {
    await assert.rejects(createInvite(guest, "all"));
    await assert.rejects(createInvite("cam", "all")); // No ranked songs.
    const ticket = browser(await createInvite("alice", "all"));
    assert.equal(await openInvite(ticket, "alice", "all", "alice"), "self");
    assert.equal(await openInvite(ticket, "alice", "all", guest), "invalid");
    assert.equal(await openInvite(ticket, "alice", "all", "missing"), "invalid");
    assert.equal(await acceptInvite(ticket, "alice", "all", "bob"), "invalid");
    assert.equal(await acceptInvite(browser(""), "alice", "all", "bob"), "invalid");
    assert.equal(await acceptInvite(ticket, "cam", "all", "bob"), "invalid");
    assert.equal(await acceptInvite(ticket, "alice", "a:2", "bob"), "invalid");
    assert.equal(await acceptInvite(ticket, "alice", "all", guest), "invalid");
    assert.equal(await acceptInvite(ticket, "alice", "all", "missing"), "invalid");
    assert.equal(await acceptInvite(ticket, "alice", "all", "alice"), "self");
    assert.deepEqual(await getFriends("alice"), []);
    assert.equal(await openInvite(ticket, "alice", "all", "bob"), "available");
  });

  await t.test("a list emptied after sharing cannot be used to add a friend", async () => {
    const ticket = browser(await createInvite("alice", "a:2"));
    await openInvite(ticket, "alice", "a:2", "bob");
    const { rankings } = schema;
    await db.delete(rankings).where(and(eq(rankings.userId, "alice"), eq(rankings.listKey, "a:2")));
    assert.equal(await getInviteStatus(ticket, "alice", "a:2", "bob"), "invalid");
    assert.equal(await acceptInvite(ticket, "alice", "a:2", "bob"), "invalid");
    assert.deepEqual(await getFriends("bob"), []);
  });

  await t.test("a private list cannot be invited, previewed, reserved or redeemed", async () => {
    const ticket = browser(await createInvite("alice", "a:2"));
    const unopened = browser(await createInvite("alice", "a:2"));
    await openInvite(ticket, "alice", "a:2", "bob");
    // Keep the existing invites in the database to exercise the read/write
    // checks independently of automatic revocation when settings change.
    await db.insert(schema.rankingVisibility).values({
      userId: "alice", scope: "a:2", audience: "private",
    });
    await assert.rejects(createInvite("alice", "a:2"));
    assert.equal(await findInvite(unopened.token), null);
    assert.equal(await openInvite(unopened, "alice", "a:2", "cam"), "invalid");
    assert.equal(await getInviteStatus(ticket, "alice", "a:2", "bob"), "invalid");
    assert.equal(await acceptInvite(ticket, "alice", "a:2", "bob"), "invalid");
    assert.deepEqual(await getFriends("bob"), []);
    assert.ok(await createInvite("alice", "all"));
  });

  await t.test("friends retain only visible rankings and can remove private accounts", async () => {
    await db.insert(schema.friendships).values({
      userA: "alice", userB: "bob", senderId: "alice", listKey: "a:2",
    });
    await db.insert(schema.rankingVisibility).values([
      { userId: "alice", scope: "a:2", audience: "private" },
      { userId: "alice", scope: "all", audience: "unlisted" },
    ]);
    assert.deepEqual((await getFriends("bob"))[0].lists.map((list) => list.key), ["all"]);
    await db.update(schema.users).set({ image: "https://lh3.googleusercontent.com/avatar" })
      .where(eq(schema.users.id, "alice"));
    await db.insert(schema.rankingVisibility).values({
      userId: "alice", scope: "profile", audience: "private",
    });
    await assert.rejects(createInvite("alice", "all"));
    assert.deepEqual(await getFriends("bob"), [{
      id: "alice", name: "Alice", image: null, private: true, lists: [],
    }]);
    assert.equal(await removeFriend("bob", "alice"), true);
  });

  await t.test("acceptance adds both accounts once and keeps ranked lists current", async () => {
    await db.insert(schema.savedSongs).values({ userId: "alice", songId: 2 });
    const ticket = browser(await createInvite("alice", "a:2"));
    assert.equal(await openInvite(ticket, "alice", "a:2", "bob"), "available");
    assert.equal(await acceptInvite(ticket, "alice", "a:2", "bob"), "accepted");
    assert.equal(await acceptInvite(ticket, "alice", "a:2", "bob"), "friends");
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
    assert.equal(await acceptInvite(ticket, "alice", "a:2", "bob"), "used");
  });

  await t.test("only the sender can revoke and only the chosen link is revoked", async () => {
    const first = browser(await createInvite("alice", "all"));
    const [pending] = await getPendingInvites("alice");
    const second = browser(await createInvite("alice", "all"));
    await openInvite(first, "alice", "all", "bob");
    await openInvite(second, "alice", "all", "bob");
    assert.equal(await revokeInvite("bob", pending.id), false);
    assert.equal(await revokeInvite("alice", pending.id), true);
    assert.equal(await findInvite(first.token), null);
    assert.equal(await acceptInvite(first, "alice", "all", "bob"), "invalid");
    assert.equal(await acceptInvite(second, "alice", "all", "bob"), "accepted");
  });

  await t.test("expired links disappear and cannot be accepted", async () => {
    const ticket = browser(await createInvite("alice", "all"));
    const [pending] = await getPendingInvites("alice");
    await openInvite(ticket, "alice", "all", "bob");
    await db.update(schema.friendInvites).set({ expiresAt: new Date(0) })
      .where(eq(schema.friendInvites.id, pending.id));
    assert.deepEqual(await getPendingInvites("alice"), []);
    assert.equal(await getInviteStatus(ticket, "alice", "all", "bob"), "expired");
    assert.equal(await acceptInvite(ticket, "alice", "all", "bob"), "expired");
    assert.deepEqual(await getFriends("alice"), []);
  });

  await t.test("two simultaneous recipients cannot both redeem one link", async () => {
    const ticket = browser(await createInvite("alice", "all"));
    const other = browser(ticket.token);
    const opens = await Promise.all([
      openInvite(ticket, "alice", "all", "bob"),
      openInvite(other, "alice", "all", "cam"),
    ]);
    assert.deepEqual(opens.sort(), ["available", "used"]);
    assert.deepEqual(await getFriends("alice"), []);
    const results = await Promise.all([
      acceptInvite(ticket, "alice", "all", "bob"),
      acceptInvite(other, "alice", "all", "cam"),
    ]);
    assert.deepEqual(results.sort(), ["accepted", "used"]);
    assert.equal((await getFriends("alice")).length, 1);
  });

  await t.test("crossed invitations still make a single mutual friendship", async () => {
    const fromAlice = browser(await createInvite("alice", "all"));
    const fromBob = browser(await createInvite("bob", "a:1"));
    await openInvite(fromBob, "bob", "a:1", "alice");
    await openInvite(fromAlice, "alice", "all", "bob");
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
    const ticket = browser(await createInvite("alice", "all"));
    await openInvite(ticket, "alice", "all", "cam");
    assert.equal(await acceptInvite(ticket, "alice", "all", "cam"), "accepted");
    const [cam] = await getFriends("alice");
    assert.equal(cam.id, "cam");
    assert.deepEqual(cam.lists, []);
    assert.equal((await getFriends("cam"))[0].lists[0].key, "all");
    await db.delete(schema.users).where(eq(schema.users.id, "cam"));
    assert.deepEqual(await getFriends("alice"), []);
    assert.equal(await acceptInvite(ticket, "alice", "all", "bob"), "used");
  });
});
