import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

let dir: string;
const url = "https://songranker.com/api/mobile/rankings";
const headers: Record<string, string> = { "Content-Type": "application/json" };
const userId = "listener";
const key = "a:77";
const artistId = 13;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "mobile-rankings-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  Object.assign(globalThis, { AsyncLocalStorage });
  const { db, schema } = await import("@/db");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  await db.insert(schema.users).values([
    { id: userId, name: "Listener", email: "user@example.com" }, { id: "other" },
  ]);
  await db.insert(schema.artists).values([
    { id: 77, deezerArtistId: artistId, name: "Eminem" },
    { id: 13, deezerArtistId: 888, name: "Another artist" },
  ]);
  await db.insert(schema.songs).values([1, 2, 3, 4, 5].map(id => ({
    id, title: "Song " + id, primaryArtist: "Eminem", eminemRole: "primary" as const,
    catalogArtistId: 77, artUrl: "https://example.com/cover.jpg", album: "A",
  })));
  await db.insert(schema.rankings).values([
    { userId: "other", listKey: key, songId: 2, position: 1 },
    { userId: "other", listKey: "all", songId: 1, position: 1 },
    { userId, listKey: "a:13", songId: 4, position: 1 },
  ]);
  const { issueMobileCode, redeemMobileCode } = await import("@/lib/mobile/auth");
  const verifier = randomBytes(32).toString("base64url");
  const code = await issueMobileCode(userId, createHash("sha256").update(verifier).digest("base64url"));
  assert.ok(code);
  const token = await redeemMobileCode(code, verifier);
  assert.ok(token);
  headers.Authorization = "Bearer " + token;
});

after(async () => {
  const { db } = await import("@/db");
  db.$client.close();
  await rm(dir, { recursive: true, force: true });
});

async function read(query = "", status = 200) {
  const { GET } = await import("@/app/api/mobile/rankings/route");
  const response = await GET(new Request(url + query, { headers }));
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  return response.json();
}

async function play(body: object, status = 200) {
  const { POST } = await import("@/app/api/mobile/rankings/route");
  const response = await POST(new Request(url, {
    method: "POST", headers, body: JSON.stringify({ artistId, ...body }),
  }));
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  return response.json();
}

type Step = { sessionId: number; target: { id: number }; opponent: { id: number } };
function answer(step: Step, action: string) {
  return { action, sessionId: step.sessionId, targetId: step.target.id, opponentId: step.opponent.id };
}

test("only the signed-in account can read its own artist and All songs lists", async () => {
  const { GET, POST } = await import("@/app/api/mobile/rankings/route");
  for (const route of [GET, POST]) {
    const blocked = await route(new Request(url, { headers: { Cookie: "guest=guest_123; list=all" } }));
    assert.equal(blocked.status, 401);
    assert.match(blocked.headers.get("cache-control")!, /no-store/);
  }
  const account = await read("?userId=other");
  assert.deepEqual(account.user, { id: userId, email: "user@example.com", name: "Listener" });
  assert.deepEqual(account.lists, [
    { artistId: 0, name: "All songs", count: 0 },
    { artistId: 888, name: "Another artist", count: 1 },
  ]);
  assert.deepEqual(await read("?artistId=0"), { items: [] });
  assert.deepEqual(await read("?artistId=13"), { items: [] });
  assert.deepEqual((await read("?artistId=888")).items[0], {
    id: 4, title: "Song 4", album: "A", artURL: "https://example.com/cover.jpg", rank: 1,
  });
  assert.deepEqual(await read("?artistId=999"), { items: [] });
  for (const value of ["", "13.1", "13&artistId=888", "-1", "1e3", "9007199254740992"]) {
    await read("?artistId=" + value, 400);
  }
  await play({ action: "next", userId: "other" }, 400);
  await play({ action: "undo" }, 400);
  await play({ action: "win" }, 400);
});

test("web and phone share placements and unfinished comparisons, including ties and undo", async () => {
  const { getListInfo } = await import("@/lib/lists");
  const { getRanking, getStats, getActiveSession } = await import("@/lib/ranking/queries");
  const { answerIn, getOrStartNextStepIn, undoLastIn } = await import("@/lib/ranking/engine");
  const list = await getListInfo(key);
  const initial = await getOrStartNextStepIn(userId, list);
  assert.ok(initial?.isPair);
  const first = await play({ action: "next" });
  assert.equal(first.count, 0);
  assert.equal(first.canUndo, false);
  assert.equal(first.step.sessionId, initial.sessionId);
  assert.equal(first.step.target.id, initial.target.id);
  assert.equal(first.step.opponent.id, initial.opponent.id);

  // No votes can be copied between lists, accounts, or different opponents.
  const vote = answer(first.step, "tie");
  const other = await getOrStartNextStepIn("other", list);
  assert.ok(other);
  for (const invalid of [
    { ...vote, artistId: 0 }, { ...vote, artistId: 888 }, { ...vote, artistId: 999 },
    { ...vote, targetId: vote.opponentId }, { ...vote, opponentId: vote.targetId }, answer(other, "win"),
  ]) await play(invalid, 409);
  assert.equal((await getStats(userId, key)).comparisons, 0);
  const tied = await play(vote);
  assert.equal(tied.count, 2);
  assert.equal(tied.canUndo, true);
  await play(vote, 409);
  const ranks = await getRanking(userId, key);
  assert.deepEqual(ranks.map(r => r.song.id), [initial.target.id, initial.opponent.id]);
  assert.deepEqual((await read("?artistId=13")).items.map((r: { rank: number }) => r.rank), [1, 1]);
  const reverted = await play({ action: "undo", undoId: tied.undoId });
  assert.deepEqual(reverted, first);
  await play({ action: "undo", undoId: tied.undoId }, 409);

  // After a website vote, the phone resumes the next song. A partial
  // placement on the phone survives a website refresh (and vice versa).
  await answerIn(userId, initial.sessionId, initial.opponent.id, "lose");
  const next = await play({ action: "next" });
  assert.equal((await getRanking(userId, key))[0].song.id, initial.opponent.id);
  const mid = await play(answer(next.step, "win"));
  assert.equal(mid.count, 2);
  assert.equal(mid.step.sessionId, next.step.sessionId);
  assert.notEqual(mid.step.opponent.id, next.step.opponent.id);
  const resumed = await getOrStartNextStepIn(userId, list);
  assert.equal(resumed?.opponent.id, mid.step.opponent.id);
  await play(answer(next.step, "lose"), 409);
  await play({ action: "undo", undoId: next.undoId }, 409);
  assert.deepEqual(await play({ action: "undo", undoId: mid.undoId }), next);
  const repeated = await play(answer(next.step, "win"));
  const placed = await play(answer(repeated.step, "lose"));
  assert.equal(placed.count, 3);
  assert.equal((await getRanking(userId, key))[1].song.id, next.step.target.id);
  await undoLastIn(userId, key);
  assert.deepEqual(await play({ action: "next" }), repeated);
  const again = await play(answer(repeated.step, "tie"));
  assert.equal(again.count, 3);
  assert.deepEqual((await read("?artistId=13")).items.map((r: { rank: number }) => r.rank), [1, 1, 3]);
  // Re-inserting a song beside the same opponent must not resurrect the
  // prior tie after it was undone.
  assert.deepEqual(await play({ action: "undo", undoId: again.undoId }), repeated);
  await play(answer(repeated.step, "lose"));
  assert.deepEqual((await read("?artistId=13")).items.map((r: { rank: number }) => r.rank), [1, 2, 3]);
  assert.equal((await getActiveSession("other", key))?.id, other.sessionId);
  assert.equal((await getStats("other", key)).comparisons, 0);

  const all = await play({ action: "next", artistId: 0 });
  assert.ok(all.step);
  const overall = await play({ ...answer(all.step, "win"), artistId: 0 });
  assert.equal(overall.count, 2);
  assert.equal((await getRanking(userId, "all"))[0].song.id, all.step.target.id);
  assert.equal((await read()).lists.find((l: { artistId: number }) => l.artistId === artistId).count, 3);
});

test("a newly searched artist appears on the website and a completed list can be undone", async t => {
  const { getUserArtists, artistListKey } = await import("@/lib/lists");
  const { getRanking } = await import("@/lib/ranking/queries");
  const artist = { id: 9999, name: "New artist" };
  const tracks = [{ id: 3001, title: "Start Here", artist }, { id: 3002, title: "Another Song", artist }];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/artist/9999")) return Response.json(artist);
    return Response.json({ data: url.includes("/artist/9999/top") ? tracks : [] });
  });
  Object.assign(globalThis, {
    __incrementalCache: { generateCacheKey: async (key: string) => key, get: async () => null, set: async () => {} },
  });
  t.after(() => Reflect.deleteProperty(globalThis, "__incrementalCache"));
  const first = await play({ action: "next", artistId: artist.id });
  const added = (await getUserArtists(userId)).find(row => row.deezerArtistId === artist.id);
  assert.ok(added);
  const vote = { ...answer(first.step, "lose"), artistId: artist.id };
  const done = await play(vote);
  assert.equal(done.step, null);
  assert.equal(done.count, 2);
  assert.ok(done.undoId);
  const web = await getRanking(userId, artistListKey(added.id));
  assert.deepEqual(web.map(row => row.song.id), [first.step.opponent.id, first.step.target.id]);
  await play(vote, 409);
  assert.deepEqual(await play({ artistId: artist.id, action: "undo", undoId: done.undoId }), first);
});
