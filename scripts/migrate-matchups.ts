// Add matchup links and replies to an existing SongRanker database. Safe to repeat.
import { createDbClient } from "../src/db/client";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating.");
  const client = createDbClient().$client;
  try {
    await client.batch([
      "SELECT id, name, email FROM users LIMIT 0",
      `CREATE TABLE IF NOT EXISTS matchups (
        token TEXT PRIMARY KEY NOT NULL,
        sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        items TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch())
      )`,
      "CREATE INDEX IF NOT EXISTS matchups_sender_idx ON matchups (sender_id, token)",
      `CREATE TABLE IF NOT EXISTS matchup_answers (
        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
        token TEXT NOT NULL REFERENCES matchups(token) ON DELETE CASCADE,
        responder_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        choice TEXT NOT NULL,
        answered_at INTEGER NOT NULL DEFAULT (unixepoch()),
        read_at INTEGER,
        CONSTRAINT "matchup_answers_choice" CHECK("matchup_answers"."choice" IN ('left', 'right', 'tie'))
      )`,
      "CREATE UNIQUE INDEX IF NOT EXISTS matchup_answers_once_uq ON matchup_answers (token, responder_id)",
      "CREATE INDEX IF NOT EXISTS matchup_answers_inbox_idx ON matchup_answers (token, read_at)",
      "SELECT token, sender_id, kind, items, created_at FROM matchups INDEXED BY matchups_sender_idx LIMIT 0",
      "SELECT id, token, responder_id, choice, answered_at, read_at FROM matchup_answers INDEXED BY matchup_answers_once_uq LIMIT 0",
      "SELECT token, read_at FROM matchup_answers INDEXED BY matchup_answers_inbox_idx LIMIT 0",
    ], "write");
    console.log("Matchup tables and indexes are ready.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("Matchup migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
