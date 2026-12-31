"use client";

import { useState } from "react";
import { bookWords } from "@/lib/books/identity";
import { rankToScore } from "@/lib/score";
import { rankedTitlePage } from "@/lib/screen/paging";
import { withScreenRanks } from "@/lib/screen/placement";
import { screenTitleLabel, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";
import { GoodreadsRating } from "./Goodreads";
import { Score } from "../ScoreBadge";
import { SortableRanking, SortableRow } from "../SortableRanking";
import { Poster, SeasonCredit } from "./Poster";
import { TrailerButton } from "./ScreenPreview";

const pageSize = 50;

export function TitleList({
  kind,
  items,
  viewerAction,
  onMove,
  edit,
}: {
  kind: ScreenKind;
  items: ScreenTitle[];
  viewerAction?: (item: ScreenTitle) => React.ReactNode;
  onMove?: (id: string, toIndex: number) => Promise<{ error?: string }>;
  edit?: (item: ScreenTitle) => React.ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const large = kind === "books" && items.length > pageSize;
  const query = large && bookWords(search);
  // Compute display ranks before filtering, so search never renumbers a book.
  const rows = withScreenRanks(items);
  const matches = query
    ? rows.filter((item) => bookWords(`${item.title} ${item.author}`).includes(query))
    : rows;
  const move = !query && items.length > 1 ? onMove : undefined;
  const { visible, partialTie } = rankedTitlePage(matches, large ? limit : matches.length, move ? pageSize : 0);
  const entries = visible.map((item) => (
    <SortableRow
      id={item.id}
      key={item.id}
      className="flex items-center gap-2 rounded-xl bg-(--surface) p-2.5 sm:gap-4 sm:px-4"
    >
      <span className="min-w-7 text-center font-mono text-sm text-neutral-400">
        {item.tied ? (
          <span className="text-(--accent-soft)">
            <span className="sr-only">Tied for </span>
            <span aria-hidden>T-</span>
            {item.rank}
          </span>
        ) : (
          item.rank
        )}
      </span>
      <div className="relative shrink-0">
        <Poster item={item} size="row" />
        <TrailerButton kind={kind} item={item} source={viewerAction ? "shared" : "list"} className="inset-0 m-auto" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold wrap-anywhere sm:text-base">{item.title}</p>
        <p className="mt-1 truncate text-xs text-neutral-400">
          {[item.author, item.year, ...item.genres.slice(0, 2)].filter(Boolean).join(" · ")}
        </p>
        <GoodreadsRating rating={item.goodreadsRating} />
      </div>
      <div className={`flex shrink-0 flex-col items-end ${edit ? "gap-1 sm:flex-row sm:items-center sm:gap-4" : ""}`}>
        <Score size="sm" score={rankToScore(item.rank, items.length)} />
        {edit?.(item)}
        {viewerAction?.(item)}
      </div>
    </SortableRow>
  ));
  return (
    <>
      {large && (
        <input
          type="search"
          value={search}
          placeholder="Find a book or author in this list…"
          aria-label="Search ranked books"
          onChange={(event) => { setSearch(event.target.value); setLimit(pageSize); }}
          className="mb-3 h-11 w-full rounded-xl border border-(--border) bg-(--surface) px-4 outline-none focus:border-(--accent-soft)"
        />
      )}
      {!visible.length && <p role="status" className="text-sm text-neutral-400">No matching books in this list.</p>}
      {move ? (
        <SortableRanking
          ids={visible.map((item) => item.id)}
          labels={visible.map(screenTitleLabel)}
          ties={visible.map((item) => item.rank)}
          onMove={async (id, index) => {
            if (partialTie && index === visible.length - 1) {
              return { error: "Select “Show more books” to move below this tie." };
            }
            // Keep the moved book visible even when it leaves the last tie.
            if (large && index >= limit) setLimit(index + 1);
            return move(id, index);
          }}
          className="flex flex-col gap-2"
        >
          {entries}
        </SortableRanking>
      ) : (
        <ol className="flex flex-col gap-2">{entries}</ol>
      )}
      {visible.length < matches.length && (
        <button
          type="button"
          className="mt-3 w-full rounded-xl border border-(--border) py-3 text-sm font-semibold text-(--accent-soft)"
          onClick={() => setLimit(visible.length + pageSize)}
        >
          Show more books · {visible.length} of {matches.length}
        </button>
      )}
      <SeasonCredit items={items} />
    </>
  );
}
