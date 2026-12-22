import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { placement, withScreenRanks } from "@/lib/screen/placement";

test("ranking an item from a shared list uses its catalog metadata and the viewer’s own comparisons", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  t.after(() => db.$client.close());
  const { getSavedScreenTitle, getScreenRanking, placeScreenTitle } = await import("@/lib/screen/data");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));

  const guest = "guest_00000000-0000-4000-8000-000000000000";
  await db.insert(schema.users).values([{ id: "owner" }, { id: "viewer" }, { id: guest }]);
  const show = { id: "tt0903747", title: "Breaking Bad", year: 2008, genres: ["Drama"], poster: null };
  const season = { ...show, id: "tt2802850:s1", title: "Fargo · Season 1", year: 2014 };
  const movie = { ...show, id: "tt1375666", title: "Inception", year: 2010 };
  assert.ok(await placeScreenTitle("owner", "shows", show, 0, []));
  assert.ok(await placeScreenTitle("owner", "shows", season, 1, [show.id], [null], show.id));
  assert.ok(await placeScreenTitle("owner", "movies", movie, 0, []));
  const original = await getScreenRanking("owner", "shows");
  assert.ok(original[1].tieGroup);
  assert.equal(await getSavedScreenTitle("movies", show.id), undefined);
  assert.equal(await getSavedScreenTitle("shows", "tt2802850"), undefined);
  const target = await getSavedScreenTitle("shows", season.id);
  assert.deepEqual(target, season);

  // The viewer prefers the season outright, even though the owner tied it.
  assert.ok(await placeScreenTitle("viewer", "shows", show, 0, []));
  const ranking = await getScreenRanking("viewer", "shows");
  const win = placement(ranking, null, target.id, [true]);
  assert.equal(win.index, 0);
  assert.ok(await placeScreenTitle("viewer", "shows", target, win.index, [show.id], [null], win.tiedWith));
  const mine = withScreenRanks(await getScreenRanking("viewer", "shows"));
  assert.deepEqual(mine.map(({ id, rank }) => [id, rank]), [[season.id, 1], [show.id, 2]]);
  assert.deepEqual(await getScreenRanking("owner", "shows"), original);

  // Re-ranking a shared season excludes itself from the choices. Opening
  // the comparison (or dismissing it) leaves the old order intact.
  const rerank = placement(mine, null, target.id, []);
  assert.equal(rerank.opponent?.id, show.id);
  assert.deepEqual(withScreenRanks(await getScreenRanking("viewer", "shows")), mine);
  const loss = placement(mine, null, target.id, [false]);
  assert.equal(loss.index, 1);
  assert.ok(await placeScreenTitle("viewer", "shows", target, loss.index, mine.map((row) => row.id)));
  const updated = withScreenRanks(await getScreenRanking("viewer", "shows"));
  assert.deepEqual(updated.map(({ id, rank }) => [id, rank]), [[show.id, 1], [season.id, 2]]);
  assert.deepEqual(await getScreenRanking("owner", "shows"), original);

  // A first guest pick needs no comparisons and changes only the guest list.
  const first = await getSavedScreenTitle("movies", movie.id);
  assert.deepEqual(first, movie);
  const solo = placement([], null, first.id, []);
  assert.equal(solo.index, 0);
  assert.ok(await placeScreenTitle(guest, "movies", first, solo.index, []));
  assert.deepEqual(await getScreenRanking(guest, "movies"), [{ ...movie, tieGroup: null }]);
  assert.deepEqual(await getScreenRanking("owner", "movies"), [{ ...movie, tieGroup: null }]);
  assert.deepEqual(await getScreenRanking("viewer", "movies"), []);
});
