"use client";

import { useState, useTransition } from "react";
import { track, trackPlacement } from "@/lib/analytics";
import { compareQueuedSong, rerankAllSongs } from "@/lib/ranking/actions";
import type { SharedSongAnswer } from "@/lib/ranking/shared";
import { RerankAll } from "./RerankAll";
import { SongMatch } from "./SongMatch";

type Match = Extract<Awaited<ReturnType<typeof compareQueuedSong>>, { kind: "compare" }>;

type Props = {
  accountId: string;
  listKey: string;
  scope: string;
  version: string;
  count: number;
  remaining: number;
};

export function RerankSongs({ accountId, listKey, scope, version, count, remaining }: Props) {
  const [match, setMatch] = useState<Match | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  function advance(choice?: SharedSongAnswer["choice"]) {
    if (pending) return;
    const answer = choice && match ? {
      queueId: match.queueId,
      draft: {
        version: match.reorder.version,
        choices: choice === "back" ? match.reorder.choices.slice(0, -1) : [...match.reorder.choices, choice],
      },
    } : undefined;
    setError("");
    start(async () => {
      try {
        let result = await compareQueuedSong(accountId, listKey, answer);
        if ("kind" in result && result.kind === "confirm" && answer) {
          if (!window.confirm("Saving this rank will end your unfinished comparison on this list. Continue?")) return;
          result = await compareQueuedSong(accountId, listKey, { ...answer, replaceSessionId: result.sessionId });
        }
        if ("error" in result || result.kind === "confirm") {
          track("ranking_error", { kind: "songs", source: "list", reason: "save" });
          setError("error" in result ? result.error : "Your list changed. Refresh and try again.");
          return;
        }
        if (choice) track(choice === "back" ? "ranking_undo" : "ranking_choice", {
          kind: "songs", source: "list", reason: choice === "tie" ? "tie" : undefined,
        });
        if (result.count) trackPlacement("songs", result.count, listKey, "list");
        setMatch(result.kind === "compare" ? result : null);
      } catch {
        track("ranking_error", { kind: "songs", source: "list", reason: "save" });
        setError("Couldn’t load the comparison. Please try again.");
      }
    });
  }

  if (!remaining && count < 2) return null;
  return (
    <div>
      {remaining ? (
        <button
          type="button"
          aria-haspopup="dialog"
          disabled={pending}
          onClick={() => advance()}
          className="flex w-full items-center justify-between rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-sm font-medium hover:border-(--accent-soft)"
        >
          <span className="text-(--accent-soft)">{pending ? "Loading…" : "Resume reranking"}</span>
          <span>{remaining} {remaining === 1 ? "song" : "songs"} left</span>
        </button>
      ) : (
        <RerankAll
          label="songs"
          scope={scope}
          count={count}
          onConfirm={async () => {
            const result = await rerankAllSongs(accountId, listKey, version);
            if (result?.error) throw new Error(result.error);
            advance();
          }}
        />
      )}
      {match ? (
        <SongMatch
          accountId={accountId}
          match={match}
          remaining={match.remaining}
          pending={pending}
          error={error}
          onChoose={advance}
          onClose={() => {
            track("ranking_abandoned", { kind: "songs", source: "list", reason: "cancel" });
            setMatch(null);
            setError("");
          }}
        />
      ) : error && <p role="alert" className="mt-2 text-sm text-(--accent-soft)">{error}</p>}
    </div>
  );
}
