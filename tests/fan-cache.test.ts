import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createClient, type Client } from "@libsql/client";
import {
  claimFanCache, ensureFanCache, failFanCache, readFanCache, saveFanCache,
} from "@/lib/ranking/fan-cache";

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "fan-cache-"));
  const url = "file:" + join(dir, "test.db");
  const clients = [createClient({ url }), createClient({ url })];
  t.after(async () => {
    clients.forEach(client => client.close());
    await rm(dir, { force: true, recursive: true });
  });
  await ensureFanCache(clients[0]);
  return clients;
}

async function attempts(client: Client) {
  const { rows } = await client.execute("SELECT COALESCE(SUM(attempts), 0) AS total FROM fan_daily_usage");
  return rows[0].total;
}

const payload = JSON.stringify({ songs: [{ id: 123, traits: ["story songs"] }] });

test("one worker wins a cold artist and a successful version stays cached across migrations", async t => {
  const clients = await setup(t);
  const [a, b] = clients;
  assert.equal(await readFanCache(a, 42, 1), null);
  const claims = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    claimFanCache(clients[i % 2], 42, 1, 5)));
  const winners = claims.filter(token => token !== null);
  assert.equal(winners.length, 1);
  assert.equal(await attempts(a), 1);
  assert.equal(await readFanCache(b, 42, 1), null);
  assert.equal(await saveFanCache(b, 42, 1, winners[0], payload), true);
  await ensureFanCache(b);
  assert.equal(await readFanCache(a, 42, 1), payload);
  assert.equal(await claimFanCache(a, 42, 1, 5), null);
  assert.equal(await readFanCache(a, 42, 2), null);
  assert.ok(await claimFanCache(b, 42, 2, 5));
  assert.equal(await attempts(a), 2);
});

test("the UTC cap covers all artists and versions, including failed attempts", async t => {
  const clients = await setup(t);
  const [a, b] = clients;
  for (const limit of [0, -1, NaN, Infinity, 1.5]) {
    assert.equal(await claimFanCache(a, 42, 1, limit), null);
  }
  const first = await claimFanCache(a, 42, 1, 3);
  assert.ok(first);
  await failFanCache(a, 42, 1, first);
  const claims = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    claimFanCache(clients[i % 2], i + 1, 2, 3)));
  assert.equal(claims.filter(Boolean).length, 2);
  assert.equal(await attempts(b), 3);
  assert.equal(await claimFanCache(b, 43, 1, 3), null);
  const { rows } = await b.execute("SELECT day FROM fan_daily_usage");
  assert.equal(rows[0].day, new Date().toISOString().slice(0, 10));
  await a.execute("UPDATE fan_daily_usage SET day = '2000-01-01'");
  assert.ok(await claimFanCache(b, 43, 1, 3));
  assert.equal(await attempts(a), 4);
});

test("expired leases are reclaimable and stale calls cannot save or cancel a replacement", async t => {
  const [a, b] = await setup(t);
  const first = await claimFanCache(a, 42, 1, 3);
  assert.ok(first);
  const { rows } = await a.execute("SELECT retry_at - unixepoch() AS seconds FROM fan_artist_cache");
  assert.ok(Number(rows[0].seconds) > 115 && Number(rows[0].seconds) <= 120);
  await a.execute("UPDATE fan_artist_cache SET retry_at = unixepoch()");
  assert.equal(await saveFanCache(a, 42, 1, first, payload), false);
  const second = await claimFanCache(b, 42, 1, 3);
  assert.ok(second && second !== first);
  await failFanCache(a, 42, 1, first, true);
  assert.ok(await claimFanCache(b, 43, 1, 3));
  assert.equal(await saveFanCache(a, 42, 1, first, payload), false);
  assert.equal(await saveFanCache(b, 42, 1, second, payload), true);
  assert.equal(await saveFanCache(b, 42, 1, second, "{}"), false);
  assert.equal(await readFanCache(a, 42, 1), payload);
  assert.equal(await attempts(a), 3);
});

test("a failed call enforces a full day of cooldown without charging blocked requests", async t => {
  const [a, b] = await setup(t);
  const token = await claimFanCache(a, 42, 1, 2);
  assert.ok(token);
  await failFanCache(a, 42, 1, token);
  const { rows } = await b.execute("SELECT retry_at - unixepoch() AS seconds FROM fan_artist_cache");
  assert.ok(Number(rows[0].seconds) > 86395 && Number(rows[0].seconds) <= 86400);
  assert.equal(await readFanCache(b, 42, 1), null);
  assert.equal(await saveFanCache(a, 42, 1, token, payload), false);
  assert.equal(await claimFanCache(b, 42, 1, 2), null);
  assert.equal(await attempts(a), 1);
  await a.execute("UPDATE fan_artist_cache SET retry_at = unixepoch() - 1");
  assert.ok(await claimFanCache(b, 42, 1, 2));
  assert.equal(await attempts(a), 2);
});

test("a failed counter write rolls back the lease", async t => {
  const [a, b] = await setup(t);
  await a.execute(`CREATE TRIGGER no_counter BEFORE INSERT ON fan_daily_usage
    BEGIN SELECT RAISE(ABORT, 'counter unavailable'); END`);
  await assert.rejects(claimFanCache(a, 42, 1, 1), /counter unavailable/);
  await b.execute("DROP TRIGGER no_counter");
  assert.ok(await claimFanCache(b, 42, 1, 1));
  assert.equal(await attempts(a), 1);
});
