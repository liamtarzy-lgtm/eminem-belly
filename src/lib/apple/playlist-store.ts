import type { Client } from "@libsql/client";
import { z } from "zod";
import type { Viewer } from "@/lib/session";
import { validDraft, type PlaylistProgress } from "./playlist-ranking";

export type PlaylistProgressResult =
  | { kind: "ok" | "conflict"; version: number; progress: PlaylistProgress }
  | { kind: "account-changed" | "invalid" | "unavailable" };

type Save = { version: number; progress: PlaylistProgress };
type Summary = { id: string; ranked: number; inProgress: boolean };

export async function ensureApplePlaylists(client: Client) {
  await client.batch([
    "SELECT id FROM users LIMIT 0",
    `CREATE TABLE IF NOT EXISTS apple_playlist_progress (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      playlist_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      progress TEXT NOT NULL,
      PRIMARY KEY (user_id, playlist_id)
    )`,
    "SELECT user_id, playlist_id, version, progress FROM apple_playlist_progress LIMIT 0",
  ], "write");
}

// Direct libSQL errors include the SQLite message. A transport may attach
// it as the cause instead. Never run DDL for any other kind of failure.
async function withTable<T>(client: Client, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    for (let cause = error, depth = 0; cause instanceof Error && depth < 4; cause = cause.cause, depth++) {
      if (/no such table: (?:main\.)?apple_playlist_progress\b/i.test(cause.message)) {
        await ensureApplePlaylists(client);
        return operation();
      }
    }
    throw error;
  }
}

// Only the selected playlist needs its song IDs and comparison history.
export async function playlistSummaries(client: Client, viewer: Viewer | null): Promise<Summary[] | null> {
  if (!viewer || viewer.isGuest || !viewer.userId) return null;
  try {
    const { rows } = await withTable(client, () => client.execute({
      sql: `SELECT playlist_id,
              (SELECT COALESCE(SUM(json_array_length(g.value)), 0)
               FROM json_each(progress, '$.groups') AS g) AS ranked,
              json_type(progress, '$.draft') = 'object' AS in_progress
            FROM apple_playlist_progress
            WHERE user_id = ?
              AND (json_array_length(progress, '$.groups') > 0 OR json_type(progress, '$.draft') = 'object')`,
      args: [viewer.userId],
    }));
    return rows.map(row => ({
      id: String(row.playlist_id), ranked: Number(row.ranked), inProgress: row.in_progress === 1,
    }));
  } catch {
    return null;
  }
}

// Keep snapshots below the Server Action body limit. Only Apple identifiers,
// ordered ties and the active comparison are allowed through either boundary.
const maxTracks = 25_000;
const maxBytes = 512 * 1024;
const playlistIdSchema = z.string().regex(/^[a-zA-Z0-9][\w.-]{0,255}$/);
const track = z.string().regex(/^(?:[1-9]\d{0,14}|library:[a-zA-Z0-9][\w.-]{0,255})$/);
const progressSchema = z.strictObject({
  groups: z.array(z.array(track).min(1).max(maxTracks)).max(maxTracks),
  draft: z.strictObject({
    target: track,
    opponent: track,
    choices: z.array(z.enum(["target", "opponent"])).max(16),
    opponents: z.array(track).max(16),
  }).nullable(),
});

function parseProgress(value: unknown): PlaylistProgress | null {
  // Bound the total before traversing nested arrays, including repeated
  // references to the same group in a serialized Server Action request.
  if (!value || typeof value !== "object" || !("groups" in value) || !Array.isArray(value.groups)) return null;
  let count = 0;
  for (const group of value.groups) {
    if (!Array.isArray(group) || !group.length) return null;
    count += group.length;
    if (count > maxTracks) return null;
  }
  const parsed = progressSchema.safeParse(value);
  if (!parsed.success) return null;
  const { groups, draft } = parsed.data;
  const ids = groups.flat();
  if (new Set(ids).size !== ids.length) return null;
  if (draft && (draft.choices.length !== draft.opponents.length || !validDraft(groups, draft))) return null;
  // The validation above allows only ASCII strings.
  if (JSON.stringify(parsed.data).length > maxBytes) return null;
  return parsed.data;
}

// The expected account comes from the open tab. Scope all SQL to the
// authenticated session even when another account has the same playlist ID.
export async function playlistStore(
  client: Client, viewer: Viewer | null, accountId: string, playlistId: string, save?: Save,
): Promise<PlaylistProgressResult> {
  if (!viewer || viewer.isGuest || !viewer.userId || viewer.userId !== accountId) {
    return { kind: "account-changed" };
  }
  if (!playlistIdSchema.safeParse(playlistId).success) return { kind: "invalid" };
  const key = [viewer.userId, playlistId];

  async function run(): Promise<PlaylistProgressResult> {
    let payload: string | undefined;
    if (save) {
      const version = save.version;
      if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER) {
        return { kind: "invalid" };
      }
      const progress = parseProgress(save.progress);
      if (!progress) return { kind: "invalid" };
      payload = JSON.stringify(progress);

      // Version zero means no row exists. A delayed first save (including a
      // browser-only import) can never overwrite an existing account ranking.
      const result = version === 0
        ? await client.execute({
            sql: `INSERT INTO apple_playlist_progress (user_id, playlist_id, version, progress)
                  VALUES (?, ?, 1, ?) ON CONFLICT (user_id, playlist_id) DO NOTHING`,
            args: [...key, payload],
          })
        : await client.execute({
            sql: `UPDATE apple_playlist_progress SET version = version + 1, progress = ?
                  WHERE user_id = ? AND playlist_id = ? AND version = ?`,
            args: [payload, ...key, version],
          });
      if (result.rowsAffected === 1) return { kind: "ok", version: version + 1, progress };
    }

    const { rows: [row] } = await client.execute({
      sql: "SELECT version, progress FROM apple_playlist_progress WHERE user_id = ? AND playlist_id = ?",
      args: key,
    });
    if (!row) {
      return { kind: save ? "conflict" : "ok", version: 0, progress: { groups: [], draft: null } };
    }
    const version = Number(row.version);
    const progress = typeof row.progress === "string" && parseProgress(JSON.parse(row.progress));
    if (!progress || !Number.isSafeInteger(version) || version < 1) return { kind: "unavailable" };
    // A lost response can cause a retry of a save that already committed.
    const identical = payload === JSON.stringify(progress);
    return { kind: !save || identical ? "ok" : "conflict", version, progress };
  }

  try {
    return await withTable(client, run);
  } catch {
    return { kind: "unavailable" };
  }
}
