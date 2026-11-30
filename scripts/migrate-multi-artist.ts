/**
 * Multi-artist migration. Idempotent; runs as one atomic batch.
 *
 *  - artists, user_artists tables
 *  - Eminem artist row (Deezer 13); existing songs → catalog_artist_id = Eminem
 *  - rankings / comparisons / insertion_sessions get list_key, backfilled to
 *    Eminem's list ("a:<id>")
 *  - rankings unique indexes become per-list
 *  - insertion_sessions.pair_song_id (first-question pair mode)
 *  - user_artists backfilled for everyone with Eminem history
 *
 * Usage: npx tsx scripts/migrate-multi-artist.ts
 */
import { createClient } from "@libsql/client";

const EMINEM_PICTURE =
  "https://cdn-images.dzcdn.net/images/artist/0f30bbd33a680030054af004d698d6ac/1000x1000-000000-80-0-0.jpg";

async function main() {
  const c = createClient({
    url: process.env.DATABASE_URL ?? "file:./data/eminem-belly.db",
    authToken: process.env.TURSO_AUTH_TOKEN,
  });

  const cols = async (table: string) =>
    new Set(
      (await c.execute(`PRAGMA table_info(${table})`)).rows.map((r) =>
        String(r.name),
      ),
    );
  const hasTable = async (name: string) =>
    (
      await c.execute({
        sql: "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        args: [name],
      })
    ).rows.length > 0;

  const stmts: string[] = [];

  if (!(await hasTable("artists"))) {
    stmts.push(`CREATE TABLE artists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deezer_artist_id INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      picture_url TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    )`);
  }
  stmts.push(
    `INSERT OR IGNORE INTO artists (deezer_artist_id, name, picture_url) VALUES (13, 'Eminem', '${EMINEM_PICTURE}')`,
  );
  const EM = `(SELECT id FROM artists WHERE deezer_artist_id = 13)`;
  const EM_KEY = `('a:' || ${EM})`;

  if (!(await hasTable("user_artists"))) {
    stmts.push(`CREATE TABLE user_artists (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      PRIMARY KEY (user_id, artist_id)
    )`);
  }

  if (!(await cols("songs")).has("catalog_artist_id")) {
    stmts.push(
      `ALTER TABLE songs ADD COLUMN catalog_artist_id INTEGER REFERENCES artists(id)`,
    );
    stmts.push(`UPDATE songs SET catalog_artist_id = ${EM}`);
  }

  // list_key columns. ADD COLUMN needs a constant default, so add with ''
  // and backfill to Eminem's key in the same batch.
  for (const table of ["rankings", "comparisons", "insertion_sessions"]) {
    if (!(await cols(table)).has("list_key")) {
      stmts.push(
        `ALTER TABLE ${table} ADD COLUMN list_key TEXT NOT NULL DEFAULT ''`,
      );
      stmts.push(`UPDATE ${table} SET list_key = ${EM_KEY} WHERE list_key = ''`);
    }
  }

  // Always: rows the old code wrote between migrating and deploying get ''
  // (the column default) — fold them into Eminem's list.
  for (const table of ["rankings", "comparisons", "insertion_sessions"]) {
    if ((await cols(table)).has("list_key")) {
      stmts.push(`UPDATE ${table} SET list_key = ${EM_KEY} WHERE list_key = ''`);
    }
  }

  if (!(await cols("insertion_sessions")).has("pair_song_id")) {
    stmts.push(
      `ALTER TABLE insertion_sessions ADD COLUMN pair_song_id INTEGER REFERENCES songs(id) ON DELETE CASCADE`,
    );
  }

  stmts.push(`DROP INDEX IF EXISTS rankings_user_song_uq`);
  stmts.push(`DROP INDEX IF EXISTS rankings_user_position_uq`);
  stmts.push(
    `CREATE UNIQUE INDEX IF NOT EXISTS rankings_user_list_song_uq ON rankings (user_id, list_key, song_id)`,
  );
  stmts.push(
    `CREATE UNIQUE INDEX IF NOT EXISTS rankings_user_list_position_uq ON rankings (user_id, list_key, position)`,
  );
  stmts.push(
    `CREATE INDEX IF NOT EXISTS comparisons_user_list_idx ON comparisons (user_id, list_key)`,
  );
  stmts.push(
    `CREATE INDEX IF NOT EXISTS songs_deezer_track_idx ON songs (deezer_track_id)`,
  );

  stmts.push(`INSERT OR IGNORE INTO user_artists (user_id, artist_id)
    SELECT DISTINCT user_id, ${EM} FROM rankings
    UNION SELECT DISTINCT user_id, ${EM} FROM insertion_sessions`);

  await c.batch(stmts, "write");

  const check = async (s: string) => (await c.execute(s)).rows[0];
  console.log("artists:", await check("SELECT count(*) n FROM artists"));
  console.log(
    "rankings without list_key:",
    await check("SELECT count(*) n FROM rankings WHERE list_key = ''"),
  );
  console.log(
    "songs in Eminem catalog:",
    await check(`SELECT count(*) n FROM songs WHERE catalog_artist_id = ${EM}`),
  );
  console.log("user_artists:", await check("SELECT count(*) n FROM user_artists"));
  console.log(`Ran ${stmts.length} statements.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
