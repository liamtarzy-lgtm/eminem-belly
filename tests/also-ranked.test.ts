import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("friends with rankings on the active list", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getFriendsWhoRanked } = await import("@/lib/friends/also-ranked");
  const { removeFriend } = await import("@/lib/friends/data");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));

  const image = "https://lh3.googleusercontent.com/avatar=s96-c";
  await db.insert(schema.users).values([
    { id: "me" },
    { id: "liam", name: "Liam", email: "liam@example.org", image },
    { id: "z/1", name: "Ada" },
    { id: "z/2", name: "ada" },
    { id: "hidden", name: "email@example.org", image: "https://example.org/private" },
    { id: "pending" },
    { id: "guest_123" },
  ]);
  await db.insert(schema.friendships).values([
    { userA: "liam", userB: "me", senderId: "liam", listKey: "movies" },
    { userA: "me", userB: "z/1", senderId: "me", listKey: "" },
    { userA: "me", userB: "z/2", senderId: "me", listKey: "a:1" },
    { userA: "hidden", userB: "me", senderId: "me", listKey: "a:1" },
    { userA: "guest_123", userB: "me", senderId: "me", listKey: "a:1" },
  ]);
  await db.insert(schema.friendRequests).values({
    id: "request", userA: "me", userB: "pending", senderId: "me",
  });
  await db.insert(schema.songs).values([
    { id: 1, primaryArtist: "Artist", title: "One", eminemRole: "primary" },
    { id: 2, primaryArtist: "Artist", title: "Two", eminemRole: "primary" },
  ]);
  await db.insert(schema.savedSongs).values({ userId: "hidden", songId: 1 });
  await db.insert(schema.rankings).values([
    ...["me", "liam", "z/1", "z/2", "pending", "guest_123"].map((userId) => ({
      userId, songId: 1, listKey: "a:1", position: 1,
    })),
    { userId: "liam", songId: 2, listKey: "a:1", position: 2 },
    { userId: "z/2", songId: 1, listKey: "a:2", position: 1 },
    { userId: "liam", songId: 1, listKey: "all", position: 1 },
  ]);

  await t.test("one link per accepted, ranked friend, ordered by name then ID", async () => {
    assert.deepEqual(await getFriendsWhoRanked("me", "a:1"), [
      { id: "z/1", name: "Ada", image: null, href: "/share/z%2F1?list=a%3A1" },
      { id: "z/2", name: "ada", image: null, href: "/share/z%2F2?list=a%3A1" },
      { id: "liam", name: "Liam", image, href: "/share/liam?list=a%3A1" },
    ]);
    assert.deepEqual(await getFriendsWhoRanked("me", "a:2"), [
      { id: "z/2", name: "ada", image: null, href: "/share/z%2F2?list=a%3A2" },
    ]);
    assert.deepEqual(await getFriendsWhoRanked("me", "all"), [
      { id: "liam", name: "Liam", image, href: "/share/liam?list=all" },
    ]);
    assert.deepEqual(await getFriendsWhoRanked("me", "a:3"), []);
  });

  await t.test("movies and TV use private friend routes scoped to the category", async () => {
    const titleId = "tt1234567";
    await db.insert(schema.screenTitles).values([
      { kind: "movies", id: titleId, title: "Movie", genres: [] },
      { kind: "shows", id: titleId, title: "TV", genres: [] },
    ]);
    await db.insert(schema.screenRankings).values([
      { userId: "z/2", kind: "movies", titleId, position: 1 },
      { userId: "pending", kind: "movies", titleId, position: 1 },
      { userId: "hidden", kind: "shows", titleId, position: 1 },
    ]);
    assert.deepEqual(await getFriendsWhoRanked("me", "movies"), [
      { id: "z/2", name: "ada", image: null, href: "/friends/z%2F2/movies" },
    ]);
    assert.deepEqual(await getFriendsWhoRanked("me", "shows"), [
      { id: "hidden", name: null, image: null, href: "/friends/hidden/shows" },
    ]);
  });

  await t.test("guests, pending requests and removed friends see no hints", async () => {
    assert.deepEqual(await getFriendsWhoRanked("guest_123", "a:1"), []);
    assert.deepEqual(await getFriendsWhoRanked("pending", "a:1"), []);
    await removeFriend("me", "liam");
    assert.deepEqual(await getFriendsWhoRanked("me", "all"), []);
  });

  await t.test("artist and title links disappear when a list or profile goes private", async () => {
    await db.insert(schema.rankingVisibility).values([
      { userId: "z/1", scope: "profile", audience: "private" },
      { userId: "z/2", scope: "a:1", audience: "private" },
      { userId: "z/2", scope: "movies", audience: "private" },
    ]);
    assert.deepEqual(await getFriendsWhoRanked("me", "a:1"), []);
    assert.deepEqual(await getFriendsWhoRanked("me", "movies"), []);
    assert.deepEqual((await getFriendsWhoRanked("me", "a:2")).map((friend) => friend.id), ["z/2"]);
  });
});
