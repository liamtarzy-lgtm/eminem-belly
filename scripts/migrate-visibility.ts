// Run once before deploying public profiles to a populated SongRanker database.
import { createDbClient } from "../src/db/client";

async function main() {
  const release = process.argv.includes("--production-release");
  if (release) {
    if (process.env.VERCEL_ENV === "preview") return;
    if (
      process.env.VERCEL_ENV !== "production" ||
      process.env.VERCEL_GIT_REPO_ID !== "1227544111" ||
      process.env.VERCEL_GIT_COMMIT_REF !== "main" ||
      !/^(libsql|https):\/\//.test(process.env.DATABASE_URL ?? "") ||
      !process.env.TURSO_AUTH_TOKEN
    ) {
      throw new Error("Expected the SongRanker production environment.");
    }
  }
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating.");
  const client = createDbClient().$client;
  try {
    if (release) {
      await client.batch([
        "SELECT id, name, email FROM users LIMIT 0",
        "SELECT user_id, list_key, song_id FROM rankings LIMIT 0",
        "SELECT user_id, list_key, status FROM insertion_sessions LIMIT 0",
        "SELECT user_id, kind, title_id, goodreads_rating FROM screen_rankings LIMIT 0",
        "SELECT user_id, kind FROM screen_queue LIMIT 0",
        "SELECT user_a, user_b, sender_id FROM friend_requests LIMIT 0",
        "SELECT token, sender_id FROM matchups LIMIT 0",
      ], "read");
    }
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
    if (release) {
      await client.execute("SELECT user_id, bio, avatar, photo, share_token FROM user_profiles LIMIT 0");
      // Abort this one-time rollout if even one previous profile or list would
      // inherit the public default. Do not log identifiers or rankings.
      const check = await client.execute(`WITH existing(user_id, scope) AS (
          SELECT id, 'profile' FROM users
          UNION SELECT user_id, list_key FROM rankings
          UNION SELECT user_id, list_key FROM insertion_sessions WHERE status IN ('active', 'queued')
          UNION SELECT user_id, kind FROM screen_rankings
          UNION SELECT user_id, kind FROM screen_queue
        )
        SELECT 1 FROM existing e
        LEFT JOIN ranking_visibility v ON v.user_id = e.user_id AND v.scope = e.scope
        WHERE e.user_id NOT GLOB 'guest_*' AND (v.audience IS NULL OR v.audience = 'public') LIMIT 1`);
      if (check.rows.length) throw new Error("Pre-launch visibility check failed");
    }
    console.log("Profile and list visibility is ready.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("Visibility migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
