import { cleanGroups, reconcile, type PlaylistProgress } from "./playlist-ranking";
import type { PlaylistProgressResult } from "./playlist-store";

export type Snapshot = { version: number; progress: PlaylistProgress };
type Outbox = { key: string; raw: string; snapshot: Snapshot };

// v1 was the only copy before account sync. A v2 entry exists only until a
// write is confirmed. Never replace account data just because a device has
// an older ranking, even after the account's last pick has been undone.
export function playlistStorageKeys(account: string, playlist: string) {
  const suffix = `:${encodeURIComponent(account)}:${playlist}`;
  return {
    legacy: "songranker.appleMusic.ranking.v1" + suffix,
    pending: "songranker.appleMusic.pending.v2" + suffix,
  };
}

type Keys = ReturnType<typeof playlistStorageKeys>;
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function readPending(storage: Storage | null, keys: Keys, ids: string[]): Outbox | null {
  for (const key of [keys.pending, keys.legacy]) {
    try {
      const raw = storage?.getItem(key);
      if (!raw) continue;
      const value = JSON.parse(raw);
      if (key === keys.legacy) {
        const groups = cleanGroups(value, ids);
        if (groups.length) return { key, raw, snapshot: { version: 0, progress: { groups, draft: null } } };
      } else if (Number.isSafeInteger(value?.version) && value.version >= 0 && Array.isArray(value.progress?.groups)) {
        // The server revalidates every field, including the comparison path.
        return { key, raw, snapshot: value };
      }
    } catch { /* Ignore corrupt or disabled storage. */ }
  }
  return null;
}

export function stageSave(storage: Storage | null, keys: Keys, snapshot: Snapshot): Outbox {
  const raw = JSON.stringify(snapshot);
  try { storage?.setItem(keys.pending, raw); } catch { /* The account can still save. */ }
  return { key: keys.pending, raw, snapshot };
}

export function acknowledge(storage: Storage | null, item: Outbox) {
  try {
    // Another tab may have made a newer choice while this request was in flight.
    if (storage?.getItem(item.key) === item.raw) storage.removeItem(item.key);
  } catch { /* Replaying an acknowledged save is idempotent. */ }
}

export type SyncResult =
  | { kind: "ready"; current: Snapshot }
  | { kind: "conflict"; current: Snapshot; local: Outbox }
  | { kind: "failed" | "invalid" | "account-changed"; local: Outbox | null };

export async function syncProgress(
  ids: string[], storage: Storage | null, local: Outbox | null,
  request: (save?: Snapshot) => Promise<PlaylistProgressResult>,
): Promise<SyncResult> {
  let response: PlaylistProgressResult;
  try { response = await request(local?.snapshot); }
  catch { return { kind: "failed", local }; }
  if (response.kind === "account-changed" || response.kind === "invalid") return { kind: response.kind, local };
  if (!("progress" in response)) return { kind: "failed", local };
  const current = { version: response.version, progress: reconcile(response.progress, ids) };
  if (local && response.kind === "conflict") return { kind: "conflict", current, local };
  if (local) acknowledge(storage, local);
  return { kind: "ready", current };
}
