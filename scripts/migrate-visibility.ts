// Run once before deploying public profiles to a populated SongRanker database.
import { createDbClient } from "../src/db/client";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating.");
  const client = createDbClient().$client;
  try {
    const ready = await client.execute("PRAGMA table_info(ranking_visibility)");
    if (!ready.rows.length) {
      // Snapshot only on initial creation. Reruns must not downgrade new public
      // accounts or overwrite later choices. No part can commit independently.
      await client.batch([
        `CREATE TABLE IF NOT EXISTS user_profiles (
          user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          bio TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT 'google',
          photo TEXT, share_token TEXT UNIQUE
        )`,
        `CREATE TABLE ranking_visibility (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          scope TEXT NOT NULL, audience TEXT NOT NULL,
          PRIMARY KEY (user_id, scope),
          CONSTRAINT valid_audience CHECK (audience IN ('public', 'private', 'unlisted'))
        )`,
        `INSERT INTO ranking_visibility (user_id, scope, audience)
          SELECT id, 'profile', 'unlisted' FROM users WHERE id NOT GLOB 'guest_*'
          UNION SELECT user_id, list_key, 'unlisted' FROM rankings WHERE user_id NOT GLOB 'guest_*'
          UNION SELECT user_id, list_key, 'unlisted' FROM insertion_sessions
            WHERE user_id NOT GLOB 'guest_*' AND status IN ('active', 'queued')
          UNION SELECT user_id, kind, 'unlisted' FROM screen_rankings WHERE user_id NOT GLOB 'guest_*'
          UNION SELECT user_id, kind, 'unlisted' FROM screen_queue WHERE user_id NOT GLOB 'guest_*'`,
      ], "write");
    }
    await client.execute("SELECT user_id, scope, audience FROM ranking_visibility LIMIT 0");
    console.log("Profile and list visibility is ready.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("Visibility migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
