"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { rankSharedSong } from "@/lib/ranking/actions";
import type { SharedSongAnswer, SharedSongRequest } from "@/lib/ranking/shared";
import { rankButtonClass, restoreFocus, ViewerRank } from "../../_components/ViewerRank";
import { SongMatch, type Match } from "../../_components/SongMatch";
import { RankSongButton } from "../../_components/RankSongButton";

type Controls = {
  accountId: string | null;
  overall: boolean;
  rank: (songId: number, options?: Pick<SharedSongRequest, "answer" | "reorder">) => void;
  solo: boolean;
  pendingSong: number | null;
  focusSong: number | null;
  error: { id: number; message: string } | null;
};

const SongControls = createContext<Controls | null>(null);

// One pending selection across all rows and tiers, so a double tap can't
// start two comparisons or create two guest sessions.
export function SharedSongControls({
  ownerId, accountId, listKey, enabled, solo, children,
}: {
  ownerId: string;
  accountId: string | null;
  listKey: string;
  enabled: boolean;
  solo: boolean;
  children: React.ReactNode;
}) {
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<Controls["error"]>(null);
  const [match, setMatch] = useState<Match | null>(null);

  function rank(songId: number, options?: Pick<SharedSongRequest, "answer" | "reorder">) {
    if (pending) return;
    setSelected(songId);
    setError(null);
    start(async () => {
      try {
        const input = { ownerId, accountId, listKey, songId, ...options };
        let result = await rankSharedSong(input);
        if (result.kind === "confirm") {
          const message = input.reorder
            ? "Saving this new rank will end your unfinished comparison on this list. Save the new rank?"
            : "Replace your unfinished comparison for this list? Your ranked songs will stay in place.";
          if (!window.confirm(message)) return;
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

  function choose(choice: SharedSongAnswer["choice"]) {
    if (selected === null || !match) return;
    if ("reorder" in match) {
      const { choices, version } = match.reorder;
      rank(selected, { reorder: {
        version, choices: choice === "back" ? choices.slice(0, -1) : [...choices, choice],
      } });
    } else {
      rank(selected, { answer: {
        sessionId: match.sessionId, opponentSongId: match.opponent.id, choice,
      } });
    }
  }

  return (
    <SongControls value={enabled ? {
      accountId,
      overall: listKey === "all",
      rank,
      solo,
      pendingSong: pending ? selected : null,
      focusSong: !pending && !match ? selected : null,
      error: match ? null : error,
    } : null}>
      {children}
      {enabled && match && selected !== null && (
        <SongMatch
          accountId={accountId}
          match={match}
          pending={pending}
          error={error?.message}
          onChoose={choose}
          onClose={() => {
            setMatch(null);
            setError(null);
          }}
        />
      )}
    </SongControls>
  );
}

export function SharedSongRank({ rank, songId, title, primaryArtist }: {
  rank?: number; songId: number; title: string; primaryArtist: string;
}) {
  const controls = useContext(SongControls);
  if (!controls) return null;
  if (controls.overall && rank === undefined) {
    return <RankSongButton accountId={controls.accountId} songId={songId} title={title} primaryArtist={primaryArtist} />;
  }
  const focus = controls.focusSong === songId ? restoreFocus : undefined;
  // Keep the control's footprint when the result replaces it, including
  // near the bottom of a list where a shorter row would move the viewport.
  return (
    <>
      {rank !== undefined ? (
        <ViewerRank
          ref={focus}
          title={title}
          rank={rank}
          disabled={controls.pendingSong !== null}
          status={controls.solo ? "Rank another song first to compare." : undefined}
          onClick={() => controls.rank(songId, { reorder: { choices: [] } })}
        />
      ) : (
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
      )}
      {controls.error?.id === songId && (
        <span role="alert" className="mt-1 w-16 text-center text-xs text-(--accent-soft)">
          {controls.error.message}
        </span>
      )}
    </>
  );
}
