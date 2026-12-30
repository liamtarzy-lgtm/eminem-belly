"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@/lib/analytics";
import { appendTitlePage, type TitlePage } from "@/lib/screen/paging";
import { inGenre, withScreenRanks } from "@/lib/screen/placement";
import { anthologyFor, baseScreenId } from "@/lib/screen/seasons";
import { bookMatchKey } from "@/lib/books/identity";
import { screenLabel, screenPath, screenTitleLabel, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";
import { Poster } from "./Poster";
import { TrailerButton } from "./ScreenPreview";

type Props = {
  kind: ScreenKind;
  genre: string | null;
  picks: TitlePage;
  ranking: ScreenTitle[];
  showRanks: boolean;
  queue: ScreenTitle[];
  onPick: (item: ScreenTitle) => void;
  disabled: boolean;
};

const gridBatch = 15;

export function TitlePicker(props: Props) {
  const { kind, genre } = props;
  const [text, setText] = useState("");
  // Someone can paste into the server-rendered field before onChange is attached.
  const readInitialSearch = useCallback((input: HTMLInputElement | null) => {
    if (input?.value) setText(input.value);
  }, []);
  const query = text.trim();
  const label = screenLabel(kind);

  return (
    <section className="mt-5">
      <label className="flex items-center gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 focus-within:border-(--accent-soft)">
        <svg
          aria-hidden
          className="shrink-0 text-neutral-400"
          width="19"
          height="19"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
        >
          <circle cx="10" cy="10" r="7" />
          <path strokeLinecap="round" d="m15 15 6 6" />
        </svg>
        <input
          ref={readInitialSearch}
          type="search"
          aria-label={`Search ${label}`}
          placeholder={kind === "books" ? "Search by title or author…" : `Search ${genre ? genre + " " : ""}${label}…`}
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="h-12 min-w-0 flex-1 text-base outline-none placeholder:text-(--muted)"
        />
      </label>

      <TitleResults key={query} {...props} query={query} />
    </section>
  );
}

// Keep the input mounted while replacing the results and canceling any
// pending requests when the search changes.
function TitleResults({ kind, genre, query, picks, ranking, showRanks, queue, onPick, disabled }: Props & { query: string }) {
  const [page, setPage] = useState<TitlePage>(query ? { items: [], nextOffset: 0 } : picks);
  const [limit, setLimit] = useState(gridBatch);
  const [status, setStatus] = useState<"idle" | "loading" | "error">(query ? "loading" : "idle");
  const end = useRef<HTMLDivElement>(null);
  const { items, nextOffset } = page;
  const buffered = limit < items.length;
  const more = buffered || nextOffset !== null;
  const loading = status === "loading" && !items.length;

  useEffect(() => {
    if (status !== "loading" || nextOffset === null) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ kind, offset: String(nextOffset) });
      if (query) params.set("q", query);
      if (genre) params.set("genre", genre);
      try {
        const response = await fetch(`/api/screen?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const batch: ScreenTitle[] = await response.json();
        if (controller.signal.aborted) return;
        const header = response.headers.get("X-Next-Offset");
        const next = appendTitlePage(page, {
          items: batch, nextOffset: header === null ? null : Number(header),
        });
        if (query && !next.items.length && next.nextOffset === null) {
          track("search_failed", { kind, source: "search", reason: "empty" });
        }
        setPage(next);
        // A genre filter may exclude this entire search batch.
        setStatus(!next.items.length && next.nextOffset !== null ? "loading" : "idle");
      } catch {
        if (controller.signal.aborted) return;
        if (query) track("search_failed", { kind, source: "search", reason: "error" });
        setStatus("error");
      }
    }, query && nextOffset === 0 ? 320 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [kind, genre, query, nextOffset, page, status]);

  useEffect(() => {
    const target = end.current;
    if (!target || status !== "idle" || !more) return;
    // Recheck after every batch, even when the grid still fits on screen.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (buffered) setLimit(limit + gridBatch);
      else setStatus("loading");
    }, { rootMargin: "600px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [buffered, limit, more, status]);

  const placed = new Set(ranking.map((item) => baseScreenId(item.id)));
  const ranks = new Map(
    withScreenRanks(ranking.filter((item) => inGenre(item, genre))).map((item) => [item.id, item]),
  );
  const matchWork = kind === "books" ? bookMatchKey([...ranking, ...queue, ...items]) : (item: ScreenTitle) => item.id;
  const books = kind === "books" ? new Map(Array.from(ranks.values(), (item) => [matchWork(item), item])) : null;
  const waiting = new Map(queue.map((item) => [matchWork(item), item]));
  const visible = items.slice(0, limit);

  return (
    <>
      <div className="mt-7 mb-4 flex items-center justify-between gap-3">
        <h2
          aria-live="polite"
          className="text-xs font-semibold tracking-[0.15em] text-neutral-400 uppercase"
        >
          {loading ? "Searching…" : query ? "Search results" : "Popular picks"}
        </h2>
        <a
          className="text-xs text-neutral-400 hover:underline"
          href={books ? "https://openlibrary.org/" : "https://www.stremio.com/"}
          target="_blank"
          rel="noreferrer"
        >
          Data by {books ? "Open Library" : "Cinemeta"}
        </a>
      </div>
      {loading ? (
        <div aria-hidden className="grid grid-cols-3 gap-3 sm:grid-cols-5 sm:gap-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-(--surface)" />
          ))}
        </div>
      ) : !visible.length && !more ? (
        <p
          role="status"
          className="rounded-xl border border-dashed border-(--border) p-8 text-center text-sm text-neutral-400"
        >
          {!query
            ? "Popular picks are unavailable. Search for a favorite above."
            : `No matches${genre ? " in " + genre : ""}. Try a different title.`}
          {genre && (
            <Link href={screenPath(kind, null)} className="mt-2 block text-(--accent-soft)">
              Browse all genres →
            </Link>
          )}
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-5 sm:gap-x-5 sm:gap-y-6">
          {visible.map((item) => {
            const current = ranks.get(item.id) ?? books?.get(matchWork(item));
            const queued = waiting.get(matchWork(item));
            const ranked = !!current || placed.has(item.id);
            const anthology = kind === "shows" && anthologyFor(item.id);
            const name = screenTitleLabel(item);
            // A re-rank with no visible opponent would silently drop a hidden tie.
            const rerank = !anthology && current && ranks.size > 1;
            const rank = showRanks && current && `${current.tied ? "tied at " : ""}#${current.rank}`;
            return (
              <li key={item.id} className="relative">
                <button
                  type="button"
                  disabled={disabled || (ranked && !anthology && !rerank)}
                  aria-label={
                    anthology
                      ? `Choose a season or the series for ${name}`
                      : rerank
                        ? `Re-rank ${name}${rank ? `, currently ${rank}` : ""}`
                        : ranked
                          ? `${name} already ranked${rank ? " " + rank : ""}`
                          : `Rank ${name}`
                  }
                  onClick={() => onPick(current ?? queued ?? item)}
                  className="group block w-full rounded-xl text-left enabled:cursor-pointer focus-visible:outline-(--accent-soft)"
                >
                  <span className="relative block">
                    <Poster item={item} />
                    <span
                      className={`absolute right-1.5 bottom-1.5 grid h-7 min-w-7 place-items-center rounded-full border border-white/25 px-1.5 font-medium text-white shadow-lg transition ${ranked ? "bg-(--accent) text-xs font-semibold tabular-nums" : "bg-black/75 group-hover:bg-(--accent)"}`}
                    >
                      {showRanks && current ? `${current.tied ? "T-" : "#"}${current.rank}` : ranked ? "✓" : "+"}
                    </span>
                  </span>
                  <span className="mt-2 line-clamp-2 text-sm leading-snug font-semibold sm:text-base">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-neutral-400">
                    {item.author ?? (item.year && `${item.year} · `)}
                    {item.author && ranked && " · "}
                    {anthology ? (
                      <span className="font-medium text-neutral-300">Seasons ▾</span>
                    ) : rerank ? (
                      <span className="font-medium text-(--accent-soft)">Re-rank ↻</span>
                    ) : ranked ? "Ranked" : item.genres[0]}
                  </span>
                </button>
                <TrailerButton kind={kind} item={item} source={query ? "search" : "rank"} className="top-1.5 left-1.5" />
              </li>
            );
          })}
        </ul>
      )}
      {more && (
        <div ref={end} className="mt-4 min-h-6 text-center text-sm text-neutral-400">
          {status === "loading" && !loading && <p role="status">Loading more titles…</p>}
          {status === "error" && (
            <p role="alert">
              Couldn’t load {items.length ? "more titles" : "results"}.{" "}
              <button type="button" onClick={() => setStatus("loading")}
                className="min-h-11 px-2 font-semibold text-(--accent-soft) hover:underline">
                Try again
              </button>
            </p>
          )}
        </div>
      )}
    </>
  );
}
