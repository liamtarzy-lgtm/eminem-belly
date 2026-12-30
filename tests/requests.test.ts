import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";

test("friend search and requests", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  process.env.AUTH_SECRET = "test-secret-for-search";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  t.after(() => db.$client.close());
  const {
    getFriendRequests, getRequestState, hasIncomingRequests, respondToRequest, searchPeople, sendFriendRequest,
  } = await import("@/lib/friends/requests");
  const { acceptInvite, areFriends, createInvite, getFriends, openInvite, removeFriend } =
    await import("@/lib/friends/data");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));

  const alice = "alice-private-id";
  const bob = "bob-private-id";
  const cam = "cam-private-id";
  const guest = "guest_123";
  const image = "https://lh3.googleusercontent.com/a/example=s96-c";
  const empty = { incoming: [], outgoing: [] };
  await db.insert(schema.songs).values({
    id: 1, title: "One", primaryArtist: "Eminem", eminemRole: "primary",
  });
  async function invite() {
    const token = await createInvite(alice, "all");
    return { token, browserKey: randomBytes(32).toString("base64url") };
  }
  t.beforeEach(async () => {
    await db.delete(schema.users);
    await db.insert(schema.users).values([
      { id: alice, name: "Alice West", email: "alice@example.org" },
      { id: bob, name: "Bob West", email: "robert@example.org", image },
      { id: cam, name: "Cam", email: "cam@example.org", image: "https://other.example.org/photo" },
      { id: guest, name: "Guest West" },
      { id: "missing-email", name: "West" },
      { id: "email-name", name: "west@example.org", email: "west@example.org" },
    ]);
    await db.insert(schema.rankings).values({ userId: alice, listKey: "all", songId: 1, position: 1 });
  });

  await t.test("only signed-in people can search by name, with no access to private IDs", async () => {
    for (const term of [" ", " w  ", "_%", "%e%", "robert", "west@example.org", "x".repeat(65)]) {
      assert.deepEqual(await searchPeople(alice, term), []);
    }
    for (const id of [guest, "missing", "missing-email"]) {
      assert.deepEqual(await searchPeople(id, "West"), []);
    }

    const rows = await searchPeople(alice, "  WeST ");
    assert.equal(rows.length, 1);
    const [{ token }] = rows;
    assert.ok(token);
    assert.deepEqual(rows, [
      { name: "Bob West", image, status: "none", requestId: null, friendId: null, token },
    ]);
    assert.ok(!JSON.stringify(rows).includes(bob));
    assert.equal((await searchPeople(alice, "cam"))[0].image, null);

    assert.equal(await sendFriendRequest(cam, { token }), "invalid");
    assert.equal(await sendFriendRequest(alice, { token: "bad" }), "invalid");
    assert.equal(await sendFriendRequest(alice, { token }), "outgoing");
    assert.equal(await sendFriendRequest(alice, { token }), "outgoing");
    assert.equal(await hasIncomingRequests(alice), false);
    assert.equal(await hasIncomingRequests(bob), true);
    assert.equal(await hasIncomingRequests(cam), false);
    const { incoming } = await getFriendRequests(bob);
    assert.equal(incoming.length, 1);
    const requestId = incoming[0].id;
    assert.deepEqual(incoming, [{ id: requestId, name: "Alice West", image: null }]);
    assert.deepEqual(await getFriendRequests(alice), {
      incoming: [], outgoing: [{ id: requestId, name: "Bob West", image }],
    });
    assert.deepEqual(await getFriendRequests(cam), empty);
    assert.deepEqual(await getRequestState(bob, alice), { status: "incoming", requestId });
    assert.deepEqual(await getRequestState(alice, bob), { status: "outgoing", requestId });
    assert.equal((await searchPeople(bob, "Alice"))[0].status, "incoming");
    assert.equal((await searchPeople(alice, "Bob"))[0].status, "outgoing");
    assert.equal(await areFriends(alice, bob), false);
  });

  await t.test("search limits the number of matches", async () => {
    await db.insert(schema.users).values(Array.from({ length: 18 }, (_, i) => ({
      id: `test-${i}`, name: `Person ${i}`, email: `test-${i}@example.org`,
    })));
    assert.equal((await searchPeople(alice, "Person")).length, 12);
  });

  await t.test("people search links to public rankings only when there is a public list to show", async () => {
    assert.equal((await searchPeople(bob, "Alice"))[0].publicHref, "/u/" + alice);
    await db.insert(schema.rankingVisibility).values({ userId: alice, scope: "all", audience: "private" });
    assert.equal((await searchPeople(bob, "Alice"))[0].publicHref, undefined);
    await db.insert(schema.screenTitles).values({ kind: "books", id: "b", title: "Novel", genres: [] });
    await db.insert(schema.screenRankings).values({ userId: alice, kind: "books", titleId: "b", position: 1 });
    assert.equal((await searchPeople(bob, "Alice"))[0].publicHref, "/u/" + alice);
    await db.insert(schema.rankingVisibility).values({ userId: alice, scope: "profile", audience: "unlisted" });
    assert.equal((await searchPeople(bob, "Alice"))[0].publicHref, undefined);
  });

  await t.test("private profiles disappear from search and reject stale or direct requests", async () => {
    const [{ token }] = await searchPeople(alice, "Bob");
    assert.equal(await sendFriendRequest(cam, { userId: bob }), "outgoing");
    await db.insert(schema.rankingVisibility).values({
      userId: bob, scope: "profile", audience: "private",
    });
    assert.deepEqual(await searchPeople(alice, "Bob"), []);
    assert.equal(await sendFriendRequest(alice, { token }), "invalid");
    assert.equal(await sendFriendRequest(alice, { userId: bob }), "invalid");
    assert.deepEqual(await getFriendRequests(alice), empty);
    const [prior] = (await getFriendRequests(cam)).outgoing;
    assert.equal(prior.image, null);
    assert.equal(await respondToRequest(cam, prior.id, "cancel"), true);
  });

  await t.test("selecting initials hides the Google photo in search and pending requests", async () => {
    await db.insert(schema.userProfiles).values({ userId: bob, avatar: "initials" });
    assert.equal((await searchPeople(alice, "Bob"))[0].image, null);
    await sendFriendRequest(alice, { userId: bob });
    assert.equal((await getFriendRequests(alice)).outgoing[0].image, null);
  });

  await t.test("a shared list can prompt a request only between real, distinct accounts", async () => {
    for (const id of [alice, "missing", guest, "missing-email", ""]) {
      assert.equal(await sendFriendRequest(id, { userId: alice }), "invalid");
      assert.equal(await sendFriendRequest(alice, { userId: id }), "invalid");
    }
    assert.deepEqual(await getFriendRequests(alice), empty);
  });

  await t.test("only the recipient can approve, even after a crossed request", async () => {
    const results = await Promise.all([
      sendFriendRequest(bob, { userId: alice }),
      sendFriendRequest(alice, { userId: bob }),
    ]);
    assert.deepEqual([...results].sort(), ["incoming", "outgoing"]);
    const [sender, recipient] = results[0] === "outgoing" ? [bob, alice] : [alice, bob];
    const { incoming } = await getFriendRequests(recipient);
    assert.equal(incoming.length, 1);
    const { id } = incoming[0];
    assert.equal(await respondToRequest(cam, id, "accept"), false);
    assert.equal(await respondToRequest(sender, id, "accept"), false);
    assert.equal(await respondToRequest(recipient, id, "cancel"), false);
    assert.equal(await areFriends(sender, recipient), false);
    assert.equal(await respondToRequest(recipient, id, "accept"), true);
    assert.equal(await hasIncomingRequests(recipient), false);
    assert.equal(await respondToRequest(recipient, id, "accept"), false);
    assert.equal(await areFriends(sender, recipient), true);
    assert.equal((await getFriends(bob))[0].id, alice);
    assert.deepEqual(await getFriendRequests(alice), empty);
    assert.deepEqual(await getFriendRequests(bob), empty);
    assert.deepEqual(await getRequestState(bob, alice), { status: "friends", requestId: null });
    assert.equal(await sendFriendRequest(bob, { userId: alice }), "friends");
    assert.equal((await searchPeople(bob, "Alice"))[0].friendId, alice);
    await removeFriend(bob, alice);
    assert.equal(await respondToRequest(recipient, id, "accept"), false);
    assert.equal(await areFriends(sender, recipient), false);
  });

  await t.test("decline, cancellation and account deletion invalidate earlier requests", async () => {
    await sendFriendRequest(alice, { userId: bob });
    const [first] = (await getFriendRequests(bob)).incoming;
    assert.equal(await respondToRequest(alice, first.id, "decline"), false);
    assert.equal(await respondToRequest(cam, first.id, "decline"), false);
    assert.equal(await respondToRequest(cam, first.id, "cancel"), false);
    assert.equal(await respondToRequest(bob, first.id, "decline"), true);
    assert.deepEqual(await getFriendRequests(alice), empty);
    await sendFriendRequest(alice, { userId: bob });
    const [second] = (await getFriendRequests(bob)).incoming;
    assert.equal(await respondToRequest(bob, first.id, "accept"), false);
    assert.equal(await respondToRequest(alice, second.id, "cancel"), true);
    assert.equal(await respondToRequest(bob, second.id, "accept"), false);
    assert.equal(await areFriends(alice, bob), false);
    await sendFriendRequest(bob, { userId: alice });
    await db.delete(schema.users).where(eq(schema.users.id, bob));
    assert.deepEqual(await getFriendRequests(alice), empty);
  });

  await t.test("accepting an invite retires only this pair’s pending request", async () => {
    await sendFriendRequest(bob, { userId: alice });
    await sendFriendRequest(bob, { userId: cam });
    const [request] = (await getFriendRequests(alice)).incoming;
    const ticket = await invite();
    assert.equal(await openInvite(ticket, alice, "all", bob), "available");
    assert.equal(await acceptInvite(ticket, alice, "all", cam), "used");
    assert.equal((await getFriendRequests(alice)).incoming.length, 1);
    assert.equal(await acceptInvite(ticket, alice, "all", bob), "friends");
    assert.deepEqual(await getFriendRequests(alice), empty);
    assert.equal((await getFriendRequests(bob)).outgoing.length, 1);
    assert.equal((await getFriendRequests(cam)).incoming.length, 1);
    await removeFriend(alice, bob);
    assert.equal(await respondToRequest(alice, request.id, "accept"), false);
  });

  await t.test("a previously opened invite can't undo removing a friend", async () => {
    const bobTicket = await invite();
    const camTicket = await invite();
    assert.equal(await openInvite(bobTicket, alice, "all", bob), "available");
    assert.equal(await openInvite(camTicket, alice, "all", cam), "available");
    await sendFriendRequest(bob, { userId: alice });
    const [request] = (await getFriendRequests(alice)).incoming;
    assert.equal(await respondToRequest(alice, request.id, "accept"), true);
    assert.equal(await removeFriend(bob, alice), true);
    assert.equal(await acceptInvite(bobTicket, alice, "all", bob), "used");
    assert.equal(await areFriends(alice, bob), false);
    assert.equal(await acceptInvite(camTicket, alice, "all", cam), "friends");
  });
});
