"use client";

import { useState, useTransition } from "react";
import { track, trackPlacement } from "@/lib/analytics";
import { rankTitle } from "@/lib/screen/actions";
import { placement } from "@/lib/screen/placement";
import type { ScreenChoice, ScreenGenre, ScreenKind, ScreenTitle } from "@/lib/screen/types";
import { ScreenMatch } from "./ScreenMatch";

type List = {
  kind: ScreenKind;
  genre: ScreenGenre | null;
  accountId: string | null;
  ranking: ScreenTitle[];
  source: "rank" | "list" | "shared";
};

type Pick = List & { target: ScreenTitle; choices: ScreenChoice[] };
type Result = Awaited<ReturnType<typeof rankTitle>>;

// The picker and shared lists use the same comparisons. Keep the starting
// list and account fixed so a mid-match refresh can't change the questions
// or commit answers against a different list.
export function useScreenComparison(
  list: List,
  onResult: (item: ScreenTitle, result: Result) => void,
  run?: { next: ScreenTitle; remaining: number; pause: () => void },
) {
  const [pending, start] = useTransition();
  const [draft, setActive] = useState<(Pick & { opponent: ScreenTitle; total: number }) | null>(null);

  // As each completed placement returns the fresh server list, start the
  // next match. A paused run returns to the beginning of its unplaced title.
  function firstMatch(target: ScreenTitle) {
    const step = placement(list.ranking, null, target.id, []);
    return step.opponent
      ? { ...list, genre: null, target, choices: [], opponent: step.opponent, total: step.comparisons }
      : null;
  }
  const active = draft ?? (run && firstMatch(run.next));

  function choose(pick: Pick, undo = false) {
    const { kind, genre, accountId, ranking, target, choices, source } = pick;
    const step = placement(ranking, genre, target.id, choices);
    if (step.opponent) {
      // Intermediate decisions are local. The last pick only counts once saved.
      if (undo) track("ranking_undo", { kind, source });
      else if (choices.length) track("ranking_choice", { kind, source });
      setActive({ ...pick, opponent: step.opponent, total: step.comparisons });
      return;
    }

    start(async () => {
      let result: Result;
      try {
        result = await rankTitle({
          kind,
          accountId,
          id: target.id,
          genre,
          choices,
          expectedIds: ranking.map((title) => title.id),
          expectedTies: ranking.map((title) => title.tieGroup ?? null),
        });
      } catch {
        result = { error: "Couldn’t save this pick. Please try again." };
      }
      if ("error" in result) {
        track("ranking_error", { kind, source, reason: "save" });
      } else {
        if (choices.length) track("ranking_choice", { kind, source, reason: result.tied ? "tie" : undefined });
        // A re-rank can change positions but never advances a size milestone.
        if (!ranking.some(item => item.id === target.id)) {
          trackPlacement(kind, ranking.length + 1, kind, source);
        }
      }
      onResult(target, result);
      setActive(null);
    });
  }

  return {
    pending,
    pick: (target: ScreenTitle) => choose({ ...list, target, choices: [] }),
    match: active && (
      <ScreenMatch
        kind={active.kind}
        source={active.source}
        accountId={active.accountId}
        remaining={run?.remaining}
        target={active.target}
        opponent={active.opponent}
        current={active.choices.length + 1}
        total={active.total}
        pending={pending}
        onChoose={(answer) => choose({ ...active, choices: [...active.choices, answer] })}
        onBack={() => choose({ ...active, choices: active.choices.slice(0, -1) }, true)}
        onCancel={() => {
          track("ranking_abandoned", { kind: active.kind, source: active.source, reason: run ? "pause" : "cancel" });
          setActive(null);
          run?.pause();
        }}
      />
    ),
  };
}
