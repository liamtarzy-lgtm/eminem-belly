import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { and, asc, eq } from "drizzle-orm";
import type { ScreenKind, ScreenTitle } from "@/lib/screen/types";
import { withScreenRanks } from "@/lib/screen/placement";

const guest = "guest_00000000-0000-4000-8000-000000000000";

function title(id: string): ScreenTitle {
  return {
    id,
    title: `Title ${id}`,
    year: 2021,
    poster: null,
    genres: ["Comedy", "Drama"],
    tieGroup: null,
  };
}

test("TV and movie rankings", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { users, screenTitles, screenRankings } = schema;
  const { getScreenRanking, placeScreenTitle, removeScreenTitle } = await import("@/lib/screen/data");
  const { claimGuest } = await import("@/lib/guest");
  t.after(() => db.$client.close());
  const ddl = await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  );
  await db.$client.batch(ddl);
  t.beforeEach(async () => {
    await db.delete(users);
    await db.delete(screenTitles);
    await db.insert(users).values([{ id: "a" }, { id: "b" }, { id: guest }]);
  });

  async function order(userId: string, kind: ScreenKind, ids: string[]) {
    const list = await getScreenRanking(userId, kind);
    assert.deepEqual(
      list.map((item) => item.id),
      ids,
    );
    const positions = await db
      .select({ position: screenRankings.position })
      .from(screenRankings)
      .where(and(eq(screenRankings.userId, userId), eq(screenRankings.kind, kind)))
      .orderBy(asc(screenRankings.position));
    assert.deepEqual(
      positions.map(({ position }) => position),
      ids.map((_, i) => i + 1),
    );
  }

  async function put(userId: string, kind: ScreenKind, id: string, index: number, peer?: string) {
    const list = await getScreenRanking(userId, kind);
    return placeScreenTitle(
      userId,
      kind,
      title(id),
      index,
      list.map((item) => item.id),
      list.map((item) => item.tieGroup ?? null),
      peer,
    );
  }

  async function display(userId: string, kind: ScreenKind) {
    return withScreenRanks(await getScreenRanking(userId, kind)).map((item) => item.rank);
  }

  await t.test("reads and invalid or stale placements cannot populate the catalog", async () => {
    assert.deepEqual(await getScreenRanking("a", "movies"), []);
    assert.equal(await placeScreenTitle("a", "movies", title("1"), 1, []), false);
    assert.equal(await placeScreenTitle("a", "movies", title("1"), -1, []), false);
    assert.equal(await placeScreenTitle("a", "movies", title("1"), 0, ["missing"]), false);
    assert.equal(await placeScreenTitle("missing", "movies", title("1"), 0, []), false);
    assert.deepEqual(await db.select().from(screenTitles), []);
    assert.deepEqual(await db.select().from(screenRankings), []);
  });

  await t.test("placing, reranking and removing maintain one contiguous order", async () => {
    let ids: string[] = [];
    for (const [id, index] of [
      ["1", 0],
      ["2", 1],
      ["3", 1],
      ["4", 0],
      ["1", 3],
      ["2", 0],
      ["3", 2],
    ] as const) {
      assert.equal(await placeScreenTitle("a", "shows", title(id), index, ids), true);
      ids = ids.filter((x) => x !== id);
      ids.splice(index, 0, id);
      await order("a", "shows", ids);
    }
    assert.equal(await placeScreenTitle("a", "shows", title("1"), ids.length, ids), false);
    await removeScreenTitle("a", "shows", "4");
    await removeScreenTitle("a", "shows", "4");
    await order("a", "shows", ["2", "3", "1"]);
    assert.deepEqual(await getScreenRanking("a", "shows"), ["2", "3", "1"].map(title));
  });

  await t.test("only one concurrent placement can use an old list", async () => {
    const placed = await Promise.all(
      ["1", "2"].map((id) => placeScreenTitle("a", "movies", title(id), 0, [])),
    );
    assert.equal(placed.filter(Boolean).length, 1);
    const id = placed[0] ? "1" : "2";
    const other = placed[0] ? "2" : "1";
    assert.equal((await db.select().from(screenTitles)).length, 1);
    assert.equal(await placeScreenTitle("a", "movies", title(other), 1, [id]), true);
    assert.equal(await placeScreenTitle("a", "movies", title("3"), 0, [other, id]), false);
    await order("a", "movies", [id, other]);
    assert.equal((await db.select().from(screenTitles)).length, 2);
  });

  await t.test(
    "ties survive reads, grow, and keep the remaining partners together on re-rank and removal",
    async () => {
      assert(await put("a", "shows", "1", 0));
      assert(await put("a", "shows", "2", 1, "1"));
      assert(await put("a", "shows", "3", 2, "1"));
      assert(await put("a", "shows", "4", 3));
      assert.deepEqual(await display("a", "shows"), [1, 1, 1, 4]);
      assert.equal(await put("a", "shows", "5", 1), false);
      assert.equal(await put("a", "shows", "5", 0, "4"), false);
      assert.equal(await put("a", "shows", "5", 4, "missing"), false);
      assert(await put("a", "shows", "2", 2));
      await order("a", "shows", ["1", "3", "2", "4"]);
      assert.deepEqual(await display("a", "shows"), [1, 1, 3, 4]);
      await removeScreenTitle("a", "shows", "1");
      await order("a", "shows", ["3", "2", "4"]);
      assert.deepEqual(await display("a", "shows"), [1, 2, 3]);
      assert((await getScreenRanking("a", "shows")).every((item) => item.tieGroup === null));
    },
  );

  await t.test("a stale decision cannot overwrite a tie even if the IDs stayed in order", async () => {
    assert(await put("a", "movies", "1", 0));
    assert(await put("a", "movies", "2", 1));
    assert(await put("a", "movies", "2", 1, "1"));
    const stale = ["1", "2"];
    assert.equal(await placeScreenTitle("a", "movies", title("3"), 2, stale, [null, null], "2"), false);
    await order("a", "movies", stale);
    assert.deepEqual(await display("a", "movies"), [1, 1]);
    assert.equal((await db.select().from(screenTitles)).length, 2);
    assert(await put("a", "movies", "2", 1));
    assert.deepEqual(await display("a", "movies"), [1, 2]);
    assert((await getScreenRanking("a", "movies")).every((item) => item.tieGroup === null));
  });

  await t.test(
    "guest ties merge independently of existing rankings and discarded duplicates",
    async () => {
      assert(await put("a", "movies", "1", 0));
      assert(await put("a", "movies", "2", 1, "1"));
      assert(await put(guest, "movies", "1", 0));
      assert(await put(guest, "movies", "3", 1, "1"));
      assert(await put(guest, "movies", "4", 2));
      assert(await put(guest, "movies", "5", 3, "4"));
      assert(await put(guest, "shows", "1", 0));
      assert(await put(guest, "shows", "2", 1, "1"));
      await claimGuest(guest, "a");
      await order("a", "movies", ["1", "2", "3", "4", "5"]);
      assert.deepEqual(await display("a", "movies"), [1, 1, 3, 4, 4]);
      assert.equal((await getScreenRanking("a", "movies"))[2].tieGroup, null);
      assert.deepEqual(await display("a", "shows"), [1, 1]);
    },
  );

  await t.test("users share metadata only within a kind and prune the last reference", async () => {
    const movie = { ...title("1"), title: "A movie", year: null, genres: ["Animation"] };
    await placeScreenTitle("a", "movies", movie, 0, []);
    await placeScreenTitle("b", "movies", movie, 0, []);
    await placeScreenTitle("a", "shows", title("1"), 0, []);
    assert.equal((await db.select().from(screenTitles)).length, 2);
    await removeScreenTitle("a", "movies", "1");
    assert.deepEqual(await getScreenRanking("a", "movies"), []);
    assert.deepEqual(await getScreenRanking("b", "movies"), [movie]);
    assert.deepEqual(await getScreenRanking("a", "shows"), [title("1")]);
    await removeScreenTitle("b", "movies", "1");
    assert.equal((await db.select().from(screenTitles)).length, 1);
    await removeScreenTitle("a", "shows", "1");
    assert.deepEqual(await db.select().from(screenTitles), []);
  });

  await t.test(
    "signing in merges new titles in guest order without replacing account or music ranks",
    async () => {
      await db
        .insert(schema.songs)
        .values({ id: 1, title: "One", primaryArtist: "A", eminemRole: "primary" });
      await db.insert(schema.rankings).values({ userId: "a", songId: 1, listKey: "all", position: 1 });
      await placeScreenTitle("a", "shows", title("1"), 0, []);
      await placeScreenTitle("a", "shows", title("2"), 1, ["1"]);
      await placeScreenTitle(guest, "shows", title("3"), 0, []);
      await placeScreenTitle(guest, "shows", title("1"), 1, ["3"]);
      await placeScreenTitle(guest, "shows", title("4"), 2, ["3", "1"]);
      await placeScreenTitle(guest, "movies", title("1"), 0, []);
      await placeScreenTitle(guest, "movies", title("4"), 0, ["1"]);
      assert.equal(await claimGuest(guest, "a"), 0);
      await order("a", "shows", ["1", "2", "3", "4"]);
      await order("a", "movies", ["4", "1"]);
      await order(guest, "shows", []);
      await order(guest, "movies", []);
      const [song] = await db.select().from(schema.rankings);
      assert.equal(song.userId, "a");
      assert.equal(song.songId, 1);
    },
  );
});
