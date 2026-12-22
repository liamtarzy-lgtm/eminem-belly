// Add Friends to existing databases. Safe to rerun with the same DATABASE_URL.
import { createDbClient } from "../src/db/client";

async function main() {
  if (process.argv.includes("--production-release")) {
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
  if (!process.env.DATABASE_URL) {
    throw new Error("Set DATABASE_URL for the existing SongRanker database before migrating.");
  }
  const client = createDbClient().$client;
  try {
    if (process.argv.includes("--production-release")) {
      // This upgrade targets the existing service. Verify the previous release
      // is present without reading any personal data.
      await client.execute("SELECT user_id, kind, title_id, tie_group FROM screen_rankings LIMIT 0");
      await client.execute("SELECT sender_id, list_key, used_at FROM friend_invites LIMIT 0");
      await client.execute("SELECT user_a, user_b FROM friendships LIMIT 0");
    }
    const columns = await client.execute("PRAGMA table_info(friend_invites)");
    const missing = ["opener_hash", "recipient_id"].filter(
      (name) => !columns.rows.some((column) => column.name === name),
    );
    await client.batch([
      // Check the existing application schema without fetching any account data.
      "SELECT u.id, r.user_id, r.list_key, a.deezer_artist_id FROM users u, rankings r, artists a LIMIT 0",
      `CREATE TABLE IF NOT EXISTS friend_invites (
        id TEXT PRIMARY KEY NOT NULL,
        suffix TEXT NOT NULL,
        sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        list_key TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        expires_at INTEGER NOT NULL DEFAULT (unixepoch() + 604800),
        used_at INTEGER
      )`,
      ...missing.map((name) => `ALTER TABLE friend_invites ADD COLUMN ${name} TEXT`),
      `CREATE INDEX IF NOT EXISTS friend_invites_sender_idx
        ON friend_invites (sender_id, used_at, expires_at)`,
      `CREATE TABLE IF NOT EXISTS friendships (
        user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sender_id TEXT NOT NULL,
        list_key TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        PRIMARY KEY (user_a, user_b),
        CONSTRAINT "friendships_ordered" CHECK("friendships"."user_a" < "friendships"."user_b"),
        CONSTRAINT "friendships_sender" CHECK("friendships"."sender_id" IN ("friendships"."user_a", "friendships"."user_b"))
      )`,
      "CREATE INDEX IF NOT EXISTS friendships_user_b_idx ON friendships (user_b)",
      `CREATE TABLE IF NOT EXISTS friend_requests (
        id TEXT PRIMARY KEY NOT NULL,
        user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sender_id TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        CONSTRAINT "friend_requests_ordered" CHECK("friend_requests"."user_a" < "friend_requests"."user_b"),
        CONSTRAINT "friend_requests_sender" CHECK("friend_requests"."sender_id" IN ("friend_requests"."user_a", "friend_requests"."user_b"))
      )`,
      "CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_pair_uq ON friend_requests (user_a, user_b)",
      "CREATE INDEX IF NOT EXISTS friend_requests_user_b_idx ON friend_requests (user_b)",
      // Fail the whole transaction if a table or index is incompatible.
      "SELECT id, user_a, user_b, sender_id, created_at FROM friend_requests INDEXED BY friend_requests_pair_uq LIMIT 0",
      "SELECT user_b FROM friend_requests INDEXED BY friend_requests_user_b_idx LIMIT 0",
      "SELECT id, suffix, sender_id, list_key, created_at, expires_at, used_at, opener_hash, recipient_id FROM friend_invites INDEXED BY friend_invites_sender_idx LIMIT 0",
      "SELECT user_a, user_b, sender_id, list_key, created_at FROM friendships INDEXED BY friendships_user_b_idx LIMIT 0",
    ], "write");
    console.log("Friends tables and indexes are ready.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  // Keep connection details out of deployment logs.
  console.error("Friends migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
