import "server-only";
import type { Client } from "@libsql/client";
import { z } from "zod";
import { kinds } from "./events";

// Store presence, not an event log. At most one row per viewer, action,
// category and UTC day. Private to the app and removed with the user.
export const activitySchema = z.union([
  z.object({
    action: z.enum(["rank", "friend_list", "answer", "connect"]),
    kind: z.enum(kinds).optional(),
  }).strict(),
  z.object({
    action: z.literal("reply"), kind: z.enum(kinds), replyId: z.number().int().positive().safe(),
  }).strict(),
]);

const createTable = `CREATE TABLE IF NOT EXISTS activity_days (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  action TEXT NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (user_id, day, action, kind)
)`;

// Friends can show an answer without clearing its notification. Remember
// only that it was seen so it cannot generate a new return on another day.
const createViews = `CREATE TABLE IF NOT EXISTS viewed_replies (
  answer_id INTEGER PRIMARY KEY REFERENCES matchup_answers(id) ON DELETE CASCADE
)`;

export async function recordActivity(
  client: Client, userId: string, input: z.infer<typeof activitySchema>,
) {
  const day = Math.floor(Date.now() / 86400000);
  const action = input.action === "rank" && userId.startsWith("guest_") ? "guest_rank" : input.action;
  const view = input.action === "reply" ? {
    sql: `INSERT OR IGNORE INTO viewed_replies (answer_id)
          SELECT a.id FROM matchup_answers a JOIN matchups m ON a.token = m.token
          WHERE a.id = ? AND m.sender_id = ? AND m.kind = ?`,
    args: [input.replyId, userId, input.kind],
  } : null;
  const write = {
    sql: `INSERT OR IGNORE INTO activity_days (user_id, day, action, kind)
          SELECT id, ?, ?, ? FROM users WHERE id = ?${view ? " AND changes() = 1" : ""}`,
    args: [day, action, input.kind ?? "all", userId],
  };
  // One transaction so two categories starting simultaneously still produce
  // exactly one return milestone. A passive view cannot start a cohort.
  const firstDay = {
    sql: `SELECT min(day) AS first_day, sum(day = ?) AS actions_today FROM activity_days
          WHERE user_id = ? AND action IN ('rank','guest_rank','answer','reply')`,
    args: [day, userId],
  };
  const statements = view ? [view, write, firstDay] : input.action === "friend_list" || input.action === "connect"
    ? [write] : [write, firstDay];
  const results = await client.batch(statements, "write").catch(async error => {
    if (!(error instanceof Error && /no such table: (main\.)?(activity_days|viewed_replies)\b/.test(error.message))) throw error;
    // Like profile settings, support existing sites on the first tracked write.
    await client.batch([createTable, createViews], "write");
    return client.batch(statements, "write");
  });
  if (view && !results[0].rowsAffected) return "revisited";
  const [insert, history] = view ? results.slice(1) : results;
  if (!insert.rowsAffected || !history || Number(history.rows[0].actions_today) !== 1) return null;
  const offset = day - Number(history.rows[0].first_day);
  return offset === 0 || offset === 1 || offset === 7 || offset === 30 ? offset : null;
}

export async function claimActivity(client: Client, guestId: string, userId: string) {
  // A same-day sign-in makes social tools available. Preserve earlier guest
  // days so a later login cannot move someone out of the original cohort.
  // The normal guest cleanup cascades to the originals.
  await client.execute({
    sql: `INSERT OR IGNORE INTO activity_days (user_id, day, action, kind)
          SELECT ?, day,
                 CASE WHEN day = unixepoch() / 86400 AND action = 'guest_rank'
                      THEN 'rank' ELSE action END, kind
          FROM activity_days WHERE user_id = ?`,
    args: [userId, guestId],
  });
}
