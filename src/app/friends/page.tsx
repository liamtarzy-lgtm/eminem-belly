import { VisibleSocial } from "@/app/_components/VisibleSocial";
import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getPendingInvites } from "@/lib/friends/data";
import { profilePath, tasteCardPath } from "@/lib/friends/links";
import { getFriendSummaries, getOwnerTasteProgress } from "@/lib/friends/profile";
import { tasteCardHint } from "@/lib/friends/overall-unlock";
import { getFriendRequests, type PendingRequest } from "@/lib/friends/requests";
import { visibleToFriends } from "@/lib/friends/visibility";
import { getMatchupNotifications } from "@/lib/matchups/data";
import { getCurrentListKey, getListInfo, parseListKey } from "@/lib/lists";
import { screenNoun } from "@/lib/screen/types";
import { requireAccountId } from "@/lib/session";
import { ShareLinkButton } from "../_components/ShareLinkButton";
import { SocialIcon } from "../_components/SocialIcon";
import { DisconnectButton } from "./DisconnectButton";
import { MarkMatchupsRead } from "./MarkMatchupsRead";
import { PeopleSearch } from "./PeopleSearch";
import { FriendAvatar, PersonRow } from "./Person";
import { RequestButtons } from "./RequestButtons";

export const metadata: Metadata = {
  title: "Friends",
  robots: { index: false, follow: false },
};

// Prefer the selected music list, then another ranked artist, then the
// largest list of movies, TV shows or books.
async function inviteList(userId: string) {
  const { rankings } = schema;
  const key = await getCurrentListKey();
  const row = await db
    .select({ key: rankings.listKey })
    .from(rankings)
    .where(and(eq(rankings.userId, userId), visibleToFriends(userId, rankings.listKey)))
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
    .where(and(eq(screen.userId, userId), visibleToFriends(userId, screen.kind)))
    .groupBy(screen.kind)
    .orderBy(desc(count()), screen.kind)
    .limit(1)
    .get();
  return fallback ? { key: fallback.kind, label: screenNoun(fallback.kind) } : null;
}

export default async function FriendsPage() {
  const userId = await requireAccountId("/friends");
  const [friends, invites, list, requests, replies, progress] = await Promise.all([
    getFriendSummaries(userId),
    getPendingInvites(userId),
    inviteList(userId),
    getFriendRequests(userId),
    getMatchupNotifications(userId),
    getOwnerTasteProgress(userId).catch(() => null),
  ]);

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
          Compare lists with friends. Private profiles, private lists, saved songs and Goodreads ratings stay hidden.
        </p>
      </header>

      <Link href={tasteCardPath(userId)} prefetch={false}
        className="flex items-center gap-3 rounded-2xl border border-[#ffe681]/25 bg-[#ffe681]/5 px-4 py-3 text-[#ffe681] hover:bg-[#ffe681]/10">
        <span className="grid size-9 shrink-0 -rotate-6 place-items-center rounded-xl bg-[#ffe681] text-lg text-[#281535]" aria-hidden="true">
          {progress && !progress.unlocked ? <SocialIcon name="lock" /> : "✦"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold tracking-tight">Your overall taste card</span>
          <span className="mt-0.5 block text-sm text-pretty text-neutral-300 wrap-anywhere">
            {progress ? tasteCardHint(progress) : "View your card and progress on your profile."}
          </span>
        </span>
        <SocialIcon name="arrow" />
      </Link>

      <PeopleSearch key={userId} accountId={userId}>
        <MatchupAnswers accountId={userId} replies={replies} />
        <Requests accountId={userId} status="incoming" people={requests.incoming} />
        <section>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Your friends ({friends.length})</h2>
            <Link
              href={profilePath(userId)}
              prefetch={false}
              className="inline-flex items-center gap-1 py-1.5 text-sm font-medium text-(--accent-soft) hover:underline"
            >
              Your profile <SocialIcon name="arrow" size={16} />
            </Link>
          </div>
          {friends.length > 0 && (
            <ul className="mt-2 divide-y divide-(--border) overflow-hidden rounded-2xl border border-(--border) bg-(--surface)">
              {friends.map((friend) => friend.private ? (
                <li key={friend.id} id={`friend-${friend.id}`} className="flex items-center gap-3 p-4 sm:px-5">
                  <FriendAvatar name={friend.name} image={null} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{friend.name}</span>
                    <span className="text-[13px] text-neutral-400">Private profile</span>
                  </span>
                  <DisconnectButton accountId={userId} targetId={friend.id} label={friend.name} kind="friend" />
                </li>
              ) : (
                <li key={friend.id} id={`friend-${friend.id}`} className="scroll-mt-36 md:scroll-mt-24">
                  <Link
                    href={profilePath(friend.id)}
                    prefetch={false}
                    className="group flex items-center gap-3 p-4 hover:bg-(--surface-2) focus-visible:outline-offset-[-2px] sm:px-5"
                  >
                    <FriendAvatar name={friend.name} image={friend.image} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{friend.name}</span>
                      <span className="block text-[13px] text-neutral-400">
                        {friend.listCount
                          ? `${friend.listCount} ${friend.listCount === 1 ? "list" : "lists"}`
                          : "No shared lists"}
                        {friend.commonArtists > 0 &&
                          ` · ${friend.commonArtists} ${friend.commonArtists === 1 ? "artist" : "artists"} in common`}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 text-sm font-medium text-neutral-400 group-hover:text-(--accent-soft)">
                      <span className="max-sm:sr-only">View profile</span>
                      <SocialIcon name="arrow" size={18} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <Requests accountId={userId} status="outgoing" people={requests.outgoing} />
        {!friends.length && !requests.incoming.length && !requests.outgoing.length && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-(--border) bg-(--surface) px-6 py-10 text-center">
            <div className="rounded-full bg-(--accent)/15 p-3 text-(--accent-soft)">
              <SocialIcon name="invite" size={26} />
            </div>
            <h2 className="text-lg font-semibold">Add your first friend</h2>
            <p className="max-w-sm text-sm leading-relaxed text-neutral-400">
              Search by name to send a friend request. Once they accept, you’ll see their shared lists here.
              {list && " You can also invite someone with a link to your list."}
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

function MatchupAnswers({ accountId, replies }: {
  accountId: string;
  replies: Awaited<ReturnType<typeof getMatchupNotifications>>;
}) {
  if (!replies.length) return null;
  const unread = replies.filter((reply) => reply.unread).map((reply) => reply.id);
  return (
    <section aria-labelledby="matchup-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="matchup-heading" className="font-semibold">Matchup answers</h2>
        {unread.length > 0 && <MarkMatchupsRead accountId={accountId} ids={unread} />}
      </div>
      <ul className="mt-2 max-h-80 divide-y divide-(--border) overflow-y-auto rounded-2xl border border-(--border) bg-(--surface)">
        {replies.map(({ id, token, kind, name, left, right, choice, unread, answeredAt }) => (
          <li key={id}>
            <Link
              href={`/matchup/${token}`}
              prefetch={false}
              className="group flex items-center gap-3 p-4 text-sm hover:bg-(--surface-2) focus-visible:outline-offset-[-2px] sm:px-5"
            >
              <VisibleSocial name={unread ? "matchup_reply_viewed" : "matchup_reply_revisited"} replyId={id} kind={kind} source="friends" />
              <span className={`size-2 shrink-0 rounded-full ${unread ? "bg-(--accent-soft)" : ""}`}>
                {unread && <span className="sr-only">Unread. </span>}
              </span>
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="font-semibold">{name}</span> answered the matchup you sent them.
                <span className="mt-1 block text-neutral-400">
                  {choice === "tie" ? <>Called a tie between {left} and {right}</> : (
                    <>Picked <strong className="font-medium text-foreground">{choice === "left" ? left : right}</strong> over {choice === "left" ? right : left}</>
                  )}
                </span>
              </span>
              <time className="shrink-0 text-xs text-neutral-400" dateTime={answeredAt.toISOString()}>
                {answeredAt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}
              </time>
              <span className="hidden text-neutral-400 group-hover:text-(--accent-soft) sm:inline">
                <SocialIcon name="arrow" size={16} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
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
