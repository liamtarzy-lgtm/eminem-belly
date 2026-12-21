// Add ties to existing TV and movie rankings. Safe to rerun.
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
    const columns = await client.execute("PRAGMA table_info(screen_rankings)");
    const hasTieGroup = columns.rows.some((column) => column.name === "tie_group");
    await client.batch(
      [
        "SELECT user_id, kind, title_id, position FROM screen_rankings INDEXED BY screen_rankings_position_uq LIMIT 0",
        "SELECT kind, id, title, year, poster, genres FROM screen_titles LIMIT 0",
        ...(hasTieGroup ? [] : ["ALTER TABLE screen_rankings ADD COLUMN tie_group TEXT"]),
        "SELECT user_id, kind, title_id, position, tie_group FROM screen_rankings LIMIT 0",
      ],
      "write",
    );
    console.log("TV and movie rankings are ready for ties.");
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("TV and movie ties migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
