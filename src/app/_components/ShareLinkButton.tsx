"use client";

import { track } from "@/lib/analytics";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { createInviteAction } from "@/lib/friends/actions";
import { rankingPath } from "@/lib/friends/links";
import { isScreenKind, screenPath } from "@/lib/screen/types";
import { SocialIcon } from "./SocialIcon";

type Kind = "public" | "invite";
type Feedback = { kind: Kind; message: string; url?: string; done?: boolean };

export function ShareLinkButton({
  userId,
  listKey,
  isDefault = false,
  sharePath,
  label,
  fromFriends = false,
}: {
  userId: string;
  listKey: string;
  isDefault?: boolean;
  sharePath?: string;
  label: string;
  fromFriends?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [canShare, setCanShare] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [busy, setBusy] = useState<Kind | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const screen = isScreenKind(listKey);
  const media = screen ? listKey : "songs";
  const publicPath = screen ? sharePath : rankingPath(userId, isDefault ? undefined : listKey);

  async function send(kind: Kind, method: "copy" | "share") {
    const inviting = kind === "invite";
    if (!inviting && !publicPath) return;
    // Distinguish copied public links from search and in-app list navigation.
    // A constant marker keeps the link reusable and anonymous.
    let url = inviteUrl;
    if (!inviting && publicPath) {
      const shared = new URL(publicPath, window.location.origin);
      shared.searchParams.set("via", "share");
      url = shared.href;
    }
    setBusy(kind);
    setFeedback(null);
    try {
      // Create only on an explicit invite action. A blocked clipboard, a
      // cancelled share sheet or a retry must not create extra live links.
      if (!url) {
        const path = await createInviteAction(userId, listKey);
        if (!path) {
          track("share_failed", { kind: media, source: kind, method });
          setFeedback({ kind, message: "Your account changed. Refresh the page and try again." });
          return;
        }
        url = window.location.origin + path;
        setInviteUrl(url);
        if (!dialog.current?.open) return;
      }
      if (method === "share") {
        await navigator.share({
          title: `My ${label} ranking`,
          text: inviting
            ? `What do you think of my ${label} ranking? Add me as a friend on SongRanker.`
            : `What do you think of my ${label} ranking?`,
          url,
        });
        if (inviting) setFeedback({ kind, message: "Invite shared.", done: true });
      } else {
        await navigator.clipboard.writeText(url);
        setFeedback({
          kind,
          message: inviting ? "Invite copied. Send it to one person." : "Public link copied.",
          done: true,
        });
      }
      track("share_completed", { kind: media, source: kind, method });
      if (inviting) setInviteUrl("");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      track("share_failed", { kind: media, source: kind, method });
      // Some mobile browsers require a fresh tap after the network round trip.
      const message =
        method === "share" ? "Tap Share again or copy this link." : "Select and copy the link below.";
      setFeedback(
        url ? { kind, message, url } : { kind, message: "Couldn’t create an invite. Try again." },
      );
    } finally {
      setBusy(null);
    }
  }

  function actions(kind: Kind) {
    const inviting = kind === "invite";
    const note = feedback?.kind === kind ? feedback : null;
    if (inviting && note?.done) {
      return (
        <div className="mt-3 flex flex-col items-start gap-1 text-sm">
          <p role="status" className="flex items-center gap-2 font-medium">
            <SocialIcon name="check" size={16} /> {note.message}
          </p>
          <button
            type="button"
            className="py-1 font-medium text-(--accent-soft) hover:underline"
            onClick={() => setFeedback(null)}
          >
            Invite another friend
          </button>
        </div>
      );
    }
    return (
      <>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => send(kind, "copy")}
            className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground px-3 text-sm font-semibold text-background hover:bg-white/85 disabled:opacity-60"
          >
            <SocialIcon name={note?.done ? "check" : "copy"} size={16} />
            {busy === kind ? "Preparing…" : inviting ? "Copy invite" : "Copy link"}
          </button>
          {canShare && (
            <button
              type="button"
              aria-label={inviting ? "Share invite" : "Share public link"}
              disabled={!!busy}
              onClick={() => send(kind, "share")}
              className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-(--border) bg-(--surface-2) px-3 text-sm font-semibold hover:border-(--muted) disabled:opacity-60"
            >
              <SocialIcon name="share" size={16} /> Share
            </button>
          )}
        </div>
        <div role="status" className="text-sm">
          {note && <p className="mt-2">{note.message}</p>}
          {note?.url && (
            <input
              readOnly
              aria-label={inviting ? "Friend invite link" : "Public link"}
              className="mt-2 w-full rounded-md border border-(--border) bg-background p-2"
              value={note.url}
              onFocus={(event) => event.target.select()}
              onClick={(event) => event.currentTarget.select()}
            />
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={!!busy}
        onClick={() => {
          setCanShare(typeof navigator.share === "function");
          setInviteUrl("");
          setFeedback(null);
          dialog.current?.showModal();
          track("share_opened", { kind: media, source: fromFriends ? "friends" : "list" });
        }}
        className="flex shrink-0 items-center gap-2 rounded-full border border-(--border) bg-(--surface) px-3 py-2 text-sm font-semibold hover:border-(--accent-soft)"
      >
        <SocialIcon name={fromFriends ? "invite" : "share"} size={16} />
        {fromFriends ? "Invite a friend" : <span className={screen ? "" : "max-sm:sr-only"}>Share list</span>}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-(--border) bg-(--surface) p-0 text-foreground shadow-2xl backdrop:bg-black/75"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-xl font-bold tracking-tight wrap-anywhere">
              Share your {label} ranking
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
              className="-mt-1 -mr-1 rounded-full p-2 text-(--muted) hover:bg-(--surface-2) hover:text-foreground"
            >
              <SocialIcon name="close" />
            </button>
          </div>
          <p className="mt-1 text-sm text-neutral-400">
            Anyone with {fromFriends ? "this" : "either"} link can see your name and{" "}
            {listKey === "books"
              ? "full book ranking and tiers, including future updates. Your Goodreads ratings stay private."
              : screen ? `full ${label} ranking and tiers across all genres, including future updates.` : "full ranking and tiers."}
          </p>
          {!fromFriends && publicPath && (
            <section className="my-5">
              <h3 className="flex items-center gap-2 font-semibold">
                <SocialIcon name="globe" /> Public link
              </h3>
              <p className="mt-1 text-sm text-neutral-400">
                Share anywhere. People can ask to be friends. You decide who to accept.
              </p>
              {actions("public")}
            </section>
          )}
          <section className={fromFriends ? "mt-5" : "border-t border-(--border) pt-5"}>
            <h3 className="flex items-center gap-2 font-semibold">
              <span className="text-(--accent-soft)">
                <SocialIcon name="invite" />
              </span>
              Friend invite
            </h3>
            <p className="mt-1 text-sm text-neutral-400">
              Send privately to one person. Only the first browser to open the list can accept.
              Friends can compare public and unlisted rankings. Private lists stay hidden.
            </p>
            {actions("invite")}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-1 text-xs text-neutral-400">
              <span>One use · Expires in 7 days</span>
              <Link
                href={fromFriends ? (screen ? screenPath(listKey, null, "list") : "/list") : "/friends"}
                onClick={() => dialog.current?.close()}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {fromFriends ? "Your list" : "Manage invites"}
              </Link>
            </div>
          </section>
        </div>
      </dialog>
    </>
  );
}
