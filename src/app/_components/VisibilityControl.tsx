"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { profilePath } from "@/lib/friends/links";
import { changeVisibilityAction } from "@/lib/friends/profile-actions";
import type { Audience, VisibilityScope } from "@/lib/friends/visibility";
import { SocialIcon } from "./SocialIcon";

type Props = {
  accountId: string;
  scope: VisibilityScope;
  audience: Audience;
  profile?: Audience;
  ifPublished?: Audience;
  compact?: boolean;
};

export function VisibilityControl({ accountId, scope, audience, profile, ifPublished, compact }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const isProfile = scope === "profile";
  const subject = isProfile ? "profile" : "list";
  const locked = !isProfile && profile === "private";
  const label = audience === "public" ? "Public" : audience === "private" ? "Private" : "Unlisted";

  function change(makePublic: boolean) {
    setError("");
    start(async () => {
      try {
        const result = await changeVisibilityAction(accountId, scope, makePublic);
        if ("error" in result) setError(result.error);
        else dialog.current?.close();
      } catch {
        setError("Couldn’t save. Refresh to check your visibility.");
      }
    });
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`This ${subject} is ${label.toLowerCase()}. Change visibility`}
        title={`Change ${subject} visibility`}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-(--border) bg-(--surface) font-medium whitespace-nowrap text-neutral-300 hover:border-neutral-500 hover:text-white ${compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-sm"}`}
        onClick={() => { setError(""); dialog.current?.showModal(); }}
      >
        <SocialIcon name={audience === "public" ? "globe" : audience === "private" ? "lock" : "invite"} size={15} />
        {label}
        <svg aria-hidden width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="m1 1 4 4 4-4" stroke="currentColor" strokeWidth="1.5" /></svg>
      </button>
      <dialog ref={dialog} aria-labelledby={id}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-(--border) bg-(--surface) p-0 text-left text-foreground shadow-xl backdrop:bg-black/75"
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      >
        <div className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id={id} className="text-xl font-bold tracking-tight">Who can see your {subject}?</h2>
            <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="rounded-full p-2 hover:bg-white/10"><SocialIcon name="close" /></button>
          </div>
          {locked ? (
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-neutral-300">
              <p>Only you. Your private profile hides every list. If you make your profile public, this list will {ifPublished ? `be ${ifPublished}` : "stay private"}.</p>
              {ifPublished && (
                <button type="button" disabled={pending} onClick={() => change(false)}
                  className="block rounded-xl border border-(--border) px-3 py-2 font-semibold text-white hover:bg-white/5">
                  Keep this list private
                </button>
              )}
              <Link href={profilePath(accountId)} className="inline-block font-semibold text-(--accent-soft)">Manage profile →</Link>
            </div>
          ) : (
            <>
              {audience === "unlisted" && (
                <p className="mt-2 text-sm text-neutral-300">
                  This {subject} is unlisted. Friends {isProfile ? "and anyone with an active profile link" : "and anyone with the link"} can see it. Choose a new setting below to change that.
                </p>
              )}
              {([true, false] as const).map((open) => {
                const active = audience === (open ? "public" : "private");
                return (
                  <button key={String(open)} type="button" disabled={pending || active} aria-pressed={active}
                    onClick={() => change(open)}
                    className={`mt-3 flex w-full items-start gap-3 rounded-xl border px-3 py-3.5 text-left text-sm ${active ? "border-(--accent-soft) bg-(--accent)/5" : "border-(--border) hover:bg-white/5"}`}
                  >
                    <span className="mt-0.5"><SocialIcon name={open ? "globe" : "lock"} /></span>
                    <span className="flex-1">
                      <span className="block font-semibold">{open ? "Public" : "Private"}</span>
                      <span className="mt-0.5 block leading-5 text-neutral-400">
                        {open ? isProfile
                          ? "Anyone can find your name, photo, bio and public lists in search. This restores each list’s own visibility setting."
                          : "Anyone can find your name, ranking and tiers in search, including future updates."
                          : isProfile
                            ? "Only you can see your profile and lists. Profile links and pending list invites are revoked."
                            : "Only you can see this list. Friends lose access and existing links stop working."}
                      </span>
                    </span>
                    {active && <span className="text-(--accent-soft)"><SocialIcon name="check" /></span>}
                  </button>
                );
              })}
              <p role="status" className="mt-3 text-xs leading-relaxed text-neutral-400">
                {pending ? "Saving…" : "Saved songs and Goodreads stars are always private."}
              </p>
            </>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-(--accent-soft)">{error}</p>}
        </div>
      </dialog>
    </>
  );
}
