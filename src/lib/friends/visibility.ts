import "server-only";
import { and, eq, inArray, isNull, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";
import { isScreenKind, type ScreenKind } from "@/lib/screen/types";

const { rankingVisibility: settings, users, friendInvites, userProfiles } = schema;

export type Audience = typeof settings.$inferSelect.audience;
export type VisibilityScope = "profile" | ListKey | ScreenKind;
export type Visibility = { audience: Audience; profile: Audience; ifPublished?: Audience };

export function isScope(value: unknown): value is VisibilityScope {
  return typeof value === "string" && (
    value === "profile" || value === "all" || isScreenKind(value) || /^a:[1-9]\d{0,14}$/.test(value)
  );
}

// Apply the same rule to joins, totals, rank hints and invitation checks.
// A private profile overrides every list, without losing its own setting.
export function visibleToFriends(userId: SQLWrapper | string, scope?: SQLWrapper | string): SQL {
  const target = scope === undefined ? sql`v.scope = 'profile'` : sql`v.scope IN ('profile', ${scope})`;
  return sql`(${userId} NOT GLOB 'guest_*' AND NOT EXISTS (
    SELECT 1 FROM ${settings} v WHERE v.user_id = ${userId} AND ${target} AND v.audience = 'private'
  ))`;
}

// Public profile views additionally exclude old, unlisted rankings. The
// caller checks access to the profile independently of the list filter.
export function visibleList(ownerId: SQLWrapper | string, key: SQLWrapper, publicOnly: boolean) {
  if (!publicOnly) return visibleToFriends(ownerId, key);
  return sql`NOT EXISTS (SELECT 1 FROM ${settings} v WHERE v.user_id = ${ownerId}
    AND v.scope IN ('profile', ${key}) AND v.audience != 'public')`;
}

export async function getVisibility(userId: string, scope: VisibilityScope): Promise<Visibility> {
  const hidden = { audience: "private", profile: "private" } as const;
  if (!userId || userId.startsWith("guest_")) return hidden;
  const rows = await db.select({ key: settings.scope, value: settings.audience })
    .from(users)
    .leftJoin(settings, and(eq(settings.userId, users.id), inArray(settings.scope, ["profile", scope])))
    .where(eq(users.id, userId));
  if (!rows.length) return hidden;
  const profile = rows.find((row) => row.key === "profile")?.value ?? "public";
  const audience = rows.find((row) => row.key === scope)?.value ?? "public";
  if (profile === "private" && audience !== "private") {
    return { profile, audience: "private", ifPublished: audience };
  }
  return { profile, audience };
}

// Called only with the server-verified account. An unlisted row exists only
// for a pre-launch list or profile, and cannot be manufactured by a client.
export async function setVisibility(userId: string, scope: VisibilityScope, audience: "public" | "private") {
  if (!userId || userId.startsWith("guest_") || !isScope(scope) ||
      (audience !== "public" && audience !== "private")) return false;
  if (scope !== "profile" && audience === "public" && (await getVisibility(userId, scope)).profile === "private") return false;
  if (scope.startsWith("a:")) {
    const artist = await db.select({ id: schema.artists.id }).from(schema.artists)
      .where(eq(schema.artists.id, Number(scope.slice(2)))).get();
    if (!artist) return false;
  }
  const save = db.insert(settings).values({ userId, scope, audience })
    .onConflictDoUpdate({ target: [settings.userId, settings.scope], set: { audience } });
  if (audience === "private") {
    await db.batch([
      save,
      db.delete(friendInvites).where(and(
        eq(friendInvites.senderId, userId), isNull(friendInvites.usedAt),
        scope === "profile" ? undefined : eq(friendInvites.listKey, scope),
      )),
      ...(scope === "profile" ? [db.update(userProfiles).set({ shareToken: null })
        .where(eq(userProfiles.userId, userId))] : []),
    ]);
  } else {
    await save.run();
  }
  return true;
}
