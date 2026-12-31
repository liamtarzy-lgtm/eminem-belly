import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createClient } from "@libsql/client";
import { compareTrack, reconcile, validDraft } from "@/lib/apple/playlist-ranking";
import { playlistStore } from "@/lib/apple/playlist-store";
import {
  acknowledge, playlistStorageKeys, readPending, stageSave, syncProgress, type Snapshot,
} from "@/lib/apple/playlist-sync";

const account = "listener:1";
const playlist = "p.My-list";
const keys = playlistStorageKeys(account, playlist);
const ids = ["11", "22", "33", "44", "55", "library:i.upload"];
const groups = [["11"], ["22", "library:i.upload"], ["33"]];
const progress = { groups, draft: null };
const snapshot = { version: 0, progress };

function browserStorage() {
  const items = new Map<string, string>();
  return {
    getItem(key: string) { return items.get(key) ?? null; },
    setItem(key: string, value: string) { items.set(key, value); },
    removeItem(key: string) { items.delete(key); },
  };
}

// Use the real conditional writes so a mock cannot mask an overwrite or a
// duplicate commit. The two browsers have no storage in common.
async function server(t: TestContext) {
  const client = createClient({ url: "file::memory:" });
  t.after(() => client.close());
  await client.execute("CREATE TABLE users (id TEXT PRIMARY KEY NOT NULL)");
  await client.execute({ sql: "INSERT INTO users VALUES (?)", args: [account] });
  const viewer = { userId: account, isGuest: false };
  return (save?: Snapshot) => playlistStore(client, viewer, account, playlist, save);
}

test("v1 import keeps valid ties, uses the original account and playlist, and clears only on confirmation", async t => {
  const storage = browserStorage();
  const request = await server(t);
  const oldKey = "songranker.appleMusic.ranking.v1:listener%3A1:p.My-list";
  storage.setItem(oldKey, JSON.stringify([["11", "gone"], ["22", "library:i.upload", "11"], ["33"]]));
  assert.equal(readPending(storage, playlistStorageKeys("listener:2", playlist), ids), null);
  assert.equal(readPending(storage, playlistStorageKeys(account, "p.Other"), ids), null);
  assert.equal(readPending(storage, keys, ["other"]), null);
  const item = readPending(storage, keys, ids);
  assert.ok(item);
  assert.equal(item.key, oldKey);
  assert.deepEqual(item.snapshot, snapshot);
  assert.ok(storage.getItem(oldKey));
  const ready = { kind: "ready", current: { version: 1, progress } };
  assert.deepEqual(await syncProgress(ids, storage, item, request), ready);
  assert.equal(storage.getItem(oldKey), null);
  assert.deepEqual(await syncProgress(ids, browserStorage(), null, request), ready);
});

test("a dropped response and browser restart recover the exact draft without incrementing twice", async t => {
  const request = await server(t);
  const storage = browserStorage();
  const pending = compareTrack(groups, ids, "44", ["target"]);
  const item = stageSave(storage, keys, { version: 0, progress: pending });
  const result = await syncProgress(ids, storage, item, async save => {
    assert.equal((await request(save)).kind, "ok");
    throw new Error("Response interrupted");
  });
  assert.deepEqual(result, { kind: "failed", local: item });
  const restored = readPending(storage, keys, ids);
  assert.deepEqual(restored, item);
  const ready = { kind: "ready", current: { version: 1, progress: pending } };
  assert.deepEqual(await syncProgress(ids, storage, restored, request), ready);
  assert.equal(readPending(storage, keys, ids), null);
  assert.deepEqual(await syncProgress([...ids].reverse(), browserStorage(), null, request), ready);
});

test("a stale browser import cannot revive an account ranking the other device undid", async t => {
  const request = await server(t);
  const storage = browserStorage();
  storage.setItem(keys.legacy, JSON.stringify(groups));
  const item = readPending(storage, keys, ids);
  assert.ok(item);
  const empty = { groups: [], draft: null };
  await request(snapshot);
  await request({ version: 1, progress: empty });
  const result = await syncProgress(ids, storage, item, request);
  assert.deepEqual(result, { kind: "conflict", current: { version: 2, progress: empty }, local: item });
  assert.deepEqual(readPending(storage, keys, ids), item);
  assert.deepEqual(await request(), { kind: "ok", version: 2, progress: empty });
  acknowledge(storage, item);
  assert.equal(readPending(storage, keys, ids), null);
});

test("a late acknowledgement leaves a newer local pick intact until the listener resolves the conflict", async t => {
  const request = await server(t);
  const storage = browserStorage();
  const first = stageSave(storage, keys, snapshot);
  const newer = { groups: [["55"], ["44"]], draft: null };
  const second = stageSave(storage, keys, { version: 0, progress: newer });
  assert.equal((await syncProgress(ids, storage, first, request)).kind, "ready");
  assert.deepEqual(readPending(storage, keys, ids), second);
  const conflict = await syncProgress(ids.filter(id => id !== "11"), storage, second, request);
  assert.ok(conflict.kind === "conflict");
  assert.deepEqual(conflict.current, { version: 1, progress: { groups: groups.slice(1), draft: null } });
  assert.deepEqual(readPending(storage, keys, ids), second);
  const replace = stageSave(storage, keys, { ...second.snapshot, version: conflict.current.version });
  assert.deepEqual(await syncProgress(ids, storage, replace, request), {
    kind: "ready", current: { version: 2, progress: newer },
  });
  assert.equal(readPending(storage, keys, ids), null);
});

test("pending saves take priority and survive sign-out, validation failures and temporary outages", async () => {
  const storage = browserStorage();
  storage.setItem(keys.legacy, JSON.stringify([["44"]]));
  for (const raw of ["{bad", "null", '{"version":-1,"progress":{"groups":[]}}']) {
    storage.setItem(keys.pending, raw);
    assert.equal(readPending(storage, keys, ids)?.key, keys.legacy);
  }
  const item = stageSave(storage, keys, snapshot);
  for (const kind of ["account-changed", "invalid", "unavailable"] as const) {
    assert.deepEqual(await syncProgress(ids, storage, item, async () => ({ kind })), {
      kind: kind === "unavailable" ? "failed" : kind, local: item,
    });
    assert.deepEqual(readPending(storage, keys, ids), item);
  }
  assert.deepEqual(await syncProgress(ids, storage, null, async () => { throw new Error("offline"); }),
    { kind: "failed", local: null });
});

test("disabled local storage and failed cleanup leave account saves usable", async t => {
  const request = await server(t);
  function blocked(): never { throw new Error("Storage blocked"); }
  const disabled = { getItem: blocked, setItem: blocked, removeItem: blocked };
  const noRemove = { ...browserStorage(), removeItem: blocked };
  for (const storage of [null, disabled, noRemove]) {
    assert.equal(readPending(storage, keys, ids), null);
    const item = stageSave(storage, keys, snapshot);
    assert.deepEqual(await syncProgress(ids, storage, item, request), {
      kind: "ready", current: { version: 1, progress },
    });
  }
  const lingering = readPending(noRemove, keys, ids);
  assert.ok(lingering);
  assert.deepEqual(await syncProgress(ids, noRemove, lingering, request), {
    kind: "ready", current: { version: 1, progress },
  });
});

test("reordering an unranked playlist preserves the first pair on the other device", () => {
  const draft = compareTrack([], ids, "44", []);
  assert.equal(draft.draft?.opponent, "11");
  const reordered = [...ids].reverse();
  const resumed = reconcile(draft, reordered);
  assert.deepEqual(resumed, draft);
  assert.ok(resumed.draft);
  assert.deepEqual(compareTrack([], reordered, "44", ["tie"], resumed.draft.opponent),
    { groups: [["11", "44"]], draft: null });
  assert.deepEqual(reconcile(draft, ["44", "22"]), { groups: [], draft: null });
});

test("only replayable choices survive playlist edits, and returning to an earlier pick restores the right opponent", () => {
  const state = compareTrack(groups, ids, "44", ["target"]);
  const { draft } = state;
  assert.ok(draft);
  assert.equal(validDraft(groups, draft), true);
  assert.equal(draft.opponent, "11");
  assert.deepEqual(draft.opponents, ["22"]);
  const reordered = [...ids].reverse();
  assert.deepEqual(reconcile(state, reordered), state);
  assert.equal(compareTrack(groups, reordered, "44", [], draft.opponents[0]).draft?.opponent, "22");
  assert.deepEqual(compareTrack(groups, reordered, "44", [...draft.choices, "opponent"]), {
    groups: [["11"], ["44"], ...groups.slice(1)], draft: null,
  });
  for (const dropped of ["11", "22", "44"]) {
    const result = reconcile(state, ids.filter(id => id !== dropped));
    assert.equal(result.draft, null);
    assert.deepEqual(result.groups.flat(), groups.flat().filter(id => id !== dropped));
  }
  for (const invalid of [
    { ...draft, opponent: "44" }, { ...draft, opponent: "33" },
    { ...draft, opponents: [] }, { ...draft, opponents: ["33"] },
    { ...draft, choices: ["tie" as const] },
  ]) assert.equal(validDraft(groups, invalid), false);
});
