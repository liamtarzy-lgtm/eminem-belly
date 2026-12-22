"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { rankSharedSong } from "@/lib/ranking/actions";
import type { SharedSongAnswer } from "@/lib/ranking/shared";
import { rankButtonClass, ViewerRank } from "../../_components/ViewerRank";
import { SongMatch, type Match } from "./SongMatch";

type Controls = {
  rank: (songId: number) => void;
  pendingSong: number | null;
  focusSong: number | null;
  error: { id: number; message: string } | null;
};

const SongControls = createContext<Controls | null>(null);

// One pending selection across all rows and tiers, so a double tap can't
// start two comparisons or create two guest sessions.
export function SharedSongControls({
  ownerId, accountId, listKey, enabled, children,
}: {
  ownerId: string;
  accountId: string | null;
  listKey: string;
  enabled: boolean;
  children: React.ReactNode;
}) {
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<Controls["error"]>(null);
  const [match, setMatch] = useState<Match | null>(null);

  function rank(songId: number, answer?: SharedSongAnswer) {
    if (pending) return;
    setSelected(songId);
    setError(null);
    start(async () => {
      try {
        const input = { ownerId, accountId, listKey, songId, answer };
        let result = await rankSharedSong(input);
        if (result.kind === "confirm") {
          if (!window.confirm("Replace your unfinished comparison for this list? Your ranked songs will stay in place.")) return;
          result = await rankSharedSong({ ...input, replaceSessionId: result.sessionId });
        }
        if (result.kind === "compare") {
          setMatch(result);
          return;
        }
        setMatch(null);
        if (result.kind === "account-changed") setError({ id: songId, message: "Account changed. Refresh." });
        else if (result.kind !== "ranked") setError({ id: songId, message: "List changed. Refresh." });
      } catch {
        setError({ id: songId, message: "Try again." });
      }
    });
  }

  return (
    <SongControls value={enabled ? {
      rank,
      pendingSong: pending ? selected : null,
      focusSong: !pending && !match ? selected : null,
      error: match ? null : error,
    } : null}>
      {children}
      {enabled && match && selected !== null && (
        <SongMatch
          match={match}
          pending={pending}
          error={error?.message}
          onChoose={(choice) => rank(selected, {
            sessionId: match.sessionId, opponentSongId: match.opponent.id, choice,
          })}
          onClose={() => {
            setMatch(null);
            setError(null);
          }}
        />
      )}
    </SongControls>
  );
}

// The triggering button is temporarily disabled and, after a successful
// placement, replaced entirely. Restore keyboard focus to either outcome.
function restoreFocus(el: HTMLElement | null) {
  el?.focus({ preventScroll: true });
}

export function SharedSongRank({ rank, songId, title }: { rank?: number; songId: number; title: string }) {
  const controls = useContext(SongControls);
  if (!controls) return null;
  const focus = controls.focusSong === songId ? restoreFocus : undefined;
  // Keep the control's footprint when the result replaces it, including
  // near the bottom of a list where a shorter row would move the viewport.
  if (rank !== undefined) return (
    <span
      ref={focus}
      tabIndex={-1}
      className="inline-flex min-h-9 min-w-16 items-center justify-end rounded-md focus-visible:outline-(--accent-soft)"
    >
      <span className="sr-only">{title}, </span>
      <ViewerRank rank={rank} />
    </span>
  );
  return (
    <>
      <button
        ref={focus}
        type="button"
        aria-label={`Rank ${title}`}
        aria-haspopup="dialog"
        className={`${rankButtonClass} min-w-16`}
        disabled={controls.pendingSong !== null}
        onClick={() => controls.rank(songId)}
      >
        {controls.pendingSong === songId ? "…" : "Rank it"}
      </button>
      {controls.error?.id === songId && (
        <span role="alert" className="mt-1 w-16 text-center text-xs text-(--accent-soft)">
          {controls.error.message}
        </span>
      )}
    </>
  );
}
