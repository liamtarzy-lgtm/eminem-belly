// Add account sync for Apple Music playlist rankings. Safe to repeat.
import { createDbClient } from "../src/db/client";
import { ensureApplePlaylists } from "../src/lib/apple/playlist-store";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating.");
  const client = createDbClient().$client;
  try {
    await ensureApplePlaylists(client);
    console.log("Apple Music playlist progress table is ready.");
  } finally {
    client.close();
  }
}

main().catch(error => {
  console.error("Apple Music playlist migration failed", error?.code ?? error?.name ?? "unknown error");
  process.exitCode = 1;
});
