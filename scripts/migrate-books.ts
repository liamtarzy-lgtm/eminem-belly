// Extend the existing title-kind constraint without disabling foreign keys.
// Run after migrate-screen and migrate-screen-ties. A failed copy rolls back.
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
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating.");
  const client = createDbClient().$client;
  try {
    if (process.argv.includes("--production-release")) {
      await client.execute("SELECT u.id, r.list_key, s.status, a.deezer_artist_id FROM users u, rankings r, insertion_sessions s, artists a LIMIT 0");
    }
    const columns = await client.execute("PRAGMA table_info(screen_titles)");
    const migrated = columns.rows.some((row) => row.name === "author");
    if (!migrated) {
      // Don't discard columns, indexes, triggers or references from a newer schema.
      const dependencies = await client.execute(`
        SELECT name FROM sqlite_master
        WHERE sql IS NOT NULL AND name NOT IN (
          'screen_titles', 'screen_rankings', 'screen_rankings_position_uq', 'screen_rankings_title_idx'
        ) AND (instr(lower(sql), 'screen_titles') OR instr(lower(sql), 'screen_rankings'))
      `);
      const rankings = await client.execute("PRAGMA table_info(screen_rankings)");
      if (dependencies.rows.length || columns.rows.length !== 6 || rankings.rows.length !== 5) {
        throw new Error("Unexpected TV and movie schema. Review before migrating.");
      }
    }
    await client.batch([
      "SELECT user_id, kind, title_id, position, tie_group FROM screen_rankings LIMIT 0",
      ...(migrated ? [] : [
        `CREATE TABLE titles_with_books (
          kind TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, year INTEGER,
          author TEXT, poster TEXT, genres TEXT NOT NULL, PRIMARY KEY (kind, id),
          CONSTRAINT screen_titles_kind CHECK (kind IN ('shows', 'movies', 'books'))
        )`,
        `INSERT INTO titles_with_books (kind, id, title, year, poster, genres)
         SELECT kind, id, title, year, poster, genres FROM screen_titles`,
        `CREATE TABLE rankings_with_books (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind TEXT NOT NULL, title_id TEXT NOT NULL, position INTEGER NOT NULL, tie_group TEXT,
          goodreads_rating INTEGER, PRIMARY KEY (user_id, kind, title_id),
          FOREIGN KEY (kind, title_id) REFERENCES titles_with_books(kind, id),
          CONSTRAINT ranked_stars CHECK (goodreads_rating IS NULL OR
            (kind = 'books' AND goodreads_rating BETWEEN 1 AND 5))
        )`,
        `INSERT INTO rankings_with_books (user_id, kind, title_id, position, tie_group)
         SELECT user_id, kind, title_id, position, tie_group FROM screen_rankings`,
        // Keep both originals until the copies match, including nulls and ties.
        // A failed assertion aborts the write batch without exporting any user data.
        "CREATE TABLE books_copy_check (ok INTEGER NOT NULL CHECK (ok = 1))",
        `INSERT INTO books_copy_check SELECT
          (SELECT count(*) FROM screen_titles) = (SELECT count(*) FROM titles_with_books)
          AND (SELECT count(*) FROM screen_rankings) = (SELECT count(*) FROM rankings_with_books)
          AND NOT EXISTS (
            SELECT kind, id, title, year, poster, genres FROM screen_titles
            EXCEPT SELECT kind, id, title, year, poster, genres FROM titles_with_books
          ) AND NOT EXISTS (
            SELECT user_id, kind, title_id, position, tie_group FROM screen_rankings
            EXCEPT SELECT user_id, kind, title_id, position, tie_group FROM rankings_with_books
          )`,
        "DROP TABLE books_copy_check",
        "DROP TABLE screen_rankings",
        "DROP TABLE screen_titles",
        "ALTER TABLE titles_with_books RENAME TO screen_titles",
        "ALTER TABLE rankings_with_books RENAME TO screen_rankings",
        "CREATE UNIQUE INDEX screen_rankings_position_uq ON screen_rankings (user_id, kind, position)",
        "CREATE INDEX screen_rankings_title_idx ON screen_rankings (kind, title_id)",
      ]),
      `CREATE TABLE IF NOT EXISTS screen_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, title_id TEXT NOT NULL, goodreads_rating INTEGER,
        FOREIGN KEY (kind, title_id) REFERENCES screen_titles(kind, id)
      )`,
      "CREATE UNIQUE INDEX IF NOT EXISTS screen_queue_item_uq ON screen_queue (user_id, kind, title_id)",
      "CREATE INDEX IF NOT EXISTS screen_queue_title_idx ON screen_queue (kind, title_id)",
      "SELECT kind, id, author FROM screen_titles LIMIT 0",
      "SELECT title_id, goodreads_rating FROM screen_rankings INDEXED BY screen_rankings_position_uq LIMIT 0",
      "SELECT kind, title_id FROM screen_rankings INDEXED BY screen_rankings_title_idx LIMIT 0",
      "SELECT id, user_id, kind, title_id, goodreads_rating FROM screen_queue INDEXED BY screen_queue_item_uq LIMIT 0",
      "SELECT kind, title_id FROM screen_queue INDEXED BY screen_queue_title_idx LIMIT 0",
    ], "write");
    console.log("Books and guided reranking are ready.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("Books migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
