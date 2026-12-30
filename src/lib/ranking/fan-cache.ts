import type { Client } from "@libsql/client";
import { randomUUID } from "node:crypto";

// Shared by every listener. The key uses Deezer's artist ID and the analysis
// format version. A completed analysis has no time-based expiry.
export async function ensureFanCache(client: Client): Promise<void> {
  await client.batch([
    `CREATE TABLE IF NOT EXISTS fan_artist_cache (
      artist_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      payload TEXT,
      lease_token TEXT,
      retry_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (artist_id, version)
    )`,
    `CREATE TABLE IF NOT EXISTS fan_daily_usage (
      day TEXT PRIMARY KEY NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0
    )`,
    "SELECT artist_id, version, payload, lease_token, retry_at FROM fan_artist_cache LIMIT 0",
    "SELECT day, attempts FROM fan_daily_usage LIMIT 0",
  ], "write");
}

export async function readFanCache(client: Client, artistId: number, version: number, compatible = version): Promise<string | null> {
  const { rows } = await client.execute({
    sql: `SELECT payload FROM fan_artist_cache WHERE artist_id = ? AND version IN (?, ?)
          AND payload IS NOT NULL ORDER BY version DESC LIMIT 1`,
    args: [artistId, version, compatible],
  });
  const payload = rows[0]?.payload;
  return typeof payload === "string" ? payload : null;
}

// Commit the lease and budget together, before calling the provider. The
// write transaction serializes competing starts across server instances.
// A crash costs one attempt and releases the lease after two minutes.
export async function claimFanCache(
  client: Client, artistId: number, version: number, dailyLimit: number,
): Promise<string | null> {
  if (!Number.isSafeInteger(dailyLimit) || dailyLimit <= 0) return null;
  const token = randomUUID();
  // Pin both statements to the same UTC day, even across midnight.
  const day = new Date().toISOString().slice(0, 10);
  const [lease, usage] = await client.batch([
    {
      sql: `INSERT INTO fan_artist_cache (artist_id, version, lease_token, retry_at)
            SELECT ?, ?, ?, unixepoch() + 120
            WHERE COALESCE((SELECT attempts FROM fan_daily_usage WHERE day = ?), 0) < ?
            ON CONFLICT (artist_id, version) DO UPDATE
            SET lease_token = excluded.lease_token, retry_at = excluded.retry_at
            WHERE payload IS NULL AND retry_at <= unixepoch()`,
      args: [artistId, version, token, day, dailyLimit],
    },
    {
      sql: `INSERT INTO fan_daily_usage (day, attempts)
            SELECT ?, 1 FROM fan_artist_cache
            WHERE artist_id = ? AND version = ? AND lease_token = ?
            ON CONFLICT (day) DO UPDATE SET attempts = attempts + 1`,
      args: [day, artistId, version, token],
    },
  ], "write");
  return lease.rowsAffected === 1 && usage.rowsAffected === 1 ? token : null;
}

export async function saveFanCache(
  client: Client, artistId: number, version: number, token: string, payload: string,
): Promise<boolean> {
  const result = await client.execute({
    sql: `UPDATE fan_artist_cache SET payload = ?, lease_token = NULL, retry_at = 0
          WHERE artist_id = ? AND version = ? AND lease_token = ? AND retry_at > unixepoch()`,
    args: [payload, artistId, version, token],
  });
  return result.rowsAffected === 1;
}

export async function failFanCache(
  client: Client, artistId: number, version: number, token: string,
): Promise<void> {
  await client.execute({
    sql: `UPDATE fan_artist_cache SET lease_token = NULL, retry_at = unixepoch() + 86400
          WHERE artist_id = ? AND version = ? AND lease_token = ? AND retry_at > unixepoch()`,
    args: [artistId, version, token],
  });
}
