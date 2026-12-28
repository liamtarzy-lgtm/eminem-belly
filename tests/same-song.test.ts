import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

const artist = "Dominic Fike";
const album = "HOW TO QUIT SMOKING";
let dir: string;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "same-song-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  // Next's server sets this before loading any of its data cache.
  Object.assign(globalThis, { AsyncLocalStorage });
  const { db, schema } = await import("@/db");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values([{ id: "live" }, { id: "curated" }, { id: "all" }]);
  await db.insert(schema.artists).values([
    { id: 1, deezerArtistId: 13, name: "Eminem" }, { id: 2, deezerArtistId: 42, name: artist },
  ]);
  const row = { primaryArtist: artist, album, eminemRole: "feature" as const };
  await db.insert(schema.songs).values([
    { ...row, id: 1, title: "SMALL TOWN", deezerTrackId: 100 },
    { ...row, id: 2, title: "Small Town", deezerTrackId: 200 },
    { ...row, id: 3, title: "3 Nights", deezerTrackId: 300 },
    { id: 4, title: "Stan", primaryArtist: "Eminem", eminemRole: "primary", catalogArtistId: 1 },
    { id: 5, title: "Stan (feat. Dido)", primaryArtist: "Eminem", eminemRole: "primary", catalogArtistId: 1 },
  ]);
});

after(async () => {
  const { db } = await import("@/db");
  db.$client.close();
  await rm(dir, { recursive: true, force: true });
});

test("one song matches across releases, distinct recordings do not", async () => {
  const { isSameSong } = await import("@/lib/ranking/same-song");
  const same = (a: string, b: string, other = artist) =>
    isSameSong({ title: a, primaryArtist: artist }, { title: b, primaryArtist: other });
  assert.ok(same("SMALL TOWN", "Small Town"));
  assert.ok(same("Don’t Forget", "Don't Forget (feat. Someone)"));
  assert.ok(same("Babydoll", "Babydoll - 2019 Remaster"));
  assert.ok(same("Babydoll", "Babydoll (Album Version)"));
  assert.ok(!same("Small Town", "Small Town (Remix)"));
  assert.ok(!same("Small Town", "Small Town (Live)"));
  assert.ok(!same("Love Story", "Love Story (Taylor's Version)"));
  assert.ok(!same("Part 1", "Part 2"));
  assert.ok(!same("Clean", "Explicit"));
  assert.ok(!same("夜に駆ける", "群青"));
  assert.ok(!same("???", "!!!"));
  assert.ok(!same("Small Town", "Small Town", "Bronski Beat"));
});

test("a ranked song is never suggested again under another id", async (t) => {
  const { db, schema } = await import("@/db");
  const { getListInfo } = await import("@/lib/lists");
  const { nextCandidate } = await import("@/lib/ranking/candidates");
  // Deezer now lists the other release of a song this person ranked as 100.
  const main = { id: 42, name: artist };
  t.mock.method(globalThis, "fetch", async (url: string) => Response.json({
    data: url.includes("/artist/42/top")
      ? [[200, "SMALL TOWN"], [300, "3 Nights"]].map(([id, title]) => ({ id, title, artist: main }))
      : [],
  }));
  // Stand in for Next's data cache, which only exists inside the server.
  Object.assign(globalThis, {
    __incrementalCache: { generateCacheKey: async (key: string) => key, get: async () => null, set: async () => {} },
  });
  t.after(() => Reflect.deleteProperty(globalThis, "__incrementalCache"));
  const place = (userId: string, listKey: string, songId: number) =>
    db.insert(schema.rankings).values({ userId, listKey, songId, position: 1 });

  await place("live", "a:2", 1);
  for (let i = 0; i < 10; i++) {
    assert.equal((await nextCandidate("live", await getListInfo("a:2")))?.id, 3);
  }

  await place("curated", "a:1", 4);
  assert.equal(await nextCandidate("curated", await getListInfo("a:1")), null);

  await place("all", "all", 1);
  await place("all", "a:2", 2);
  assert.equal(await nextCandidate("all", await getListInfo("all")), null);
  await db.insert(schema.rankings).values({ userId: "all", listKey: "a:2", songId: 3, position: 2 });
  assert.equal((await nextCandidate("all", await getListInfo("all")))?.id, 3);
});
