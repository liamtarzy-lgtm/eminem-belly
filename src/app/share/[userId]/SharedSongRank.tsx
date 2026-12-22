"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rankSharedSong } from "@/lib/ranking/actions";
import { rankButtonClass, ViewerRank } from "../../_components/ViewerRank";

type Controls = {
  rank: (songId: number) => void;
  pendingSong: number | null;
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
  const router = useRouter();
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<Controls["error"]>(null);

  function rank(songId: number) {
    setSelected(songId);
    setError(null);
    start(async () => {
      try {
        const input = { ownerId, accountId, listKey, songId };
        let result = await rankSharedSong(input);
        if (result.kind === "confirm") {
          if (!window.confirm("Replace your unfinished comparison for this list? Your ranked songs will stay in place.")) return;
          result = await rankSharedSong({ ...input, replaceSessionId: result.sessionId });
        }
        if (result.kind === "compare") router.push("/");
        else if (result.kind === "account-changed") setError({ id: songId, message: "Account changed. Refresh." });
        else if (result.kind !== "ranked") setError({ id: songId, message: "List changed. Refresh." });
      } catch {
        setError({ id: songId, message: "Try again." });
      }
    });
  }

  return (
    <SongControls value={enabled ? { rank, pendingSong: pending ? selected : null, error } : null}>
      {children}
    </SongControls>
  );
}

export function SharedSongRank({ rank, songId, title }: { rank?: number; songId: number; title: string }) {
  const controls = useContext(SongControls);
  if (!controls) return null;
  if (rank !== undefined) return <ViewerRank rank={rank} />;
  return (
    <>
      <button
        type="button"
        aria-label={`Rank ${title}`}
        className={rankButtonClass}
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
