import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { profileIdentity } from "@/lib/friends/requests";
import { resolveMatchupItems } from "./items";
import { matchupLabels, type MatchupKind } from "./types";

const { matchups, matchupAnswers: answers, users } = schema;
export type MatchupChoice = typeof answers.$inferSelect.choice;
const inboxSize = 30;

function validToken(token: string) {
  return typeof token === "string" && /^[\w-]{32}$/.test(token);
}

function account(id: string) {
  return typeof id === "string" && !!id && !id.startsWith("guest_");
}

export async function createMatchupLink(
  senderId: string, kind: MatchupKind, leftId: string, rightId: string,
) {
  if (!account(senderId)) return null;
  const items = await resolveMatchupItems(kind, leftId, rightId);
  if (!items) return null;
  const token = randomBytes(24).toString("base64url");
  const result = await db.run(sql`
    INSERT INTO ${matchups} (token, sender_id, kind, items)
    SELECT ${token}, id, ${kind}, ${JSON.stringify(items)}
    FROM ${users} WHERE id = ${senderId} AND email IS NOT NULL
  `);
  return result.rowsAffected ? token : null;
}

// The public link gives access to two cards and a display name only. Join
// against the current account's own response, never another recipient's.
export async function getMatchup(token: string, viewerId: string | null) {
  if (!validToken(token)) return null;
  const row = await db.select({
    kind: matchups.kind, items: matchups.items, name: users.name,
    senderId: matchups.senderId, answer: answers.choice,
  }).from(matchups)
    .innerJoin(users, eq(users.id, matchups.senderId))
    .leftJoin(answers, and(eq(answers.token, matchups.token), eq(answers.responderId, viewerId ?? "")))
    .where(eq(matchups.token, token)).get();
  if (!row) return null;
  return {
    kind: row.kind, items: row.items, sender: profileIdentity(row.name, null).name,
    own: row.senderId === viewerId, answer: row.answer,
  };
}

export async function recordMatchupAnswer(token: string, responderId: string, choice: MatchupChoice) {
  if (!validToken(token) || !account(responderId) ||
      (choice !== "left" && choice !== "right" && choice !== "tie")) return null;

  // The token determines the sender. Ignore self-votes, deleted accounts
  // and simultaneous retries, then return the actual winning write.
  const insert = await db.run(sql`
    INSERT INTO ${answers} (token, responder_id, choice)
    SELECT token, ${responderId}, ${choice} FROM ${matchups}
    WHERE token = ${token} AND sender_id != ${responderId}
      AND EXISTS (SELECT 1 FROM ${users} WHERE id = ${responderId} AND email IS NOT NULL)
    ON CONFLICT (token, responder_id) DO NOTHING
  `);
  const row = await db.select({ choice: answers.choice }).from(answers)
    .where(and(eq(answers.token, token), eq(answers.responderId, responderId))).get();
  return row ? { answer: row.choice, created: insert.rowsAffected > 0 } : null;
}

export async function getUnreadMatchups(senderId: string) {
  const row = await db.select({
    count: sql<number>`count(*) over ()`, id: answers.id, token: answers.token, name: users.name,
  }).from(matchups)
    .innerJoin(answers, eq(answers.token, matchups.token))
    .innerJoin(users, eq(users.id, answers.responderId))
    .where(and(eq(matchups.senderId, senderId), isNull(answers.readAt)))
    .orderBy(desc(answers.id)).limit(1).get();

  return {
    count: row?.count ?? 0,
    latest: row ? { id: row.id, token: row.token, name: profileIdentity(row.name, null).name } : null,
  };
}

// Friends puts unread answers first so older ones can surface in batches.
// On a link, rows must stay still as they scroll into view and get read.
export async function getMatchupNotifications(senderId: string, token?: string) {
  const newest = desc(answers.id);
  const order = token === undefined ? [desc(isNull(answers.readAt)), newest] : [newest];
  const rows = await db.select({
    id: answers.id, token: answers.token, name: users.name, kind: matchups.kind, items: matchups.items,
    choice: answers.choice, answeredAt: answers.answeredAt, readAt: answers.readAt,
  }).from(matchups)
    .innerJoin(answers, eq(answers.token, matchups.token))
    .innerJoin(users, eq(users.id, answers.responderId))
    .where(and(eq(matchups.senderId, senderId), token === undefined ? undefined : eq(matchups.token, token)))
    .orderBy(...order).limit(inboxSize);

  return rows.map(({ name, items, readAt, ...reply }) => {
    const [left, right] = matchupLabels(...items);
    return { ...reply, name: profileIdentity(name, null).name, unread: readAt === null, left, right };
  });
}

export async function readMatchupAnswers(senderId: string, ids: number[]) {
  if (!Array.isArray(ids) || !ids.length || ids.length > inboxSize ||
      !ids.every((id) => Number.isSafeInteger(id) && id > 0)) return false;
  const owned = db.select({ token: matchups.token }).from(matchups).where(eq(matchups.senderId, senderId));
  const result = await db.update(answers).set({ readAt: new Date() }).where(and(
    inArray(answers.token, owned), inArray(answers.id, ids), isNull(answers.readAt),
  )).run();
  return result.rowsAffected > 0;
}
