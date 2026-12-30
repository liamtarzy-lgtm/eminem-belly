import { createDbClient } from "../src/db/client";
import { ensureFanCache } from "../src/lib/ranking/fan-cache";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before migrating.");
  const client = createDbClient().$client;
  try {
    await ensureFanCache(client);
    console.log("Fan analysis cache and usage tables ready.");
  } finally {
    client.close();
  }
}

main().catch(() => {
  console.error("Fan analysis cache migration failed.");
  process.exitCode = 1;
});
