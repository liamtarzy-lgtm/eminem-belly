import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { count, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getFriends, getPendingInvites, type Friend } from "@/lib/friends/data";
import { rankingPath } from "@/lib/friends/links";
import { getCurrentListKey, getListInfo, parseListKey } from "@/lib/lists";
import { requireAccountId } from "@/lib/session";
import type { ScreenKind } from "@/lib/screen/types";
import { ListAvatar } from "../_components/ListAvatar";
import { ShareLinkButton } from "../_components/ShareLinkButton";
import { SocialIcon } from "../_components/SocialIcon";
import { DisconnectButton } from "./DisconnectButton";

export const metadata: Metadata = {
  title: "Friends",
  robots: { index: false, follow: false },
};

// Prefer the selected music list, then another ranked artist. People who
// only rank shows or movies can still invite friends from this page.
async function inviteList(userId: string) {
  const { rankings } = schema;
  const key = await getCurrentListKey();
  const row = await db
    .select({ key: rankings.listKey })
    .from(rankings)
    .where(eq(rankings.userId, userId))
    .orderBy(desc(eq(rankings.listKey, key)), desc(rankings.updatedAt))
    .limit(1)
    .get();
  const listKey = parseListKey(row?.key);
  if (listKey) {
    const list = await getListInfo(listKey);
    return { key: list.key, label: list.kind === "all" ? "all-artist" : list.label };
  }
  const screen = schema.screenRankings;
  const fallback = await db
    .select({ kind: screen.kind })
    .from(screen)
    .where(eq(screen.userId, userId))
    .groupBy(screen.kind)
    .orderBy(desc(count()), screen.kind)
    .limit(1)
    .get();
  return fallback
    ? { key: fallback.kind, label: fallback.kind === "shows" ? "TV show" : "movie" }
    : null;
}

export default async function FriendsPage() {
  const userId = await requireAccountId("/friends");
  const [friends, invites, list] = await Promise.all([
    getFriends(userId),
    getPendingInvites(userId),
    inviteList(userId),
  ]);
  const screen = schema.screenRankings;
  const counts = friends.length
    ? await db
        .select({ userId: screen.userId, kind: screen.kind, count: count() })
        .from(screen)
        .where(
          inArray(
            screen.userId,
            friends.map((friend) => friend.id),
          ),
        )
        .groupBy(screen.userId, screen.kind)
    : [];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-tight">Friends</h1>
          {list && (
            <ShareLinkButton
              userId={userId}
              listKey={list.key}
              label={list.label}
              fromFriends
            />
          )}
        </div>
        <p className="mt-2 text-sm text-neutral-400">
          {friends.length > 0
            ? "Open a ranking to see your friend’s latest picks."
            : "See your friends’ latest rankings without asking for a link."}
        </p>
      </header>

      {friends.length ? (
        <ul className="flex flex-col gap-4">
          {friends.map((friend) => (
            <FriendCard
              key={friend.id}
              userId={userId}
              friend={friend}
              screens={counts.filter((row) => row.userId === friend.id)}
            />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-(--border) bg-(--surface) px-6 py-10 text-center">
          <div className="rounded-full bg-(--accent)/15 p-3 text-(--accent-soft)">
            <SocialIcon name="invite" size={26} />
          </div>
          <h2 className="text-lg font-semibold">Add your first friend</h2>
          <p className="max-w-sm text-sm leading-relaxed text-neutral-400">
            {list
              ? "Send an invite with your ranking or accept one from a friend. After you connect, you’ll both find each other’s lists here."
              : "Accept a friend’s invite or rank songs, TV shows or movies to send one with your own list."}
          </p>
          {!list && (
            <Link
              className="mt-1 rounded-lg bg-(--accent) px-4 py-2 text-sm font-semibold text-white"
              href="/"
            >
              Rank songs
            </Link>
          )}
        </div>
      )}

      {invites.length > 0 && (
        <section>
          <h2 className="font-semibold">Pending invites ({invites.length})</h2>
          <p className="mt-1 text-sm text-neutral-400">
            Match a link by its last four characters. Cancel it to prevent anyone from accepting.
          </p>
          <ul className="mt-2 divide-y divide-(--border)">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2 text-sm">
                    <span className="truncate font-medium">{invite.label}</span>
                    <span className="font-mono text-xs text-neutral-400">…{invite.suffix}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-neutral-400">
                    Expires{" "}
                    <time dateTime={invite.expiresAt.toISOString()}>
                      {invite.expiresAt.toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        timeZone: "UTC",
                      })}
                    </time>
                  </p>
                </div>
                <DisconnectButton
                  accountId={userId}
                  targetId={invite.id}
                  kind="invite"
                  label={invite.suffix}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function FriendCard({
  friend,
  userId,
  screens,
}: {
  friend: Friend;
  userId: string;
  screens: { kind: ScreenKind; count: number }[];
}) {
  const name = friend.name ?? "SongRanker user";
  const lists = [
    ...friend.lists.map((list) => ({
      ...list,
      href: rankingPath(friend.id, list.key),
      unit: "song",
    })),
    ...screens.map(({ kind, count }) => ({
      key: kind,
      count,
      label: kind === "shows" ? "TV shows" : "Movies",
      href: `/friends/${encodeURIComponent(friend.id)}/${kind}`,
      pictureUrl: null,
      unit: kind === "shows" ? "show" : "movie",
    })),
  ];
  return (
    <li className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface)">
      <div className="flex items-center gap-3 p-4 sm:px-5">
        {friend.image ? (
          <Image
            src={friend.image}
            alt=""
            className="rounded-full"
            width={40}
            height={40}
            unoptimized
          />
        ) : (
          <div
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--surface-2) font-semibold"
          >
            {name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{name}</h2>
        <DisconnectButton accountId={userId} targetId={friend.id} kind="friend" label={name} />
      </div>

      {lists.length ? (
        <ul className="divide-y divide-(--border) border-t border-(--border)">
          {lists.map((list) => (
            <li key={list.key}>
              <Link
                href={list.href}
                prefetch={false}
                className="group flex items-center gap-3 px-4 py-3.5 hover:bg-(--surface-2) sm:px-5"
              >
                <div className="flex w-10 shrink-0 justify-center">
                  <ListAvatar
                    pictures={list.pictureUrl ? [list.pictureUrl] : []}
                    label={list.label}
                    collage={list.key === "all"}
                  />
                </div>
                <span className="flex-1 truncate text-sm font-medium">{list.label}</span>
                <span className="text-xs text-neutral-400">
                  {list.count} {list.unit}
                  {list.count === 1 ? "" : "s"}
                </span>
                <span className="text-(--muted) group-hover:text-(--accent-soft)">
                  <SocialIcon name="arrow" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-4 text-sm text-neutral-400 sm:px-5">No rankings yet.</p>
      )}
    </li>
  );
}
