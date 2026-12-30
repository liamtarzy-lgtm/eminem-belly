import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, exists, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseListKey, type ListKey } from "@/lib/lists";
import { isScreenKind } from "@/lib/screen/types";
import { visibleToFriends } from "./visibility";

const { artists, friendInvites: invites, friendships, rankings, screenRankings, users } = schema;

export type InviteStatus = "unclaimed" | "available" | "used" | "expired" | "invalid" | "friends" | "self";
export type InviteTicket = { token: string; browserKey: string };

function inviteId(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function validToken(token: string) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

function validTicket(ticket: InviteTicket) {
  return validToken(ticket.token) && validToken(ticket.browserKey);
}

// Recheck visibility in the same statement that opens or redeems an invite.
// An invite can already be reserved in a browser when its sender goes private.
function hasShareableRanking(userId: string, listKey: string) {
  const ranked = isScreenKind(listKey)
    ? db.select({ id: screenRankings.titleId }).from(screenRankings)
      .where(and(eq(screenRankings.userId, userId), eq(screenRankings.kind, listKey)))
    : db.select({ id: rankings.id }).from(rankings)
      .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey)));
  return sql`(${visibleToFriends(userId, listKey)} AND ${exists(ranked)})`;
}

// Keep non-music keys out of the music list parser and selection cookie.
export function inviteListKey(value: unknown) {
  if (typeof value !== "string") return null;
  return isScreenKind(value) ? value : parseListKey(value);
}

export async function createInvite(senderId: string, listKey: string): Promise<string> {
  if (!senderId || senderId.startsWith("guest_") || !listKey || inviteListKey(listKey) !== listKey) {
    throw new Error("Invalid account or list.");
  }

  const token = randomBytes(32).toString("base64url");
  const result = await db.run(sql`
    INSERT INTO ${invites} (id, suffix, sender_id, list_key)
    SELECT ${inviteId(token)}, ${token.slice(-4)}, ${senderId}, ${listKey}
    WHERE ${hasShareableRanking(senderId, listKey)}
  `);
  if (!result.rowsAffected) throw new Error("Choose a ranking you can share before inviting a friend.");
  return token;
}

const pending = and(isNull(invites.usedAt), gt(invites.expiresAt, sql`unixepoch()`));

export async function findInvite(token: string) {
  if (!validToken(token)) return null;
  const invite = await db
    .select({
      senderId: invites.senderId,
      listKey: invites.listKey,
      canOpen: sql`${pending} AND ${isNull(invites.openerHash)}`.mapWith(Boolean),
    })
    .from(invites)
    .where(and(eq(invites.id, inviteId(token)), visibleToFriends(invites.senderId, invites.listKey)))
    .get();
  return invite ?? null;
}

function pair(first: string, second: string) {
  const [a, b] = first < second ? [first, second] : [second, first];
  return and(eq(friendships.userA, a), eq(friendships.userB, b));
}

export async function areFriends(viewerId: string, otherId: string) {
  const found = await db
    .select({ id: friendships.userA })
    .from(friendships)
    .where(pair(viewerId, otherId))
    .get();
  return !!found;
}

function matchInvite(token: string, senderId: string, listKey: string) {
  return and(
    eq(invites.id, inviteId(token)),
    eq(invites.senderId, senderId),
    eq(invites.listKey, listKey),
  );
}

export async function getInviteStatus(
  ticket: InviteTicket,
  senderId: string,
  listKey: string,
  viewerId: string | null,
): Promise<InviteStatus> {
  if (!validTicket(ticket)) return "invalid";
  const row = await db
    .select({
      openerHash: invites.openerHash,
      recipientId: invites.recipientId,
      usedAt: invites.usedAt,
      expired: sql<number>`${invites.expiresAt} <= unixepoch()`,
      ranked: hasShareableRanking(senderId, listKey),
      friends: exists(db.select().from(friendships).where(pair(viewerId ?? "", senderId))),
    })
    .from(invites)
    .where(matchInvite(ticket.token, senderId, listKey))
    .get();
  if (!row) return "invalid";
  if (viewerId === senderId) return "self";
  if (row.usedAt) return row.friends ? "friends" : "used";
  if (row.expired) return "expired";
  if (!row.ranked) return "invalid";
  if (row.openerHash && row.openerHash !== inviteId(ticket.browserKey)) return "used";
  if (row.recipientId && viewerId && row.recipientId !== viewerId) return "used";
  if (!row.openerHash || (viewerId && !row.recipientId)) return "unclaimed";
  return row.friends ? "friends" : "available";
}

// The invite URL and a fresh browser secret are separate credentials. A
// second browser may have loaded the same link before the first POST lands.
// Only the winner can bind the reservation to an account after Google sign-in.
export async function openInvite(
  ticket: InviteTicket,
  senderId: string,
  listKey: string,
  viewerId: string | null,
): Promise<InviteStatus> {
  if (!validTicket(ticket) || viewerId?.startsWith("guest_")) return "invalid";
  if (viewerId === senderId) return "self";
  const hash = inviteId(ticket.browserKey);
  await db.update(invites)
    .set({
      openerHash: hash,
      recipientId: viewerId,
      // An existing friend shouldn't be able to revive an old invitation
      // after either person removes the friendship.
      usedAt: viewerId
        ? sql`CASE WHEN ${exists(db.select().from(friendships).where(pair(viewerId, senderId)))} THEN unixepoch() END`
        : null,
    })
    .where(and(
      matchInvite(ticket.token, senderId, listKey),
      pending,
      isNull(invites.recipientId),
      or(isNull(invites.openerHash), eq(invites.openerHash, hash)),
      hasShareableRanking(senderId, listKey),
      viewerId ? exists(db.select({ id: users.id }).from(users).where(eq(users.id, viewerId))) : undefined,
    ))
    .run();
  const status = await getInviteStatus(ticket, senderId, listKey, viewerId);
  return status === "unclaimed" ? "invalid" : status;
}

export async function acceptInvite(
  ticket: InviteTicket,
  senderId: string,
  listKey: string,
  viewerId: string,
): Promise<InviteStatus | "accepted"> {
  if (!validTicket(ticket) || !viewerId || viewerId.startsWith("guest_")) return "invalid";
  if (viewerId === senderId) return getInviteStatus(ticket, senderId, listKey, viewerId);

  // In a single libSQL transaction, only the first redemption updates a row.
  // SQLite's changes() ties the insert to that update, even across racing requests.
  const [claim, friendship] = await db.batch([
    db.update(invites)
      .set({ usedAt: sql`unixepoch()` })
      .where(
        and(
          matchInvite(ticket.token, senderId, listKey),
          eq(invites.openerHash, inviteId(ticket.browserKey)),
          eq(invites.recipientId, viewerId),
          pending,
          hasShareableRanking(senderId, listKey),
          exists(db.select({ id: users.id }).from(users).where(eq(users.id, viewerId))),
        ),
      ),
    db.run(sql`
      INSERT INTO ${friendships} (user_a, user_b, sender_id, list_key)
      SELECT min(${senderId}, ${viewerId}), max(${senderId}, ${viewerId}), ${senderId}, ${listKey}
      WHERE changes() = 1
      ON CONFLICT (user_a, user_b) DO NOTHING
    `),
    db.run(sql`
      DELETE FROM ${schema.friendRequests}
      WHERE user_a = min(${senderId}, ${viewerId}) AND user_b = max(${senderId}, ${viewerId})
        AND changes() = 1
    `),
  ]);

  if (claim.rowsAffected) return friendship.rowsAffected ? "accepted" : "friends";
  const status = await getInviteStatus(ticket, senderId, listKey, viewerId);
  return status === "available" || status === "unclaimed" ? "invalid" : status;
}

export async function revokeInvite(senderId: string, id: string) {
  const result = await db
    .delete(invites)
    .where(and(eq(invites.id, id), eq(invites.senderId, senderId), pending))
    .run();
  return result.rowsAffected > 0;
}

export async function removeFriend(viewerId: string, friendId: string) {
  const [result] = await db.batch([
    db.delete(friendships).where(pair(viewerId, friendId)),
    // Superseded invitations must not restore a removed friendship.
    db.update(invites)
      .set({ usedAt: sql`unixepoch()` })
      .where(and(
        sql`changes() = 1`,
        pending,
        or(
          and(eq(invites.senderId, viewerId), eq(invites.recipientId, friendId)),
          and(eq(invites.senderId, friendId), eq(invites.recipientId, viewerId)),
        ),
      )),
  ]);
  return result.rowsAffected > 0;
}

export async function getPendingInvites(senderId: string) {
  return db
    .select({
      id: invites.id,
      suffix: invites.suffix,
      opened: sql`${isNotNull(invites.openerHash)}`.mapWith(Boolean),
      createdAt: invites.createdAt,
      expiresAt: invites.expiresAt,
      label: sql<string>`case ${invites.listKey}
        when 'shows' then 'TV shows'
        when 'movies' then 'Movies'
        when 'books' then 'Books'
        else coalesce(${artists.name}, 'All songs') end`,
    })
    .from(invites)
    .leftJoin(artists, eq(artists.id, sql`substr(${invites.listKey}, 3)`))
    .where(and(eq(invites.senderId, senderId), pending))
    .orderBy(desc(invites.createdAt), desc(sql`${invites}.rowid`))
    .all();
}

export type Friend = {
  id: string;
  name: string | null;
  image: string | null;
  private?: true;
  lists: { key: ListKey; label: string; count: number; pictureUrl: string | null }[];
};

export async function getFriends(viewerId: string): Promise<Friend[]> {
  // Keep friends who have yet to rank a song. The invited list comes first,
  // followed by each friend's other rankings, largest first.
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      visible: visibleToFriends(users.id).mapWith(Boolean),
      image: users.image,
      key: rankings.listKey,
      label: artists.name,
      pictureUrl: artists.pictureUrl,
      total: count(rankings.id),
    })
    .from(friendships)
    .innerJoin(
      users,
      eq(users.id, sql`case when ${friendships.userA} = ${viewerId}
        then ${friendships.userB} else ${friendships.userA} end`),
    )
    // Keep the friendship manageable even if no ranking is visible.
    .leftJoin(rankings, and(eq(rankings.userId, users.id), visibleToFriends(users.id, rankings.listKey)))
    .leftJoin(artists, eq(artists.id, sql`substr(${rankings.listKey}, 3)`))
    .where(or(eq(friendships.userA, viewerId), eq(friendships.userB, viewerId)))
    .groupBy(users.id, rankings.listKey)
    .orderBy(
      asc(users.name),
      asc(users.id),
      desc(sql`(${friendships.senderId} = ${users.id} AND ${friendships.listKey} = ${rankings.listKey})`),
      desc(count(rankings.id)),
      asc(artists.name),
    )
    .all();

  const friends = new Map<string, Friend>();
  for (const { id, name, image, key, label, total, pictureUrl, visible } of rows) {
    if (!visible) {
      friends.set(id, { id, name, image: null, private: true, lists: [] });
      continue;
    }
    const friend: Friend = friends.get(id) ?? { id, name, image, lists: [] };
    const list = parseListKey(key);
    if (list && (label || list === "all")) {
      friend.lists.push({ key: list, label: label ?? "All songs", count: total, pictureUrl });
    }
    friends.set(id, friend);
  }
  return [...friends.values()];
}
