"use client";

import Link from "next/link";
import { useState } from "react";
import { withScreenRanks } from "@/lib/screen/placement";
import { baseScreenId } from "@/lib/screen/seasons";
import { screenPath, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";
import { rankButtonClass, ViewerRank } from "../ViewerRank";
import { TitleList } from "./TitleList";
import { useScreenComparison } from "./useScreenComparison";

type Props = {
  kind: ScreenKind;
  items: ScreenTitle[];
  accountId: string | null;
  ranking: ScreenTitle[];
};

export function SharedTitleList({ kind, items, accountId, ranking }: Props) {
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const { pending, pick, match } = useScreenComparison(
    { kind, genre: null, accountId, ranking },
    (item, result) => {
      if ("error" in result) setError(result.error);
      else setNote(`${item.title} ranked #${result.rank} on your list.`);
    },
  );

  // Display ranks come from the viewer's entire list, even for titles
  // whose tie partners are missing from the shared list.
  const ranks = new Map(withScreenRanks(ranking).map((row) => [row.id, row.rank]));
  const seasons = new Map<string, number>();
  for (const id of ranks.keys()) {
    const series = baseScreenId(id);
    if (id !== series) seasons.set(series, (seasons.get(series) ?? 0) + 1);
  }

  function viewerAction(item: ScreenTitle) {
    const rank = ranks.get(item.id);
    if (rank !== undefined) return <ViewerRank rank={rank} />;

    // A whole series and its individual seasons can't coexist. Point to
    // the viewer's existing choice instead of offering an invalid addition.
    const seriesRank = ranks.get(baseScreenId(item.id));
    const count = seasons.get(item.id);
    if (seriesRank || count) {
      const label = seriesRank ? `Series #${seriesRank}` : `${count} season${count === 1 ? "" : "s"}`;
      return (
        <Link
          href={screenPath("shows", null, true)}
          aria-label={`${item.title} on your list, ${label}. Edit your TV shows`}
          className="mt-1 inline-flex min-h-8 items-center text-xs font-medium whitespace-nowrap text-neutral-300 underline underline-offset-2 hover:text-foreground"
        >
          {label}
        </Link>
      );
    }

    const selected = selectedId === item.id;
    return (
      <>
        <button
          type="button"
          aria-label={`Rank ${item.title}`}
          aria-haspopup={ranking.length ? "dialog" : undefined}
          className={rankButtonClass}
          disabled={pending}
          onClick={() => {
            setSelectedId(item.id);
            setError("");
            setNote("");
            pick(item);
          }}
        >
          {selected && pending ? "Saving…" : "Rank it"}
        </button>
        {selected && error && (
          <span role="alert" className="mt-1 max-w-28 text-right text-xs text-(--accent-soft)">
            {error}
          </span>
        )}
      </>
    );
  }

  return (
    <>
      <TitleList items={items} viewerAction={viewerAction} />
      <span role="status" className="sr-only">{note}</span>
      {match}
    </>
  );
}
