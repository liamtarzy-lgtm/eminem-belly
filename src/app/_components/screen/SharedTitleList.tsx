"use client";

import Link from "next/link";
import { useState } from "react";
import { bookMatchKey } from "@/lib/books/identity";
import { withScreenRanks } from "@/lib/screen/placement";
import { baseScreenId } from "@/lib/screen/seasons";
import { screenNoun, screenPath, screenTitleLabel, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";
import { RankingTabs } from "../ListTabs";
import { MIN_TIER_ITEMS } from "../TierGrid";
import { rankButtonClass, restoreFocus, ViewerRank } from "../ViewerRank";
import { TitleList } from "./TitleList";
import { TitleTiers } from "./TitleTiers";
import { useScreenComparison } from "./useScreenComparison";

type Props = {
  kind: ScreenKind;
  items: ScreenTitle[];
  accountId: string | null;
  ranking: ScreenTitle[] | "reranking" | null;
  listHref: string;
  tiers: boolean;
};

export function SharedTitleList({ kind, items, accountId, ranking: viewerRanking, listHref, tiers }: Props) {
  const ranking = Array.isArray(viewerRanking) ? viewerRanking : [];
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const { pending, pick, match } = useScreenComparison(
    { kind, genre: null, accountId, ranking, source: "shared" },
    (item, result) => {
      if ("error" in result) setError(result.error);
      else setNote(`${screenTitleLabel(item)} ranked${accountId ? ` #${result.rank}` : ""} on your list.`);
    },
  );

  // Display ranks come from the viewer's entire list, even for titles
  // whose tie partners are missing from the shared list.
  const rows = withScreenRanks(ranking);
  const ranks = new Map(rows.map((row) => [row.id, row]));
  // Also recognize an edition imported with a different catalog ID.
  const matchWork = kind === "books" ? bookMatchKey([...ranking, ...items]) : (item: ScreenTitle) => item.id;
  const books = kind === "books" ? new Map(rows.map((row) => [matchWork(row), row])) : null;
  const seasons = new Map<string, number>();
  if (kind === "shows") {
    for (const id of ranks.keys()) {
      const series = baseScreenId(id);
      if (id !== series) seasons.set(series, (seasons.get(series) ?? 0) + 1);
    }
  }

  function viewerAction(item: ScreenTitle) {
    const own = ranks.get(item.id) ?? books?.get(matchWork(item));
    const rank = own?.rank;

    // A whole series and its individual seasons can't coexist. Point to
    // the viewer's existing choice instead of offering an invalid addition.
    const seriesRank = kind === "shows" ? ranks.get(baseScreenId(item.id))?.rank : undefined;
    const count = seasons.get(item.id);
    if (rank === undefined && (seriesRank || count)) {
      const label = seriesRank
        ? accountId ? `Series #${seriesRank}` : "Series ranked"
        : `${count} season${count === 1 ? "" : "s"}`;
      return (
        <Link
          href={screenPath("shows", null, "list")}
          aria-label={`${item.title} on your list, ${label}. Edit your TV shows`}
          className="mt-1 inline-flex min-h-8 items-center text-xs font-medium whitespace-nowrap text-neutral-300 underline underline-offset-2 hover:text-foreground"
        >
          {label}
        </Link>
      );
    }

    const selected = selectedId === item.id;
    const focus = selected && !pending && !match ? restoreFocus : undefined;
    function choose() {
      setSelectedId(item.id);
      setError("");
      setNote("");
      // Re-ranking a book should show the viewer's own Goodreads rating.
      pick(own ?? item);
    }

    return (
      <>
        {rank !== undefined ? (
          <ViewerRank
            ref={focus}
            rank={accountId ? rank : undefined}
            title={screenTitleLabel(item)}
            disabled={pending}
            onClick={choose}
            status={ranking.length === 1
              ? `Rank another ${screenNoun(kind)} first to compare.`
              : undefined}
          />
        ) : (
          <button
            ref={focus}
            type="button"
            aria-label={`Rank ${screenTitleLabel(item)}`}
            aria-haspopup={ranking.length ? "dialog" : undefined}
            className={`${rankButtonClass} min-w-16`}
            disabled={pending}
            onClick={choose}
          >
            {selected && pending ? "Saving…" : "Rank it"}
          </button>
        )}
        {selected && error && (
          <span role="alert" className="mt-1 max-w-28 text-right text-xs text-(--accent-soft)">
            {error}
          </span>
        )}
      </>
    );
  }

  const action = Array.isArray(viewerRanking) ? viewerAction : undefined;
  const showTabs = items.length >= MIN_TIER_ITEMS;
  return (
    <>
      {viewerRanking === "reranking" && (
        <div className="mb-4 rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-sm">
          Finish reranking your list to compare picks here.{" "}
          <Link href={screenPath(kind, null, "list")} className="font-semibold text-(--accent-soft) hover:underline">
            Resume reranking →
          </Link>
        </div>
      )}
      {showTabs && (
        <div className="mb-4 flex justify-center">
          <RankingTabs
            active={tiers ? "tiers" : "list"}
            listHref={listHref}
            tiersHref={`${listHref}${listHref.includes("?") ? "&" : "?"}view=tiers`}
          />
        </div>
      )}
      {showTabs && tiers ? (
        <TitleTiers kind={kind} items={items} viewerAction={action} />
      ) : (
        <TitleList kind={kind} items={items} viewerAction={action} />
      )}
      <span role="status" className="sr-only">{note}</span>
      {match}
    </>
  );
}
