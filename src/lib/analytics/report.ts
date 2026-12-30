import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Client } from "@libsql/client";
import type { Kind } from "./events";

type PairRow = {
  cohort: string;
  pairs_with_an_answer: number;
  repeat_pairs: number | null;
  recipient_started_a_repeat: number | null;
  repeat_pct: number | null;
};

type CategoryRow = {
  kind: Kind; rankers: number; friend_views: number; responders: number; readers: number;
};

type ReturnRow = {
  cohort: string; window: string; eligible: number; returned: number; return_pct: number;
};

// Keep the same read-only queries for CLI and admin. Literal paths let the
// deployment include the files without bundling the rest of scripts/.
export async function socialReport(client: Client) {
  const [pairs, retention, categories] = await Promise.all([
    readFile(path.join(process.cwd(), "scripts/analytics/repeat-matchups.sql"), "utf8"),
    readFile(path.join(process.cwd(), "scripts/analytics/retention.sql"), "utf8"),
    readFile(path.join(process.cwd(), "scripts/analytics/categories.sql"), "utf8"),
  ]);
  const pairRows = (await client.execute(pairs)).rows as unknown as PairRow[];
  try {
    const [rates, activity] = await client.batch([retention, categories], "read");
    return {
      pairs: pairRows, returns: rates.rows as unknown as ReturnRow[], categories: activity.rows as unknown as CategoryRow[],
    };
  } catch (error) {
    // The first activity event creates the table on existing installs.
    if (!(error instanceof Error && /no such table: (main\.)?activity_days\b/.test(error.message))) throw error;
    return { pairs: pairRows, returns: [], categories: [] };
  }
}
