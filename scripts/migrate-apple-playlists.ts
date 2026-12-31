// Add account sync for Apple Music playlist rankings. Safe to repeat.
import { createDbClient } from "../src/db/client";
import { ensureApplePlaylists } from "../src/lib/apple/playlist-store";

async function main() {
  const release = process.argv.includes("--production-release");
  if (release) {
    if (process.env.VERCEL_ENV === "preview") return;
    if (process.env.VERCEL_ENV !== "production" || process.env.VERCEL_GIT_REPO_ID !== "1227544111" ||
        process.env.VERCEL_GIT_COMMIT_REF !== "main" || !process.env.TURSO_AUTH_TOKEN ||
        !/^(libsql|https):\/\//.test(process.env.DATABASE_URL ?? "")) {
      throw new Error("Expected the SongRanker production environment.");
    }
  }
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating.");
  const client = createDbClient().$client;
  try {
    if (release) {
      await client.batch([
        "SELECT user_id, list_key, song_id FROM rankings LIMIT 0",
        "SELECT user_id, scope, audience FROM ranking_visibility LIMIT 0",
        "SELECT token, sender_id FROM matchups LIMIT 0",
      ], "read");
    }
    await ensureApplePlaylists(client);
    const result = await client.execute("SELECT json_array_length(value) AS n FROM json_each('[[1,2]]')");
    if (result.rows[0]?.n !== 2) throw new Error("Playlist progress verification failed.");
    console.log("Apple Music playlist progress table is ready.");
  } finally {
    client.close();
  }
}

main().catch(error => {
  console.error("Apple Music playlist migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
