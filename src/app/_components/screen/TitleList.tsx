"use client";

import { useState } from "react";
import { bookWords } from "@/lib/books/identity";
import { rankToScore } from "@/lib/score";
import { withScreenRanks } from "@/lib/screen/placement";
import type { ScreenKind, ScreenTitle } from "@/lib/screen/types";
import { GoodreadsRating } from "./Goodreads";
import { Score } from "../ScoreBadge";
import { Poster, SeasonCredit } from "./Poster";
import { TrailerButton } from "./ScreenPreview";

const pageSize = 50;

export function TitleList({
  kind,
  items,
  viewerAction,
  edit,
}: {
  kind: ScreenKind;
  items: ScreenTitle[];
  viewerAction?: (item: ScreenTitle) => React.ReactNode;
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
  const visible = large ? matches.slice(0, limit) : matches;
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
      <ol className="flex flex-col gap-2">
        {visible.map((item) => (
          <li
            key={item.id}
            className="flex items-center gap-2.5 rounded-xl bg-(--surface) p-2.5 sm:gap-4 sm:px-4"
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
            <div className="flex shrink-0 flex-col items-end">
              <Score size="sm" score={rankToScore(item.rank, items.length)} />
              {viewerAction?.(item)}
            </div>
            {edit?.(item)}
          </li>
        ))}
      </ol>
      {visible.length < matches.length && (
        <button
          type="button"
          className="mt-3 w-full rounded-xl border border-(--border) py-3 text-sm font-semibold text-(--accent-soft)"
          onClick={() => setLimit(limit + pageSize)}
        >
          Show more books · {visible.length} of {matches.length}
        </button>
      )}
      <SeasonCredit items={items} />
    </>
  );
}
