"use client";

import { useRef, useState } from "react";
import { shareProfileAction } from "@/lib/friends/profile-actions";
import { sharedProfilePath } from "@/lib/friends/links";
import { SocialIcon } from "../../_components/SocialIcon";

export function ShareProfile({ accountId, token }: { accountId: string; token: string | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [message, setMessage] = useState("");
  const [fallback, setFallback] = useState("");

  async function send(method: "copy" | "share" | "disable") {
    setBusy(true);
    setMessage("");
    setFallback("");
    try {
      let key = token;
      if (method === "disable" || !key) {
        const result = await shareProfileAction(accountId, method !== "disable");
        if ("error" in result) return setMessage(result.error);
        if (method === "disable") return setMessage("Link turned off. Only friends can view your profile.");
        key = result.token;
      }
      if (!key) return setMessage("Couldn’t create the link. Try again.");
      const url = window.location.origin + sharedProfilePath(key);
      if (method === "share") {
        await navigator.share({ title: "My SongRanker profile", text: "See what we both rank.", url });
      } else {
        try {
          await navigator.clipboard.writeText(url);
          setMessage("Profile link copied.");
        } catch {
          setFallback(url);
          setMessage("Select and copy your link below.");
        }
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setMessage("Couldn’t finish. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setCanShare(typeof navigator.share === "function");
          setMessage("");
          setFallback("");
          dialog.current?.showModal();
        }}
        className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-3 py-2 text-sm font-semibold whitespace-nowrap text-background hover:bg-neutral-300"
      >
        <SocialIcon name="share" size={16} /> Share profile
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="share-profile-title"
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-(--border) bg-(--surface) p-0 text-left text-foreground shadow-xl backdrop:bg-black/70"
      >
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 id="share-profile-title" className="text-xl font-bold tracking-tight">Share your profile</h2>
            <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="rounded-full p-2 hover:bg-(--surface-2)">
              <SocialIcon name="close" />
            </button>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-neutral-300">
            Anyone with the link can see your name, photo, bio and all current and future rankings.
            Saved songs and Goodreads ratings stay private.
          </p>
          <div className="mt-5 flex gap-2 text-sm font-semibold">
            <button
              type="button" disabled={busy} onClick={() => send("copy")}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-(--accent) px-3 text-white disabled:opacity-60"
            >
              <SocialIcon name="copy" size={16} /> {token ? "Copy link" : "Create and copy link"}
            </button>
            {canShare && token && (
              <button type="button" disabled={busy} onClick={() => send("share")} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-(--surface-2)">
                <SocialIcon name="share" size={16} /> Share
              </button>
            )}
          </div>
          {message && <p role="status" className="mt-3 text-sm">{message}</p>}
          {fallback && <input readOnly value={fallback} aria-label="Profile link" onFocus={(event) => event.target.select()} className="mt-2 w-full rounded-lg border border-(--border) p-2 text-sm" />}
          {token && (
            <div className="mt-4 border-t border-(--border) pt-3 text-sm text-neutral-400">
              <button type="button" disabled={busy} onClick={() => send("disable")} className="py-1 font-medium text-(--accent-soft) hover:underline">Turn off profile link</button>
              <p className="text-xs">Individual list links will still work.</p>
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}
