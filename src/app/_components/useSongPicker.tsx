"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { track, trackPlacement } from "@/lib/analytics";
import { rankPickedSong, type SearchResult } from "@/lib/ranking/actions";
import type { SongDestination } from "@/lib/ranking/pick";
import type { SongReorder } from "@/lib/ranking/reorder";
import { SongMatch } from "./SongMatch";

type PickedTrack = Pick<SearchResult, "songId" | "deezerId" | "primaryArtist" | "title">;
type Result = Awaited<ReturnType<typeof rankPickedSong>>;
type Choice = { song: PickedTrack; destination: SongDestination };
type Comparison = Choice & { match: Extract<Result, { kind: "compare" }> };

export function useSongPicker(
  accountId: string | null,
  onRanked: (result: Extract<Result, { kind: "ranked" }>) => void,
  source: "list" | "search" | "shared" | "import" = "search",
) {
  const [pending, start] = useTransition();
  const [choosing, setChoosing] = useState<PickedTrack | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [message, setMessage] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (pending || choosing || comparison) return;
    trigger.current?.focus({ preventScroll: true });
    trigger.current = null;
  }, [pending, choosing, comparison]);

  function advance({ song, destination }: Choice, draft: SongReorder = { choices: [] }) {
    if (pending) return;
    setMessage("");
    start(async () => {
      const input = { accountId, songId: song.songId, deezerId: song.deezerId, destination, draft };
      try {
        let result = await rankPickedSong(input);
        if (result.kind === "confirm") {
          if (!window.confirm("Saving this rank will end your unfinished comparison on this list. Continue?")) return;
          result = await rankPickedSong({ ...input, replaceSessionId: result.sessionId });
        }
        if (result.kind === "compare" || result.kind === "ranked") {
          if (comparison) {
            const back = draft.choices.length < comparison.match.reorder.choices.length;
            track(back ? "ranking_undo" : "ranking_choice", {
              kind: "songs", source, reason: !back && draft.choices.at(-1) === "tie" ? "tie" : undefined,
            });
          }
        } else if (result.kind !== "solo") {
          track("ranking_error", { kind: "songs", source, reason: "save" });
        }
        setChoosing(null);
        if (result.kind === "compare") {
          setComparison({ song: { ...song, songId: result.target.id }, destination, match: result });
          return;
        }
        setComparison(null);
        if (result.kind === "ranked") {
          if (result.count) trackPlacement("songs", result.count, result.listKey, source);
          const saved = result.rank
            ? `${song.title} · #${result.rank} in ${result.scope}`
            : `${song.title} · Ranked in ${result.scope}`;
          // Browse updates the visible row in place. Keep pagination clear.
          if (destination.kind === "browse") setAnnouncement(saved);
          else setMessage(saved);
          onRanked(result);
        } else if (result.kind === "solo") {
          setMessage("Already #1. Rank another song first to compare.");
        } else if (result.kind === "account-changed") {
          setMessage("Your account changed. Refresh and try again.");
        } else {
          setMessage("Couldn’t match this song to the list. Please try again.");
        }
      } catch {
        track("ranking_error", { kind: "songs", source, reason: "save" });
        setMessage("Couldn’t save this pick. Please try again.");
      }
    });
  }

  function begin(song: PickedTrack, destination?: SongDestination) {
    if (pending) return;
    trigger.current = document.activeElement as HTMLElement | null;
    setMessage("");
    setAnnouncement("");
    if (destination) advance({ song, destination });
    else setChoosing(song);
  }

  return {
    pending,
    pick(song: PickedTrack, listKey?: string) {
      begin(song, listKey ? { kind: "browse", listKey } : undefined);
    },
    pickArtist(song: PickedTrack) {
      begin(song, { kind: "artist" });
    },
    pickOverall(song: PickedTrack) {
      begin(song, { kind: "overall" });
    },
    notice: announcement ? <span role="status" className="sr-only">{announcement}</span> : message && !comparison && !choosing && (
      <div role="status" className="pointer-events-none fixed bottom-5 left-1/2 z-50 w-max max-w-[85vw] -translate-x-1/2 rounded-xl border border-(--border) bg-(--surface-2) px-4 py-3 text-center text-sm text-foreground shadow-xl">
        {message}
      </div>
    ),
    dialog: choosing ? (
      <ChooseList
        song={choosing}
        pending={pending}
        error={message}
        onChoose={(destination) => advance({ song: choosing, destination })}
        onClose={() => { setChoosing(null); setMessage(""); }}
      />
    ) : comparison && (
      <SongMatch
        accountId={accountId}
        match={comparison.match}
        showScope
        pending={pending}
        error={message}
        onClose={() => {
          track("ranking_abandoned", { kind: "songs", source, reason: "cancel" });
          setComparison(null);
          setMessage("");
        }}
        onChoose={(choice) => {
          const { version, choices } = comparison.match.reorder;
          advance(comparison, {
            version, choices: choice === "back" ? choices.slice(0, -1) : [...choices, choice],
          });
        }}
      />
    ),
  };
}

function ChooseList({ song, pending, error, onChoose, onClose }: {
  song: PickedTrack;
  pending: boolean;
  error: string;
  onChoose: (destination: SongDestination) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog
      ref={ref}
      data-song-dialog
      aria-labelledby="song-destination"
      onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm overscroll-contain rounded-2xl border border-(--border) bg-background p-5 text-center text-foreground shadow-xl backdrop:bg-black/80"
    >
      <p className="text-xs font-medium text-(--accent-soft)">{song.primaryArtist}</p>
      <h2 id="song-destination" className="mt-1 mb-5 text-xl font-bold wrap-anywhere">Rank {song.title}</h2>
      <div className="grid gap-2">
        <button type="button" disabled={pending} onClick={() => onChoose({ kind: "overall" })}
          className="rounded-xl bg-(--accent) p-3 font-semibold hover:bg-(--accent-soft) disabled:opacity-60">
          Rank overall
        </button>
        <button type="button" disabled={pending} onClick={() => onChoose({ kind: "artist" })}
          className="rounded-xl border border-(--border) bg-(--surface) p-3 font-semibold wrap-anywhere hover:border-(--accent-soft) disabled:opacity-60">
          Rank within {song.primaryArtist}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-(--accent-soft)">{error}</p>}
      <button type="button" disabled={pending} className="mt-3 p-2 text-sm text-neutral-400 hover:text-foreground" onClick={onClose}>
        {pending ? "Loading…" : "Cancel"}
      </button>
    </dialog>
  );
}
