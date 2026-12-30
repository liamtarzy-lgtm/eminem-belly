"use client";

import { track } from "@/lib/analytics";
import { VisibleSocial } from "@/app/_components/VisibleSocial";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { createMatchup } from "@/lib/matchups/actions";
import { matchupLabels, type MatchupKind } from "@/lib/matchups/types";
import { SocialIcon } from "./SocialIcon";

type Side = { id: number | string; title: string; subtitle?: string | null };
type Props = {
  accountId: string | null;
  kind: MatchupKind;
  left: Side;
  right: Side;
  disabled?: boolean;
  existingToken?: string;
  source?: "matchup" | "challenge_back" | "reshare";
};
type LinkState = { url: string; canShare: boolean } | { signIn: string } | { error: string };

export function SendMatchup(props: Props) {
  // Ranking dialogs stay mounted as the pair changes. Never reuse another pair’s link.
  const key = [props.accountId, props.kind, props.left.id, props.right.id, props.existingToken];
  return <MatchupLink key={JSON.stringify(key)} {...props} />;
}

function MatchupLink({ accountId, kind, left, right, disabled, existingToken, source = "matchup" }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [link, setLink] = useState<LinkState | null>(null);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [leftLabel, rightLabel] = matchupLabels(left, right);

  // Prepare on open so the clipboard and native share sheet get a fresh tap.
  async function prepare() {
    if (busy || (link && "url" in link)) return;
    setBusy(true);
    setLink(null);
    try {
      const ids = { kind, left: String(left.id), right: String(right.id) };
      if (!accountId) {
        const from = `/matchup/new?${new URLSearchParams(ids)}`;
        setLink({ signIn: `/sign-in?from=${encodeURIComponent(from)}` });
        return;
      }
      const result = existingToken
        ? { path: `/matchup/${existingToken}` }
        : await createMatchup(accountId, kind, ids.left, ids.right);
      if ("error" in result) {
        track("share_failed", { source, kind });
        setLink(result);
      } else {
        setLink({ url: window.location.origin + result.path, canShare: typeof navigator.share === "function" });
      }
    } catch {
      track("share_failed", { source, kind });
      setLink({ error: "Couldn’t create a link. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function send(method: "copy" | "share") {
    if (!link || !("url" in link) || busy) return;
    setBusy(true);
    setFeedback("");
    try {
      if (method === "copy") {
        await navigator.clipboard.writeText(link.url);
        setFeedback("Link copied.");
      } else {
        await navigator.share({
          title: "SongRanker matchup",
          text: `Which would you pick, ${leftLabel} or ${rightLabel}?`,
          url: link.url,
        });
        setFeedback("Matchup shared.");
      }
      track("share_completed", { kind, source, method });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      track("share_failed", { kind, source, method });
      setFeedback(method === "copy" ? "Select and copy the link above." : "Couldn’t share. Copy the link instead.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          setFeedback("");
          dialog.current?.showModal();
          track("share_opened", { kind, source });
          void prepare();
        }}
        className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-(--border) bg-(--surface) px-3 text-xs font-semibold text-foreground hover:border-(--accent-soft) disabled:opacity-60 sm:px-5 sm:text-sm"
      >
        {!disabled && <VisibleSocial name="matchup_offered" kind={kind} source={source} />}
        <SocialIcon name="share" size={16} /> Send matchup
      </button>
      <dialog
        ref={dialog}
        data-song-dialog
        aria-labelledby={heading}
        onCancel={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-0 text-left text-sm text-foreground shadow-2xl backdrop:bg-black/75"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 id={heading} className="text-xl font-bold tracking-tight">Send matchup</h2>
            <button
              type="button"
              aria-label="Close sharing"
              onClick={() => dialog.current?.close()}
              className="-mr-1 rounded-full p-2 text-neutral-400 hover:bg-(--surface-2) hover:text-foreground"
            >
              <SocialIcon name="close" />
            </button>
          </div>
          <div className="my-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl bg-background p-4 text-center font-semibold wrap-anywhere">
            <span>{leftLabel}</span>
            <span className="text-xs font-bold text-(--accent-soft)">VS</span>
            <span>{rightLabel}</span>
          </div>
          <p className="text-neutral-300">
            Anyone with the link can see your name and these two choices.
            They can pick before signing in to send their answer, and you’ll get a notification in Friends.
          </p>
          {!link ? (
            <p role="status" className="mt-4">Creating link…</p>
          ) : "signIn" in link ? (
            <Link href={link.signIn} className="mt-4 block rounded-lg bg-(--accent) p-3 text-center font-semibold text-white hover:bg-(--accent-soft)">
              Sign in to send this matchup
            </Link>
          ) : "error" in link ? (
            <div className="mt-4">
              <p role="alert">{link.error}</p>
              <button type="button" onClick={prepare} className="mt-1 py-1 font-semibold text-(--accent-soft) hover:underline">
                Try again
              </button>
            </div>
          ) : (
            <>
              <input
                aria-label="Matchup link"
                readOnly
                value={link.url}
                onFocus={(event) => event.currentTarget.select()}
                onClick={(event) => event.currentTarget.select()}
                className="mt-4 w-full rounded-lg border border-(--border) bg-background px-3 py-2 text-neutral-300"
              />
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={busy} onClick={() => send("copy")}
                  className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground px-3 font-semibold text-background hover:bg-white/85 disabled:opacity-60">
                  <SocialIcon name="copy" size={16} /> Copy link
                </button>
                {link.canShare && (
                  <button type="button" disabled={busy} onClick={() => send("share")}
                    className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-(--border) bg-(--surface-2) px-3 font-semibold hover:border-(--muted) disabled:opacity-60">
                    <SocialIcon name="share" size={16} /> Share
                  </button>
                )}
              </div>
              <p role="status" className="mt-2 min-h-5 text-neutral-300">{feedback}</p>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
