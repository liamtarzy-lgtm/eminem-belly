"use client";

import { useEffect, useRef } from "react";
import type { rankSharedSong } from "@/lib/ranking/actions";
import type { SharedSongAnswer } from "@/lib/ranking/shared";
import { FriendRankHint } from "./FriendRankHint";
import { PlayPreview } from "./PlayPreview";
import { SendMatchup } from "./SendMatchup";
import { SongImage } from "./SongImage";

export type Match = Extract<Awaited<ReturnType<typeof rankSharedSong>>, { kind: "compare" }>;

type Props = {
  accountId: string | null;
  match: Match;
  showScope?: boolean;
  remaining?: number;
  pending: boolean;
  error?: string;
  onChoose: (choice: SharedSongAnswer["choice"]) => void;
  onClose: () => void;
};

export function SongMatch({ accountId, match, showScope, remaining, pending, error, onChoose, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const { target, opponent, progress: { current, max }, scope, friends } = match;
  const progress = remaining
    ? `${remaining} ${remaining === 1 ? "song" : "songs"} left${max > 1 ? ` · Pick ${current} of up to ${max}` : ""}`
    : current >= max ? "Final pick" : `Pick ${current} of up to ${max}`;

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  // The choices are disabled during submission. Return focus to the new
  // matchup when it is ready, keeping keyboard users inside the dialog.
  useEffect(() => {
    if (!pending) firstChoice.current?.focus({ preventScroll: true });
  }, [pending, target.id, opponent.id]);

  return (
    <dialog
      ref={dialog}
      data-song-dialog
      aria-labelledby="song-match-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[94dvh] w-[calc(100%-1.25rem)] max-w-2xl overscroll-contain rounded-2xl border border-(--border) bg-background p-3 text-foreground shadow-2xl backdrop:bg-black/85 sm:p-6"
    >
      <p role="status" className="text-center text-xs font-semibold tracking-wider text-(--accent-soft) uppercase">
        {showScope && <>{scope} · </>}
        {pending ? "Saving…" : progress}
      </p>
      <h2 id="song-match-title" className="my-3 text-center text-xl font-bold tracking-tight sm:text-3xl">
        Which song do you prefer?
      </h2>
      <div className="relative grid grid-cols-2 gap-2 sm:gap-4">
        {[target, opponent].map((song) => (
          <div key={song.id} className="flex min-w-0 flex-col items-center">
            <div className="relative flex w-full flex-1">
              <button
                ref={song.id === target.id ? firstChoice : undefined}
                type="button"
                aria-label={`Choose ${song.title}`}
                disabled={pending}
                onClick={() => onChoose(song.id === target.id ? "target" : "opponent")}
                className="flex w-full cursor-pointer flex-col items-center rounded-xl border border-(--border) bg-(--surface) p-2 transition hover:border-(--accent) focus-visible:outline-(--accent-soft) disabled:opacity-60 sm:p-4"
              >
                <div className="aspect-square w-full *:size-full">
                  <SongImage song={song} size="lg" />
                </div>
                <span className="mt-3 text-sm leading-tight font-semibold wrap-anywhere sm:text-lg">
                  {song.title}
                </span>
                <span className="mt-1 text-xs text-neutral-300 sm:text-sm">{song.primaryArtist}</span>
                {song.album && <span className="mt-0.5 line-clamp-2 text-xs text-neutral-400">{song.album}</span>}
              </button>
              <PlayPreview
                onCard
                songId={song.id}
                title={song.title}
                artist={song.primaryArtist}
                hasPreview={song.hasPreview}
                className="absolute top-3 right-3 sm:top-6 sm:right-6"
              />
            </div>
            <FriendRankHint entries={friends[song.id]} title={song.title} scope={scope} />
          </div>
        ))}
        <span
          aria-hidden
          className="pointer-events-none absolute top-[35%] left-1/2 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-(--border) bg-background text-xs font-bold text-(--accent-soft) sm:size-10"
        >
          VS
        </span>
      </div>
      {error && <p role="alert" className="mt-3 text-center text-sm text-(--accent-soft)">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-center gap-2 sm:gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => onChoose("tie")}
          className="flex min-h-10 items-center gap-1.5 rounded-full border border-(--accent)/50 bg-(--accent)/10 px-3 text-xs font-medium text-(--accent-soft) hover:bg-(--accent)/20 disabled:opacity-60 sm:px-5 sm:text-sm"
        >
          <span aria-hidden>⚖</span> <span><span className="hidden sm:inline">Too tough — </span>call it a tie</span>
        </button>
        <SendMatchup
          accountId={accountId}
          kind="songs"
          left={{ id: target.id, title: target.title, subtitle: target.primaryArtist }}
          right={{ id: opponent.id, title: opponent.title, subtitle: opponent.primaryArtist }}
          disabled={pending}
        />
      </div>
      <div className="mt-2 flex items-center justify-center gap-4 text-sm text-neutral-400">
        {current > 1 && (
          <button type="button" disabled={pending} onClick={() => onChoose("back")} className="p-2 hover:text-foreground">
            ← Back
          </button>
        )}
        <button type="button" disabled={pending} onClick={onClose} className="p-2 hover:text-foreground">
          Close
        </button>
      </div>
    </dialog>
  );
}
