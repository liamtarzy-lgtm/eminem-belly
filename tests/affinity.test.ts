import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("friend ranks in matchups", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getFriendRanks } = await import("@/lib/friends/affinity");
  const { removeFriend } = await import("@/lib/friends/data");
  t.after(() => db.$client.close());
  await db.$client.batch(
    await generateSQLiteMigration(
      await generateSQLiteDrizzleJson({}),
      await generateSQLiteDrizzleJson(schema),
    ),
  );

  await db.insert(schema.users).values([
    { id: "me", name: "My name" },
    { id: "amy", name: "Amy" },
    { id: "liam", name: "Liam" },
    { id: "zoe", name: "Zoe" },
    { id: "other", name: "Unconnected" },
  ]);
  await db.insert(schema.friendships).values([
    { userA: "amy", userB: "me", senderId: "amy", listKey: "movies" },
    { userA: "liam", userB: "me", senderId: "me", listKey: "a:1" },
    { userA: "me", userB: "zoe", senderId: "zoe", listKey: "shows" },
  ]);
  await db.insert(schema.songs).values(
    [1, 2, 3, 4, 5].map((id) => ({
      id,
      primaryArtist: "Artist",
      title: "Same title",
      eminemRole: "primary" as const,
    })),
  );
  const songs = (userId: string, listKey: string, ids: number[]) =>
    ids.map((songId, i) => ({ userId, listKey, songId, position: i + 1 }));
  await db.insert(schema.rankings).values([
    ...songs("me", "a:1", [1, 2]),
    ...songs("amy", "a:1", [5, 3]),
    ...songs("zoe", "a:1", [3]),
    ...songs("other", "a:1", [1, 2, 3, 4]),
    ...songs("liam", "a:1", [1, 2, 3, 4]).map((row) => ({
      ...row,
      tiedWithSongId: [1, 3].includes(row.songId) ? 2 : null,
    })),
    ...songs("amy", "all", [1, 2, 3]),
    ...songs("me", "all", [1, 2]),
  ]);

  await t.test("shared picks order friends within this list, with stable ties by name", async () => {
    assert.deepEqual(await getFriendRanks("me", "a:1", ["3", "4"]), {
      "3": [
        { name: "Liam", rank: 1 },
        { name: "Amy", rank: 2 },
        { name: "Zoe", rank: 1 },
      ],
      "4": [{ name: "Liam", rank: 4 }],
    });
    assert.deepEqual(await getFriendRanks("me", "all", ["3", "4"]), {
      "3": [{ name: "Amy", rank: 3 }],
    });
    assert.deepEqual(await getFriendRanks("me", "a:2", ["3", "4"]), {});
  });

  const whole = "tt1234567";
  const one = whole + ":s1";
  const two = whole + ":s2";
  const extra = "tt7654321";
  await db.insert(schema.screenTitles).values([
    ...[whole, one, two, extra].map((id) => ({
      kind: "shows" as const,
      id,
      title: id,
      genres: ["Drama"],
    })),
    { kind: "movies", id: whole, title: "Movie", genres: [] },
  ]);
  const shows = (userId: string, ids: string[]) =>
    ids.map((titleId, i) => ({ userId, kind: "shows" as const, titleId, position: i + 1 }));
  await db
    .insert(schema.screenRankings)
    .values([
      ...shows("me", [extra]),
      ...shows("liam", [whole]),
      ...shows("amy", [one]),
      ...shows("zoe", [extra, two, one]).map((row) => ({ ...row, tieGroup: "tie" })),
      ...shows("other", [one]),
      { userId: "zoe", kind: "movies", titleId: whole, position: 1 },
    ]);

  await t.test("ties, separate seasons and overlapping identifiers stay in scope", async () => {
    assert.deepEqual(await getFriendRanks("me", "shows", [whole, one]), {
      [whole]: [{ name: "Liam", rank: 1 }],
      [one]: [
        { name: "Zoe", rank: 1 },
        { name: "Amy", rank: 1 },
      ],
    });
    assert.deepEqual(await getFriendRanks("me", "movies", [whole, whole]), {
      [whole]: [{ name: "Zoe", rank: 1 }],
    });
  });

  await t.test("guests, strangers and disconnected friends see no hints", async () => {
    assert.deepEqual(await getFriendRanks("guest_123", "shows", [one]), {});
    assert.deepEqual(await getFriendRanks("other", "shows", [one]), {});
    assert.deepEqual(await getFriendRanks("me", "shows", [whole, one, two]), {});
    await removeFriend("liam", "me");
    assert.deepEqual(await getFriendRanks("me", "shows", [whole]), {});
    assert.deepEqual(await getFriendRanks("me", "a:1", ["4"]), {});
  });

  await t.test("hidden rankings never appear in song or title hints, including ties", async () => {
    await db.insert(schema.rankingVisibility).values([
      { userId: "amy", scope: "a:1", audience: "private" },
      { userId: "zoe", scope: "profile", audience: "private" },
      { userId: "zoe", scope: "shows", audience: "public" },
    ]);
    assert.deepEqual(await getFriendRanks("me", "a:1", ["3"]), {});
    assert.deepEqual(await getFriendRanks("me", "shows", [one, two]), {
      [one]: [{ name: "Amy", rank: 1 }],
    });
    assert.deepEqual(await getFriendRanks("me", "movies", [whole]), {});
  });
});
