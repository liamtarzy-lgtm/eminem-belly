import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createClient } from "@libsql/client";
import type { PlaylistProgress } from "@/lib/apple/playlist-ranking";
import { ensureApplePlaylists, playlistStore, playlistSummaries } from "@/lib/apple/playlist-store";

const viewer = { userId: "alice", isGuest: false };
const list = "p.My-Playlist";
const empty = { groups: [], draft: null };
const first = { kind: "ok", version: 0, progress: empty };
const saved = { groups: [["123", "library:i.uploaded"], ["456"], ["789"]], draft: null };
const partial: PlaylistProgress = {
  groups: saved.groups,
  draft: { target: "111", opponent: "123", choices: ["target"], opponents: ["456"] },
};

async function devices(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "apple-progress-"));
  const url = "file:" + join(dir, "test.db");
  const phone = createClient({ url });
  const desktop = createClient({ url });
  t.after(async () => {
    phone.close();
    desktop.close();
    await rm(dir, { force: true, recursive: true });
  });
  await phone.batch([
    "CREATE TABLE users (id TEXT PRIMARY KEY NOT NULL)",
    "INSERT INTO users (id) VALUES ('alice'), ('bob'), ('guest')",
  ], "write");
  return { phone, desktop };
}

test("a playlist carries grouped ties, a partial comparison and undo across devices", async t => {
  const { phone, desktop } = await devices(t);
  // The first request can arrive before the migration runs.
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list), first);
  const initial = { kind: "ok", version: 1, progress: saved };
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list, { version: 0, progress: saved }), initial);
  await ensureApplePlaylists(phone);
  await ensureApplePlaylists(desktop);
  assert.deepEqual(await playlistStore(desktop, viewer, "alice", list), initial);

  const pending = { kind: "ok", version: 2, progress: partial };
  assert.deepEqual(await playlistStore(desktop, viewer, "alice", list, { version: 1, progress: partial }), pending);
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list), pending);
  // A failed network response must not double-apply a retry.
  assert.deepEqual(await playlistStore(desktop, viewer, "alice", list, { version: 1, progress: partial }), pending);
  const undo = { kind: "ok", version: 3, progress: empty };
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list, { version: 2, progress: empty }), undo);
  assert.deepEqual(await playlistStore(desktop, viewer, "alice", list), undo);
  // An empty account ranking is still newer than an old browser-only import.
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list, { version: 0, progress: saved }),
    { ...undo, kind: "conflict" });
});

test("concurrent writers cannot clobber the same version or a newer ranking", async t => {
  const { phone, desktop } = await devices(t);
  await ensureApplePlaylists(phone);
  for (const version of [0, 1]) {
    const [left, right] = await Promise.all([
      playlistStore(phone, viewer, "alice", list, { version, progress: saved }),
      playlistStore(desktop, viewer, "alice", list, { version, progress: partial }),
    ]);
    assert.deepEqual([left.kind, right.kind].sort(), ["conflict", "ok"]);
    const latest = await playlistStore(phone, viewer, "alice", list);
    assert.deepEqual(latest, {
      kind: "ok", version: version + 1, progress: left.kind === "ok" ? saved : partial,
    });
    assert.deepEqual({ ...left, kind: "ok" }, latest);
    assert.deepEqual({ ...right, kind: "ok" }, latest);
  }
});

test("playlist snapshots stay scoped to the signed-in owner and playlist", async t => {
  const { phone, desktop } = await devices(t);
  const save = { version: 0, progress: saved };
  assert.equal((await playlistStore(phone, viewer, "alice", list, save)).kind, "ok");
  const bob = { userId: "bob", isGuest: false };
  assert.deepEqual(await playlistStore(desktop, viewer, "alice", "p.Other"), first);
  assert.deepEqual(await playlistStore(desktop, bob, "bob", list), first);
  for (const user of [null, bob, { userId: "alice", isGuest: true }]) {
    assert.deepEqual(await playlistStore(desktop, user, "alice", list), { kind: "account-changed" });
    assert.deepEqual(await playlistStore(desktop, user, "alice", list, save), { kind: "account-changed" });
  }
  const draft = { ...empty, draft: { target: "123", opponent: "456", opponents: [], choices: [] } };
  assert.equal((await playlistStore(desktop, bob, "bob", list, { version: 0, progress: draft })).kind, "ok");
  await phone.execute("DELETE FROM users WHERE id = 'alice'");
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list), first);
  assert.deepEqual(await playlistStore(desktop, bob, "bob", list), { kind: "ok", version: 1, progress: draft });
});

test("invalid identifiers, payloads, metadata or inconsistent comparisons are never saved", async t => {
  const { phone } = await devices(t);
  const invalid = { kind: "invalid" };
  for (const id of ["", "/private", ".", "..", "p.abc?offset=1", "p." + "a".repeat(255)]) {
    assert.deepEqual(await playlistStore(phone, viewer, "alice", id), invalid);
    assert.deepEqual(await playlistStore(phone, viewer, "alice", id, { version: 0, progress: saved }), invalid);
  }
  for (const version of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(await playlistStore(phone, viewer, "alice", list, { version, progress: saved }), invalid);
  }
  for (const progress of [
    null, [], { ...saved, title: "Private" }, { ...saved, credential: "forbidden" },
    { groups: [[]], draft: null }, { groups: [["123"], ["123"]], draft: null },
    { groups: [["library:../bad"]], draft: null }, { groups: [["0"]], draft: null },
    { groups: [["1e10"]], draft: null }, { groups: [[123]], draft: null },
    { groups: [Array.from({ length: 25_001 }, (_, i) => String(i + 1))], draft: null },
    { groups: [Array.from({ length: 2500 }, (_, i) => "library:i." + "x".repeat(230) + i)], draft: null },
    ...[{ opponents: [] }, { opponents: ["123"] }, { target: "123" },
      { opponent: "789" }, { choices: ["tie"] }, { choices: ["skip"] }, { title: "No" }]
      .map(diff => ({ ...partial, draft: { ...partial.draft, ...diff } })),
  ]) {
    assert.deepEqual(await playlistStore(phone, viewer, "alice", list, {
      version: 0, progress: progress as PlaylistProgress,
    }), invalid);
  }
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list), first);
});

test("a malformed saved row or missing columns cannot be treated as a fresh start", async t => {
  const { phone } = await devices(t);
  await ensureApplePlaylists(phone);
  await phone.execute("INSERT INTO apple_playlist_progress VALUES ('alice', 'p.My-Playlist', 1, 'broken')");
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list), { kind: "unavailable" });
  await phone.execute("ALTER TABLE apple_playlist_progress RENAME COLUMN progress TO legacy");
  assert.deepEqual(await playlistStore(phone, viewer, "alice", list), { kind: "unavailable" });
  assert.equal((await phone.execute("SELECT legacy FROM apple_playlist_progress")).rows[0].legacy, "broken");
});

test("playlist summaries count tied tracks and partial picks, scoped to this account", async t => {
  const { phone, desktop } = await devices(t);
  assert.equal(await playlistSummaries(phone, null), null);
  assert.equal(await playlistSummaries(phone, { userId: "alice", isGuest: true }), null);
  assert.deepEqual(await playlistSummaries(phone, viewer), []);
  const draft = { ...empty, draft: { target: "123", opponent: "456", opponents: [], choices: [] } };
  for (const [id, progress] of [["p.A", saved], ["p.B", partial], ["p.C", draft], ["p.D", empty]] as const) {
    assert.equal((await playlistStore(phone, viewer, "alice", id, { version: 0, progress })).kind, "ok");
  }
  const bob = { userId: "bob", isGuest: false };
  assert.equal((await playlistStore(phone, bob, "bob", "p.A", { version: 0, progress: partial })).kind, "ok");
  assert.deepEqual((await playlistSummaries(desktop, viewer))?.sort((a, b) => a.id.localeCompare(b.id)), [
    { id: "p.A", ranked: 4, inProgress: false },
    { id: "p.B", ranked: 4, inProgress: true },
    { id: "p.C", ranked: 0, inProgress: true },
  ]);
  assert.deepEqual(await playlistSummaries(desktop, bob), [{ id: "p.A", ranked: 4, inProgress: true }]);
});

test("wrapped missing-table errors can repair once, while unrelated errors never run DDL", async t => {
  const { phone } = await devices(t);
  const original = phone.execute.bind(phone);
  const execute = t.mock.method(phone, "execute", original);
  const batch = t.mock.method(phone, "batch");
  execute.mock.mockImplementationOnce(async () => {
    throw new Error("transport", { cause: new Error("SQL_INPUT_ERROR: no such table: main.apple_playlist_progress") });
  });
  assert.deepEqual(await playlistSummaries(phone, viewer), []);
  assert.equal(batch.mock.callCount(), 1);
  execute.mock.mockImplementationOnce(async () => { throw new Error("no such table: some_other_table"); });
  assert.equal(await playlistSummaries(phone, viewer), null);
  assert.equal(batch.mock.callCount(), 1);
});
