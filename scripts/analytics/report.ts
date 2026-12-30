import { createClient } from "@libsql/client";
import { socialReport } from "../../src/lib/analytics/report";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the SongRanker database.");
  const db = createClient({ url: process.env.DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
  try {
    const { pairs, returns, categories } = await socialReport(db);
    for (const [title, rows] of [
      ["Do the same two people play again?", pairs],
      ["Who returns to rank, answer or view a reply?", returns],
      ["People active by category in the last 28 days", categories],
    ] as const) {
      console.log("\n" + title);
      if (rows.length) console.table(rows.map(row => ({ ...row })));
      else console.log("No eligible observations yet.");
    }
  } finally {
    db.close();
  }
}

void main();
