import { ListOpen } from "./ListOpen";
import { isScreenKind } from "@/lib/screen/types";
import Link from "next/link";
import { getInviteStatus } from "@/lib/friends/data";
import { readInvite } from "@/lib/friends/invitation";
import { profilePath } from "@/lib/friends/links";
import { getRequestState } from "@/lib/friends/requests";
import { getViewer } from "@/lib/session";
import { SignInButton } from "../../_components/SignInButton";
import { SocialIcon } from "../../_components/SocialIcon";
import { RequestButtons } from "../../friends/RequestButtons";
import { AcceptRequest } from "./AcceptRequest";
import { OpenInvite } from "./OpenInvite";

export async function FriendRequest({
  senderId,
  name,
  listKey,
  view,
  sharedLink,
  requestRef,
  publicHref,
  requestHref,
}: {
  senderId: string;
  name: string;
  listKey: string;
  view: "list" | "tiers";
  sharedLink: boolean;
  requestRef: string | null;
  publicHref: string;
  requestHref: string;
}) {
  if (senderId.startsWith("guest_")) return null;
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  if (accountId === senderId) {
    return requestRef ? (
      <p className="mb-5 text-center text-sm text-neutral-400">
        This is your invite.{" "}
        <Link className="text-(--accent-soft) hover:underline" href="/friends">
          Manage invites →
        </Link>
      </p>
    ) : null;
  }

  const ticket = requestRef && (await readInvite(requestRef));
  const [relationship, invite] = await Promise.all([
    accountId ? getRequestState(accountId, senderId) : null,
    ticket ? getInviteStatus(ticket, senderId, listKey, accountId) : null,
  ]);
  const friends = relationship?.status === "friends" || invite === "friends";
  const opening = requestRef && invite === "unclaimed" && (
    <OpenInvite
      key={`${requestRef}-${accountId}`}
      accountId={accountId}
      senderId={senderId}
      listKey={listKey}
      requestRef={requestRef}
      silent={friends}
    />
  );

  // Keep the impression mounted when reserving an invite refreshes its banner.
  const withView = (prompt: React.ReactNode) => (
    <>
      <ListOpen
        key={senderId + "/" + listKey + "/" + view} friends={friends}
        kind={isScreenKind(listKey) ? listKey : "songs"}
        source={requestRef ? "invite" : sharedLink ? "public" : "shared"} view={view}
      />
      {prompt}
    </>
  );

  // A new link sent to an existing friend is consumed silently. Never
  // prompt them to connect again, even if the original invite expired.
  if (friends) {
    return withView(
      <div className="mb-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
        {opening}
        <span className="inline-flex items-center gap-1.5 font-medium">
          <SocialIcon name="check" size={16} /> You’re friends
        </span>
        <Link href={profilePath(senderId)} prefetch={false} className="font-medium text-(--accent-soft) hover:underline">
          View profile →
        </Link>
      </div>
    );
  }
  if (opening) return withView(opening);

  // Until sign-in we can't tell whether the viewer is already a friend.
  // Only describe a pending invitation after checking their account.
  if (!accountId || !relationship) {
    return withView(
      <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--border) bg-(--surface) p-4 text-sm">
        <div className="min-w-40 flex-1 wrap-anywhere">
          <h2 className="font-semibold">List by {name}</h2>
          <p className="mt-0.5 text-neutral-400">
            Sign in to add friends and save your rankings.
            {invite === "available" && " Continue in this browser."}
          </p>
        </div>
        <div>
          <SignInButton
            next={invite === "available" ? requestHref : publicHref}
            label="Sign in with Google"
            primary
          />
        </div>
      </section>
    );
  }

  if (invite !== "available" || !requestRef) {
    const incoming = relationship?.status === "incoming";
    const outgoing = relationship?.status === "outgoing";
    return withView(
      <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--border) bg-(--surface) p-4">
        <div className="min-w-40 flex-1 text-sm wrap-anywhere">
          <h2 className="font-semibold">
            {incoming ? `${name} sent you a friend request` : `List by ${name}`}
          </h2>
          <p className="mt-0.5 text-neutral-400">
            {incoming
              ? "Friends can compare public and unlisted rankings."
              : outgoing
                ? "Waiting for approval."
                : invite === "expired"
                  ? "This invite expired. You can send a new request."
                  : "Add a friend to compare rankings."}
          </p>
        </div>
        <RequestButtons
          accountId={accountId}
          target={{ userId: senderId }}
          name={name}
          status={relationship.status}
          requestId={relationship.requestId}
        />
      </section>
    );
  }

  return withView(
    <section className="mb-6 rounded-2xl border border-(--border) bg-(--surface) p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="rounded-full bg-(--accent)/15 p-2.5 text-(--accent-soft)">
          <SocialIcon name="invite" size={20} />
        </span>
        <h2 className="font-semibold wrap-anywhere">{name} sent you a friend request</h2>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-neutral-400">
        Friends can compare public and unlisted rankings. Saved songs and Goodreads ratings stay private.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <AcceptRequest
          accountId={accountId}
          senderId={senderId}
          listKey={listKey}
          requestRef={requestRef}
          publicHref={publicHref}
        />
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
