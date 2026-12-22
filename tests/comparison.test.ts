import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("comparing a friend's ranking with the signed-in viewer", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { withScreenRanks } = await import("@/lib/screen/placement");
  const { getViewerRanks, getViewerScreenRanking } = await import("@/lib/friends/comparison");
  const { createInvite, openInvite, acceptInvite, removeFriend } = await import("@/lib/friends/data");
  t.after(() => db.$client.close());
  await db.$client.batch(
    await generateSQLiteMigration(
      await generateSQLiteDrizzleJson({}),
      await generateSQLiteDrizzleJson(schema),
    ),
  );
  const owner = "alice";
  const viewer = { userId: "bob", isGuest: false };
  await db.insert(schema.users).values([{ id: owner }, { id: viewer.userId }]);
  await db.insert(schema.songs).values(
    [1, 2, 3, 4].map((id) => ({
      id,
      primaryArtist: "Eminem",
      title: `Song ${id}`,
      eminemRole: "primary" as const,
    })),
  );
  await db.insert(schema.rankings).values([
    { userId: owner, listKey: "a:1", songId: 3, position: 1 },
    { userId: viewer.userId, listKey: "a:1", songId: 1, position: 1 },
    { userId: viewer.userId, listKey: "a:1", songId: 2, position: 2, tiedWithSongId: 3 },
    { userId: viewer.userId, listKey: "a:1", songId: 3, position: 3, tiedWithSongId: 2 },
    { userId: viewer.userId, listKey: "a:1", songId: 4, position: 4 },
    { userId: viewer.userId, listKey: "all", songId: 3, position: 1 },
  ]);
  const ticket = { token: await createInvite(owner, "a:1"), browserKey: "x".repeat(43) };
  await openInvite(ticket, owner, "a:1", viewer.userId);
  assert.equal((await getViewerRanks(viewer, owner, "a:1"))?.get(3), 2);
  assert.equal(await acceptInvite(ticket, owner, "a:1", viewer.userId), "friends");

  await t.test("visitors can make a first pick, guests see their own numbers and owners have no controls", async () => {
    assert.equal((await getViewerRanks(null, owner, "a:1"))?.size, 0);
    assert.deepEqual(await getViewerScreenRanking(null, owner, "shows"), []);
    const guest = { userId: "guest_00000000-0000-4000-8000-000000000000", isGuest: true };
    await db.insert(schema.users).values({ id: guest.userId });
    await db.insert(schema.rankings).values({ userId: guest.userId, listKey: "a:1", songId: 3, position: 1 });
    assert.equal((await getViewerRanks(guest, owner, "a:1"))?.get(3), 1);
    assert.equal(await getViewerRanks(viewer, viewer.userId, "a:1"), null);
    assert.equal(await getViewerScreenRanking(viewer, viewer.userId, "movies"), null);
  });

  await t.test("keeps artist and all-song ranks separate and counts ties before overlap", async () => {
    const artist = await getViewerRanks(viewer, owner, "a:1");
    assert.equal(artist?.get(3), 2);
    assert.equal(artist?.get(4), 4);
    assert.equal((await getViewerRanks(viewer, owner, "all"))?.get(3), 1);
    assert.equal((await getViewerRanks(viewer, owner, "a:2"))?.size, 0);
  });

  await t.test("TV, movie and season comparisons use the exact item and tie rank", async () => {
    const ids = ["tt0903747", "tt5673782:s1", "tt2802850:s2"];
    for (const [index, id] of ids.entries()) {
      await db.insert(schema.screenTitles).values({ id, kind: "shows", title: id, genres: ["Drama"] });
      await db.insert(schema.screenRankings).values({
        userId: viewer.userId,
        titleId: id,
        kind: "shows",
        position: index + 1,
        tieGroup: index < 2 ? "pair" : null,
      });
    }
    const screenRanks = async (kind: "shows" | "movies") => {
      const items = await getViewerScreenRanking(viewer, owner, kind);
      assert.ok(items);
      return new Map(withScreenRanks(items).map((item) => [item.id, item.rank]));
    };
    const tv = await screenRanks("shows");
    assert.equal(tv?.get("tt5673782:s1"), 1);
    assert.equal(tv?.get("tt5673782:s2"), undefined);
    assert.equal(tv?.get("tt5673782"), undefined);
    assert.equal(tv?.get("tt2802850:s2"), 3);
    const movie = "tt1375666";
    await db
      .insert(schema.screenTitles)
      .values({ id: movie, kind: "movies", title: "Inception", genres: ["Sci-Fi"] });
    await db.insert(schema.screenRankings).values({
      userId: viewer.userId,
      titleId: movie,
      kind: "movies",
      position: 1,
    });
    const movies = await screenRanks("movies");
    assert.equal(movies?.get(movie), 1);
    assert.equal(movies?.get("tt0903747"), undefined);
  });

  await removeFriend(viewer.userId, owner);
  assert.equal((await getViewerRanks(viewer, owner, "a:1"))?.get(3), 2);
  assert.equal((await getViewerScreenRanking(viewer, owner, "shows"))?.length, 3);
});
