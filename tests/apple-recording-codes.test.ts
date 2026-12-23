import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupRecordingCodes } from "@/lib/apple/recording-codes";

test("malformed and oversized recording requests never query Deezer", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response());
  for (const ids of [null, "7", [], [1, "2"], [0], [-1], [1.5], [NaN], [Number.MAX_SAFE_INTEGER + 1], Array(26).fill(1)]) {
    assert.deepEqual(await lookupRecordingCodes(ids as number[]), {});
  }
  assert.equal(request.mock.callCount(), 0);
});

test("recording lookups deduplicate IDs and return only verified codes despite individual failures", async t => {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(url);
    const id = Number(url.split("/").pop());
    if (id === 2) return Response.json({ id: 1, isrc: "USZ992499999" });
    if (id === 3) return Response.json({ id, isrc: "invalid" });
    if (id === 4) return Response.json({ id, isrc: "USZ992499999" }, { status: 404 });
    if (id === 5) throw new Error("Unavailable");
    if (id === 6) return Response.json({ id, error: { code: 4 }, isrc: "USZ992499999" });
    if (id === 7) return Response.json({ id });
    return Response.json({ id, isrc: `us-z99-24-0000${id}`, title: "Catalog metadata" });
  });
  const ids = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(await lookupRecordingCodes([...ids, 1, 3]), { 1: "USZ992400001", 8: "USZ992400008" });
  assert.deepEqual(requests.sort(), ids.map(id => `https://api.deezer.com/track/${id}`));
});

test("a full batch keeps at most three public track lookups in flight", async t => {
  let active = 0, peak = 0;
  const request = t.mock.method(globalThis, "fetch", async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return Response.json({});
  });
  await lookupRecordingCodes(Array.from({ length: 25 }, (_, i) => i + 1));
  assert.equal(request.mock.callCount(), 25);
  assert.ok(peak <= 3);
});
