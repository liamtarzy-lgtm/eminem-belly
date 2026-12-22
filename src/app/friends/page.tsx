import type { Metadata } from "next";
import Link from "next/link";
import { count, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getFriends, getPendingInvites, type Friend } from "@/lib/friends/data";
import { rankingPath } from "@/lib/friends/links";
import { getFriendRequests, type PendingRequest } from "@/lib/friends/requests";
import { getCurrentListKey, getListInfo, parseListKey } from "@/lib/lists";
import { requireAccountId } from "@/lib/session";
import type { ScreenKind } from "@/lib/screen/types";
import { ListAvatar } from "../_components/ListAvatar";
import { ShareLinkButton } from "../_components/ShareLinkButton";
import { SocialIcon } from "../_components/SocialIcon";
import { DisconnectButton } from "./DisconnectButton";
import { PeopleSearch } from "./PeopleSearch";
import { FriendAvatar, PersonRow } from "./Person";
import { RequestButtons } from "./RequestButtons";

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
  const [friends, invites, list, requests] = await Promise.all([
    getFriends(userId),
    getPendingInvites(userId),
    inviteList(userId),
    getFriendRequests(userId),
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
        <p className="mt-2 text-sm leading-relaxed text-neutral-400">
          Friends can see all your current and future rankings. Saved songs stay private.
        </p>
      </header>

      <PeopleSearch key={userId} accountId={userId}>
        <Requests accountId={userId} status="incoming" people={requests.incoming} />
        {friends.length > 0 && (
          <section>
            <h2 className="mb-3 font-semibold">Your friends ({friends.length})</h2>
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
          </section>
        )}
        <Requests accountId={userId} status="outgoing" people={requests.outgoing} />
        {!friends.length && !requests.incoming.length && !requests.outgoing.length && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-(--border) bg-(--surface) px-6 py-10 text-center">
            <div className="rounded-full bg-(--accent)/15 p-3 text-(--accent-soft)">
              <SocialIcon name="invite" size={26} />
            </div>
            <h2 className="text-lg font-semibold">Add your first friend</h2>
            <p className="max-w-sm text-sm leading-relaxed text-neutral-400">
              Search by name to send a friend request. Once they accept, you’ll find their
              rankings here.
              {list ? (
                " You can also invite someone with a link to your list."
              ) : (
                <>
                  {" "}To send an invite link,{" "}
                  <Link href="/" className="text-(--accent-soft) hover:underline">
                    start a ranking
                  </Link>{" "}
                  first.
                </>
              )}
            </p>
          </div>
        )}

        {invites.length > 0 && (
          <section>
            <h2 className="font-semibold">Pending invite links ({invites.length})</h2>
            <p className="mt-1 text-sm text-neutral-400">
              Each invite works only in the browser that opened it first. You can cancel it
              until your friend accepts.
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
                      {invite.opened ? "Opened" : "Unopened"} · Expires{" "}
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
      </PeopleSearch>
    </div>
  );
}

function Requests({
  accountId,
  people,
  status,
}: {
  accountId: string;
  people: PendingRequest[];
  status: "incoming" | "outgoing";
}) {
  if (!people.length) return null;
  return (
    <section>
      <h2 className="font-semibold">
        {status === "incoming" ? "Friend requests" : "Sent requests"} ({people.length})
      </h2>
      <ul className="mt-1 divide-y divide-(--border)">
        {people.map((person) => (
          <PersonRow key={person.id} person={person}>
            <RequestButtons
              accountId={accountId}
              name={person.name}
              requestId={person.id}
              status={status}
            />
          </PersonRow>
        ))}
      </ul>
    </section>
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
    <li
      id={`friend-${friend.id}`}
      className="scroll-mt-36 overflow-hidden rounded-2xl border border-(--border) bg-(--surface) target:border-(--accent-soft) md:scroll-mt-24"
    >
      <div className="flex items-center gap-3 p-4 sm:px-5">
        <FriendAvatar name={name} image={friend.image} />
        <h3 className="min-w-0 flex-1 truncate text-lg font-semibold">{name}</h3>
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
