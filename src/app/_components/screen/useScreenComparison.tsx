"use client";

import { useState, useTransition } from "react";
import { rankTitle } from "@/lib/screen/actions";
import { placement } from "@/lib/screen/placement";
import type { ScreenChoice, ScreenGenre, ScreenKind, ScreenTitle } from "@/lib/screen/types";
import { ScreenMatch } from "./ScreenMatch";

type List = {
  kind: ScreenKind;
  genre: ScreenGenre | null;
  accountId: string | null;
  ranking: ScreenTitle[];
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

  function choose(pick: Pick) {
    const { kind, genre, accountId, ranking, target, choices } = pick;
    const step = placement(ranking, genre, target.id, choices);
    if (step.opponent) {
      setActive({ ...pick, opponent: step.opponent, total: step.comparisons });
      return;
    }

    start(async () => {
      try {
        const result = await rankTitle({
          kind,
          accountId,
          id: target.id,
          genre,
          choices,
          expectedIds: ranking.map((title) => title.id),
          expectedTies: ranking.map((title) => title.tieGroup ?? null),
        });
        onResult(target, result);
      } catch {
        onResult(target, { error: "Couldn’t save this pick. Please try again." });
      } finally {
        setActive(null);
      }
    });
  }

  return {
    pending,
    pick: (target: ScreenTitle) => choose({ ...list, target, choices: [] }),
    match: active && (
      <ScreenMatch
        kind={active.kind}
        signedIn={!!active.accountId}
        remaining={run?.remaining}
        target={active.target}
        opponent={active.opponent}
        current={active.choices.length + 1}
        total={active.total}
        pending={pending}
        onChoose={(answer) => choose({ ...active, choices: [...active.choices, answer] })}
        onBack={() => choose({ ...active, choices: active.choices.slice(0, -1) })}
        onCancel={() => { setActive(null); run?.pause(); }}
      />
    ),
  };
}
