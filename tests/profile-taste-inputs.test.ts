import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("the overall taste card draws only from rankings visible on this profile", async t => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getTasteInputs } = await import("@/lib/friends/taste-inputs");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values(["owner", "guest_example", "other", "ties"].map(id => ({ id })));
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem", pictureUrl: "portrait" },
    { id: 2, deezerArtistId: 200, name: "Band" },
  ]);
  await db.insert(schema.songs).values(Array.from({ length: 12 }, (_, i) => ({
    id: i + 1, title: i === 0 ? "Stan" : "Song " + (i + 1), primaryArtist: i < 2 ? "Eminem" : "Band",
    eminemRole: "primary" as const, artUrl: "cover", album: !i ? "The Marshall Mathers LP" : null, deezerTrackId: i + 10,
  })));
  await db.insert(schema.rankings).values([
    { userId: "guest_example", listKey: "all", songId: 1, position: 1 },
    { userId: "other", listKey: "a:1", songId: 1, position: 1 },
    { userId: "owner", listKey: "a:1", songId: 1, position: 1 },
    { userId: "owner", listKey: "a:1", songId: 2, position: 2 },
    { userId: "owner", listKey: "a:2", songId: 3, position: 1 },
    { userId: "owner", listKey: "all", songId: 4, position: 1 },
    { userId: "owner", listKey: "all", songId: 3, position: 2 },
    { userId: "owner", listKey: "a:99", songId: 10, position: 1 },
    ...Array.from({ length: 8 }, (_, i) => ({
      userId: "ties", listKey: "a:2", songId: i + 3, position: (i + 1) * 10,
      tiedWithSongId: i === 4 ? 8 : i === 6 ? 8 : null,
    })),
  ]);
  await db.insert(schema.screenTitles).values([
    { kind: "books", id: "OL123W", title: "Novel", author: "Writer", genres: [] },
    { kind: "shows", id: "tt0903747", title: "Breaking Bad", genres: ["Crime"], year: 2008 },
    ...Array.from({ length: 7 }, (_, i) => ({
      kind: "movies" as const, id: "tt" + (1000000 + i), title: "Movie " + (i + 1), genres: ["Drama"], poster: "poster",
    })),
  ]);
  await db.insert(schema.screenRankings).values([
    { userId: "owner", kind: "books", titleId: "OL123W", position: 1, goodreadsRating: 4 },
    { userId: "owner", kind: "shows", titleId: "tt0903747", position: 1 },
    ...Array.from({ length: 7 }, (_, i) => ({
      userId: "owner", kind: "movies" as const, titleId: "tt" + (1000000 + i), position: (i + 1) * 2,
      tieGroup: i < 2 ? "first" : i === 4 || i === 5 ? "fifth" : null,
    })),
  ]);
  await db.insert(schema.rankingVisibility).values([
    { userId: "owner", scope: "a:1", audience: "private" },
    { userId: "owner", scope: "all", audience: "unlisted" },
    { userId: "owner", scope: "shows", audience: "unlisted" },
  ]);

  await t.test("private and unlisted picks are filtered before deduplication and scoring", async () => {
    const own = await getTasteInputs("owner", true, false);
    const song = own.find(p => p.title === "Stan");
    assert.equal(song?.artistId, 13);
    assert.equal(song?.year, 2000);
    assert.equal(song?.artistImage, "portrait");
    assert.ok(song?.traits?.includes("Personal stories"));
    assert.equal(own.find(p => p.kind === "books")?.credit, "Writer");
    assert.ok(!JSON.stringify(own).toLowerCase().includes("goodreads"));
    assert.ok(!own.some(p => p.title === "Song 10"));
    const shared = await getTasteInputs("owner", false, false);
    assert.ok(!shared.some(p => p.credit === "Eminem"));
    assert.equal(shared.find(p => p.title === "Breaking Bad")?.credit, "2008");
    assert.deepEqual(shared.filter(p => p.title === "Song 3").map(p => p.rank), [2]);
    const visible = await getTasteInputs("owner", false, true);
    assert.deepEqual(await getTasteInputs("owner", true, true), visible);
    assert.deepEqual(visible.filter(p => p.kind === "songs").map(p => [p.title, p.rank]), [["Song 3", 1]]);
    assert.ok(!visible.some(p => p.kind === "shows"));
    assert.deepEqual(await getTasteInputs("guest_example", true, false), []);
    assert.deepEqual(await getTasteInputs("unknown", false, true), []);
  });

  await t.test("ties share points across the cutoff and gaps in storage positions", async () => {
    const films = (await getTasteInputs("owner", true, false)).filter(p => p.kind === "movies");
    assert.deepEqual(films.map(p => [p.rank, p.weight]), [[1, 4.5], [1, 4.5], [3, 3], [4, 2], [5, 0.5], [5, 0.5]]);
    const songs = await getTasteInputs("ties", true, false);
    assert.deepEqual(songs.map(p => p.rank), [1, 2, 3, 4, 5, 5, 5]);
    assert.ok(songs.slice(4).every(p => Math.abs(p.weight - 1 / 3) < 1e-8));
  });

  await t.test("the actual profile route passes list keys and rechecks stale visibility", async () => {
    const { getRankingProfile } = await import("@/lib/friends/profile");
    const { throughline } = await import("@/lib/friends/throughline");
    const profile = await getRankingProfile("owner", "owner");
    assert.ok(profile);
    const keys = [...profile.general, ...profile.artists.slice(0, 5)].map(l => l.key);
    const inputs = await getTasteInputs("owner", true, false, keys);
    assert.ok(throughline(inputs));
    assert.equal(new Set(inputs.map(p => p.kind)).size, 4);
    const publicPicks = await getTasteInputs("owner", true, true, keys);
    assert.ok(publicPicks.every(p => p.kind !== "shows" && p.credit !== "Eminem"));
  });

  await t.test("only a visible All songs placement can overrule an artist favorite", async () => {
    await db.insert(schema.rankings).values([3, 4, 5, 6, 7, 1].map((songId, i) =>
      ({ userId: "other", listKey: "all", songId, position: i + 1 })));
    assert.ok(!(await getTasteInputs("other", false, true)).some(r => r.title === "Stan"));
    await db.insert(schema.rankingVisibility).values({ userId: "other", scope: "all", audience: "private" });
    assert.deepEqual((await getTasteInputs("other", false, true)).map(r => r.title), ["Stan"]);
  });

  await t.test("uses only validated tags and tolerates unprovisioned caches", async () => {
    const baseline = await getTasteInputs("owner", false, true);
    await db.insert(schema.screenTasteCache).values([
      { kind: "movies", itemId: "tt1000000", version: 1, payload: '["wit","drama"]' },
      { kind: "movies", itemId: "tt1000001", version: 1, payload: '["invented"]' },
      { kind: "books", itemId: "OL123W", version: 1, payload: 'invalid' },
    ]);
    await db.insert(schema.fanArtistCache).values({ artistId: 200, version: 1, payload: JSON.stringify({
      model: "example", tracks: [12, 13, 14, 15].map(id => ({ id, title: "Record " + id, credit: "Band" })),
      groups: [{ type: "Story fan", trait: "narrative songs", detail: "These songs tell stories.", songs: [1, 2] }],
    }) });
    const picks = await getTasteInputs("owner", false, true);
    assert.deepEqual(picks.find(r => r.kind === "songs")?.traits, ["narrative songs"]);
    assert.deepEqual(picks.find(r => r.title === "Movie 1")?.traits, ["wit", "drama"]);
    assert.equal(picks.filter(r => r.assisted).length, 2);
    assert.equal((await db.$client.execute("SELECT count(*) AS total FROM fan_daily_usage")).rows[0].total, 0);
    await db.$client.batch(["DROP TABLE fan_artist_cache", "DROP TABLE screen_taste_cache"]);
    assert.deepEqual(await getTasteInputs("owner", false, true), baseline);
  });

  await t.test("an All songs credit gets an artist identity only with a unique catalog match", async () => {
    const getBand = async () => (await getTasteInputs("owner", true, false)).find(p => p.title === "Song 3");
    assert.equal((await getBand())?.artistId, 200);
    await db.insert(schema.artists).values({ id: 3, name: "BAND", deezerArtistId: 201 });
    const ambiguous = await getBand();
    assert.equal(ambiguous?.credit, "Band");
    assert.equal(ambiguous?.artistId, undefined);
    assert.equal(ambiguous?.traits, undefined);
  });

  await t.test("a private profile hides every pick outside its own view", async () => {
    await db.insert(schema.rankingVisibility).values({ userId: "owner", scope: "profile", audience: "private" });
    assert.deepEqual(await getTasteInputs("owner", false, false), []);
    assert.deepEqual(await getTasteInputs("owner", false, true), []);
    assert.ok((await getTasteInputs("owner", true, false)).length > 0);
  });
});
