// Add TV and movie rankings to an existing SongRanker database. Safe to rerun.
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
    await client.batch([
      "SELECT u.id, r.user_id, r.list_key, a.deezer_artist_id FROM users u, rankings r, artists a LIMIT 0",
      `CREATE TABLE IF NOT EXISTS screen_titles (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        year INTEGER,
        poster TEXT,
        genres TEXT NOT NULL,
        PRIMARY KEY (kind, id),
        CONSTRAINT "screen_titles_kind" CHECK("screen_titles"."kind" IN ('shows', 'movies'))
      )`,
      `CREATE TABLE IF NOT EXISTS screen_rankings (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        title_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY (user_id, kind, title_id),
        FOREIGN KEY (kind, title_id) REFERENCES screen_titles(kind, id)
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS screen_rankings_position_uq
        ON screen_rankings (user_id, kind, position)`,
      "CREATE INDEX IF NOT EXISTS screen_rankings_title_idx ON screen_rankings (kind, title_id)",
      // Check columns and indexes before committing, including on a repeat run.
      "SELECT kind, id, title, year, poster, genres FROM screen_titles LIMIT 0",
      "SELECT user_id, kind, title_id, position FROM screen_rankings INDEXED BY screen_rankings_position_uq LIMIT 0",
      "SELECT kind, title_id FROM screen_rankings INDEXED BY screen_rankings_title_idx LIMIT 0",
    ], "write");
    console.log("TV and movie ranking tables and indexes are ready.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("TV and movie migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
