import "server-only";
import { decode, encode } from "next-auth/jwt";
import { and, asc, desc, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { profilePhotos } from "./profile-settings";
import { visibleList, visibleToFriends } from "./visibility";
import { publicProfilePath } from "./links";

const { users, friendships, friendRequests: requests } = schema;

type RequestState = {
  status: "none" | "incoming" | "outgoing" | "friends";
  requestId: string | null;
};

type Profile = { name: string; image: string | null };
export type PendingRequest = Profile & { id: string };
export type PersonResult = Profile & RequestState & { token: string; friendId: string | null; publicHref?: string };
export type RequestTarget = { token: string } | { userId: string };
export type RequestDecision = "accept" | "decline" | "cancel";

function accountId(value: unknown): value is string {
  return typeof value === "string" && !!value && value.length <= 128 && !value.startsWith("guest_");
}

// Unlisted profiles and accounts without a published ranking need no public
// URL. Use a short-lived reference bound to the person doing the search.
function searchKey(viewerId: string) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Configure AUTH_SECRET for friend search.");
  return { secret, salt: `songranker:people:v1:${viewerId}` };
}

export function profileIdentity(name: string | null, image: string | null): Profile {
  return {
    name: name?.trim() && !name.includes("@") ? name.trim() : "SongRanker user",
    image: image && /^https:\/\/lh3\.googleusercontent\.com\/[\w./=-]+$/.test(image) ? image : null,
  };
}

// Don't fall back to the sign-in photo after someone chose initials or a
// different avatar. Only confirmed friends get custom photos in search.
const searchImage = sql<string | null>`CASE WHEN NOT EXISTS (
  SELECT 1 FROM ${schema.userProfiles} p WHERE p.user_id = ${users.id} AND p.avatar <> 'google'
) THEN ${users.image} END`;

function people(viewerId: string, includePublicPage = false) {
  const a = sql`min(${viewerId}, ${users.id})`;
  const b = sql`max(${viewerId}, ${users.id})`;
  return db
    .select({
      id: users.id,
      name: users.name,
      image: searchImage,
      published: includePublicPage ? sql`(
        EXISTS (SELECT 1 FROM ${schema.rankings} WHERE user_id = ${users.id}
          AND ${visibleList(users.id, schema.rankings.listKey, true)})
        OR EXISTS (SELECT 1 FROM ${schema.screenRankings} WHERE user_id = ${users.id}
          AND ${visibleList(users.id, schema.screenRankings.kind, true)})
      )`.mapWith(Boolean) : sql`0`.mapWith(Boolean),
      requestId: requests.id,
      status: sql<RequestState["status"]>`case
        when ${friendships.userA} is not null then 'friends'
        when ${requests.senderId} = ${viewerId} then 'outgoing'
        when ${requests.id} is not null then 'incoming'
        else 'none' end`,
    })
    .from(users)
    .leftJoin(friendships, and(eq(friendships.userA, a), eq(friendships.userB, b)))
    .leftJoin(requests, and(eq(requests.userA, a), eq(requests.userB, b)));
}

export async function getRequestState(viewerId: string, otherId: string): Promise<RequestState> {
  const row = await people(viewerId).where(eq(users.id, otherId)).get();
  return { status: row?.status ?? "none", requestId: row?.requestId ?? null };
}

export async function hasIncomingRequests(viewerId: string) {
  const row = await db
    .select({ id: requests.id })
    .from(requests)
    .where(and(
      or(eq(requests.userA, viewerId), eq(requests.userB, viewerId)),
      ne(requests.senderId, viewerId),
    ))
    .limit(1)
    .get();
  return !!row;
}

export async function searchPeople(viewerId: string, query: string): Promise<PersonResult[]> {
  if (!accountId(viewerId) || typeof query !== "string") return [];
  const term = query.trim();
  if (term.length < 2 || term.length > 64) return [];

  // instr matches literal text, so % and _ can't turn a query into a directory.
  const match = sql`instr(lower(${users.name}), lower(${term}))`;
  const rows = await people(viewerId, true)
    .where(and(
      ne(users.id, viewerId),
      isNotNull(users.email),
      visibleToFriends(users.id),
      sql`instr(${users.name}, '@') = 0`,
      sql`${match} > 0`,
      sql`EXISTS (SELECT 1 FROM users AS viewer WHERE viewer.id = ${viewerId} AND viewer.email IS NOT NULL)`,
    ))
    .orderBy(asc(match), asc(sql`${users.name} COLLATE NOCASE`), asc(users.id))
    .limit(12);

  const photos = await profilePhotos(rows.filter((row) => row.status === "friends").map((row) => row.id));
  return Promise.all(rows.map(async ({ id, name, image, status, requestId, published }) => ({
    ...profileIdentity(name, image),
    ...(photos.has(id) && { image: photos.get(id)! }),
    status,
    requestId,
    friendId: status === "friends" ? id : null,
    ...(published && status !== "friends" && { publicHref: publicProfilePath(id) }),
    token: await encode({ ...searchKey(viewerId), token: { sub: id }, maxAge: 60 * 60 }),
  })));
}

export async function getFriendRequests(viewerId: string) {
  const incoming: PendingRequest[] = [];
  const outgoing: PendingRequest[] = [];
  const rows = await db
    .select({
      id: requests.id, sender: requests.senderId, name: users.name,
      image: sql<string | null>`CASE WHEN ${visibleToFriends(users.id)} THEN ${searchImage} END`,
    })
    .from(requests)
    .innerJoin(users, eq(users.id, sql`case when ${requests.userA} = ${viewerId}
      then ${requests.userB} else ${requests.userA} end`))
    .where(or(eq(requests.userA, viewerId), eq(requests.userB, viewerId)))
    .orderBy(desc(requests.createdAt), desc(sql`${requests}.rowid`));
  for (const { id, sender, name, image } of rows) {
    const list = sender === viewerId ? outgoing : incoming;
    list.push({ id, ...profileIdentity(name, image) });
  }
  return { incoming, outgoing };
}

export async function sendFriendRequest(viewerId: string, target: RequestTarget) {
  if (!accountId(viewerId) || !target || typeof target !== "object") return "invalid";
  let recipientId;
  if ("token" in target) {
    const token = target.token;
    if (typeof token !== "string" || token.length > 1024) return "invalid";
    const payload = await decode({ ...searchKey(viewerId), token }).catch(() => null);
    recipientId = payload?.sub;
  } else {
    // On a shared ranking the recipient's account ID is already in the URL.
    recipientId = target.userId;
  }
  if (!accountId(recipientId) || recipientId === viewerId) return "invalid";

  // Check both accounts and existing friendships in the same write. A crossed
  // request leaves the original request pending for its recipient to review.
  const [a, b] = viewerId < recipientId ? [viewerId, recipientId] : [recipientId, viewerId];
  const result = await db.run(sql`
    INSERT INTO ${requests} (id, user_a, user_b, sender_id)
    SELECT ${crypto.randomUUID()}, ${a}, ${b}, ${viewerId}
    WHERE (SELECT count(*) FROM ${users} WHERE id IN (${a}, ${b}) AND email IS NOT NULL) = 2
      AND ${visibleToFriends(recipientId)}
      AND NOT EXISTS (SELECT 1 FROM ${friendships} WHERE user_a = ${a} AND user_b = ${b})
    ON CONFLICT (user_a, user_b) DO NOTHING
  `);
  if (result.rowsAffected) return "outgoing";
  const { status } = await getRequestState(viewerId, recipientId);
  return status === "none" ? "invalid" : status;
}

export async function respondToRequest(
  viewerId: string,
  requestId: string,
  decision: RequestDecision,
) {
  if (!accountId(viewerId) || typeof requestId !== "string" || !requestId) return false;
  const recipient = and(
    eq(requests.id, requestId),
    or(eq(requests.userA, viewerId), eq(requests.userB, viewerId)),
    ne(requests.senderId, viewerId),
  );
  if (decision === "accept") {
    // Only an existing request addressed to this viewer can produce a
    // friendship. Direct requests don't have a preferred list.
    const [created] = await db.batch([
      db.run(sql`
        INSERT INTO ${friendships} (user_a, user_b, sender_id, list_key)
        SELECT user_a, user_b, sender_id, '' FROM ${requests}
        WHERE ${recipient}
        ON CONFLICT (user_a, user_b) DO NOTHING
      `),
      db.delete(requests).where(recipient),
    ]);
    return created.rowsAffected > 0;
  }

  if (decision !== "cancel" && decision !== "decline") return false;
  const sender = and(eq(requests.id, requestId), eq(requests.senderId, viewerId));
  const deleted = await db.delete(requests).where(decision === "cancel" ? sender : recipient).run();
  return deleted.rowsAffected > 0;
}
