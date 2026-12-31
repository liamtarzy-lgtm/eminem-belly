"use client";

import { useId, useState } from "react";
import { track } from "@/lib/analytics";
import { SocialIcon } from "./SocialIcon";

// Only mount the active dialog, even on lists with hundreds of songs.
function showDialog(element: HTMLDialogElement | null) {
  if (element && !element.open) element.showModal();
}

export function ShareSongButton({ songId, title, artist }: {
  songId: number;
  title: string;
  artist: string;
}) {
  const heading = useId();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const prompt = `Where would you rank “${title}” by ${artist}?`;

  async function send(method: "copy" | "share") {
    if (busy) return;
    setBusy(true);
    setFeedback("");
    try {
      if (method === "copy") {
        await navigator.clipboard.writeText(url);
        setFeedback("Song link copied.");
      } else {
        await navigator.share({ title: "Rank this song on SongRanker", text: prompt, url });
        setFeedback("Song shared.");
      }
      track("share_completed", { kind: "songs", source: "list", method });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      track("share_failed", { kind: "songs", source: "list", method });
      setFeedback(method === "copy" ? "Select and copy the link above." : "Couldn’t share. Copy the link instead.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={`Share song: ${title} by ${artist}`}
        title="Share song"
        aria-haspopup="dialog"
        onClick={() => {
          setFeedback("");
          setUrl(`${window.location.origin}/song/${songId}`);
          track("share_opened", { kind: "songs", source: "list" });
        }}
        className="flex size-8 items-center justify-center rounded-md border border-transparent text-(--muted) transition hover:border-(--accent) hover:text-foreground"
      >
        <SocialIcon name="share" size={16} />
      </button>
      {url && (
        <dialog
          ref={showDialog}
          data-song-dialog
          aria-labelledby={heading}
          onClose={() => setUrl("")}
          onClick={(event) => {
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}
          className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-0 text-left text-sm text-foreground shadow-2xl backdrop:bg-black/75"
        >
          <div className="p-5 sm:p-6">
            <form method="dialog" className="flex items-center justify-between gap-3">
              <h2 id={heading} className="text-xl font-bold tracking-tight">Share song</h2>
              <button type="submit" aria-label="Close sharing" className="-mr-1 rounded-full p-2 text-neutral-400 hover:bg-(--surface-2) hover:text-foreground">
                <SocialIcon name="close" />
              </button>
            </form>
            <p className="mt-3 font-semibold wrap-anywhere">{prompt}</p>
            <p className="mt-1 text-neutral-300">Anyone with the link can rank this song. The link leaves out your name and list.</p>
            <input
              aria-label="Song link"
              readOnly
              value={url}
              onFocus={(event) => event.currentTarget.select()}
              onClick={(event) => event.currentTarget.select()}
              className="mt-4 w-full rounded-lg border border-(--border) bg-background p-3"
            />
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => send("copy")}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground font-semibold text-background hover:bg-white/85 disabled:opacity-60">
                <SocialIcon name="copy" size={16} /> Copy link
              </button>
              {typeof navigator.share === "function" && (
                <button type="button" disabled={busy} onClick={() => send("share")}
                  className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-(--border) bg-(--surface-2) font-semibold hover:border-(--muted) disabled:opacity-60">
                  <SocialIcon name="share" size={16} /> Share
                </button>
              )}
            </div>
            <div role="status">{feedback && <p className="mt-2">{feedback}</p>}</div>
          </div>
        </dialog>
      )}
    </>
  );
}
