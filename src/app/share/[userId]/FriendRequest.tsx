import Link from "next/link";
import { areFriends, getInviteStatus } from "@/lib/friends/data";
import { readInvite } from "@/lib/friends/invitation";
import { getViewer } from "@/lib/session";
import { SignInButton } from "../../_components/SignInButton";
import { SocialIcon } from "../../_components/SocialIcon";
import { AcceptRequest } from "./AcceptRequest";

export async function FriendRequest({
  senderId,
  name,
  listKey,
  requestRef,
  publicHref,
  requestHref,
}: {
  senderId: string;
  name: string;
  listKey: string;
  requestRef: string | null;
  publicHref: string;
  requestHref: string;
}) {
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  const token = requestRef && (await readInvite(requestRef));
  const status = token
    ? await getInviteStatus(token, senderId, listKey, accountId)
    : accountId && accountId !== senderId && (await areFriends(accountId, senderId))
      ? "friends"
      : null;

  if (status === "friends") {
    return (
      <div className="mb-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <SocialIcon name="check" size={16} /> You’re friends
        </span>
        <Link href="/friends" className="font-medium text-(--accent-soft) hover:underline">
          View friends →
        </Link>
      </div>
    );
  }
  if (!requestRef) return null;

  if (status === "self") {
    return (
      <p className="mb-5 text-center text-sm text-neutral-400">
        This is your invite.{" "}
        <Link className="text-(--accent-soft) hover:underline" href="/friends">
          Manage invites →
        </Link>
      </p>
    );
  }

  if (status !== "available") {
    return (
      <p className="mb-5 text-center text-sm text-neutral-400">
        {status === "expired"
          ? "This friend invite expired."
          : status === "used"
            ? "This friend invite has already been used."
            : "This friend invite is unavailable."}{" "}
        You can still view the ranking.
      </p>
    );
  }

  return (
    <section className="mb-6 rounded-2xl border border-(--border) bg-(--surface) p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="rounded-full bg-(--accent)/15 p-2.5 text-(--accent-soft)">
          <SocialIcon name="invite" size={20} />
        </span>
        <h2 className="font-semibold wrap-anywhere">{name} sent you a friend request</h2>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-neutral-400">
        Friends can see each other’s name, photo and all current and future rankings.
        Saved songs stay private.
        {!accountId && " You decide whether to accept after signing in."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {accountId ? (
          <AcceptRequest
            accountId={accountId}
            senderId={senderId}
            listKey={listKey}
            requestRef={requestRef}
            publicHref={publicHref}
          />
        ) : (
          <div className="text-sm">
            <SignInButton next={requestHref} label="Sign in with Google" primary />
          </div>
        )}
        <Link
          href={publicHref}
          replace
          scroll={false}
          className="py-2 text-sm font-medium text-neutral-400 hover:text-foreground"
        >
          Not now
        </Link>
      </div>
    </section>
  );
}
