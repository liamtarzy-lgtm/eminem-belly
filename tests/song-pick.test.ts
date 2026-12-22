import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

test("Browse keeps a collaboration in the selected catalog, standalone picks use the recording's artist", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { getListInfo } = await import("@/lib/lists");
  const { resolvePick } = await import("@/lib/ranking/pick");
  t.after(() => db.$client.close());
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem" },
    { id: 2, deezerArtistId: 42, name: "Dominic Fike" },
  ]);
  const main = { id: 71, name: "Omar Apollo" };
  const track = {
    id: 341, title: "Hit Me Up", artist: main,
    contributors: [main, { id: 42, name: "Dominic Fike" }],
  };
  const fetch = t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/track/341")) return Response.json(track);
    if (url.endsWith("/track/342")) return Response.json({
      ...track, id: 342, title: "Together (feat. DOMINIC FIKE)",
      contributors: [main, { id: 86, name: "Another Artist" }],
    });
    if (url.endsWith("/track/343")) return Response.json({
      ...track, id: 343, title: "Joint Single", contributors: [main, { id: 42, name: "DOMINIC FIKE" }],
    });
    if (url.endsWith("/artist/71")) return Response.json(main);
    return new Response(null, { status: 404 });
  });
  const current = await getListInfo("a:2");
  const unrelated = await getListInfo("a:1");
  const browse = {
    accountId: "viewer", songId: null, deezerId: track.id,
    destination: { kind: "browse" as const, listKey: "a:2" },
  };
  assert.equal(await resolvePick(browse, unrelated), null);
  assert.equal(await resolvePick(browse, null), null);
  assert.equal(fetch.mock.callCount(), 0);
  const feature = await resolvePick(browse, current);
  assert.equal(feature?.list.key, current.key);
  assert.ok(feature);
  const stored = { ...browse, songId: feature.song.id };
  assert.equal(await resolvePick({ ...stored, deezerId: 99 }, current), null);
  assert.equal(await resolvePick({
    ...stored, destination: { kind: "browse", listKey: unrelated.key },
  }, unrelated), null);

  const overall = await resolvePick({ ...stored, destination: { kind: "overall" } }, current);
  assert.equal(overall?.list.key, "all");
  const artist = await resolvePick({ ...browse, destination: { kind: "artist" } }, null);
  assert.equal(artist?.list.label, "Omar Apollo");
  const again = await resolvePick({ ...stored, destination: { kind: "artist" } }, unrelated);
  assert.equal(again?.list.key, artist?.list.key);
  assert.equal(again?.song.id, overall?.song.id);
  assert.equal((await db.select().from(schema.songs)).length, 1);
  assert.equal((await db.select().from(schema.artists)).length, 3);
  // Rank it must accept both forms of credit that can put a song in Browse.
  for (const deezerId of [342, 343]) {
    const pick = await resolvePick({ ...browse, deezerId }, current);
    assert.equal(pick?.list.key, "a:2");
    assert.ok(pick);
    const retry = await resolvePick({ ...browse, deezerId, songId: pick.song.id }, current);
    assert.equal(retry?.list.key, "a:2");
  }
  assert.deepEqual(await db.select().from(schema.rankings), []);
});
