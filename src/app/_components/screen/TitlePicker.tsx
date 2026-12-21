"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { anthologyFor, baseScreenId } from "@/lib/screen/seasons";
import { screenPath, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";
import { Poster } from "./Poster";

type SearchResult = { query: string; items: ScreenTitle[] | null };

export function TitlePicker({
  kind,
  genre,
  picks,
  ranking,
  onPick,
  disabled,
}: {
  kind: ScreenKind;
  genre: string | null;
  picks: ScreenTitle[];
  ranking: ScreenTitle[];
  onPick: (item: ScreenTitle) => void;
  disabled: boolean;
}) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [limit, setLimit] = useState(15);
  const query = text.trim();
  const label = kind === "shows" ? "TV shows" : "movies";

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ kind, q: query });
      if (genre) params.set("genre", genre);
      try {
        const response = await fetch(`/api/screen?${params}`, { signal: controller.signal });
        const items = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setResult({ query, items });
      } catch {
        if (!controller.signal.aborted) setResult({ query, items: null });
      }
    }, 320);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [kind, genre, query]);

  const loading = !!query && result?.query !== query;
  const items = query ? result?.items : picks;
  const placed = new Set(ranking.map((item) => baseScreenId(item.id)));
  const visible = items?.slice(0, limit) ?? [];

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
          type="search"
          aria-label={`Search ${label}`}
          placeholder={`Search ${genre ? genre + " " : ""}${label}…`}
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setLimit(15);
          }}
          className="h-12 min-w-0 flex-1 text-base outline-none placeholder:text-(--muted)"
        />
      </label>

      <div className="mt-7 mb-4 flex items-center justify-between gap-3">
        <h2
          aria-live="polite"
          className="text-xs font-semibold tracking-[0.15em] text-neutral-400 uppercase"
        >
          {loading ? "Searching…" : query ? "Search results" : "Popular picks"}
        </h2>
        <a
          className="text-xs text-neutral-400 hover:underline"
          href="https://www.stremio.com/"
          target="_blank"
          rel="noreferrer"
        >
          Data by Cinemeta
        </a>
      </div>
      {loading ? (
        <div aria-hidden className="grid grid-cols-3 gap-3 sm:grid-cols-5 sm:gap-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-(--surface)" />
          ))}
        </div>
      ) : !visible.length ? (
        <p
          role="status"
          className="rounded-xl border border-dashed border-(--border) p-8 text-center text-sm text-neutral-400"
        >
          {!query
            ? "Popular picks are unavailable. Search for a favorite above."
            : !items
              ? "Search is unavailable. Please try again."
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
            const ranked = placed.has(item.id);
            const anthology = kind === "shows" && anthologyFor(item.id);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={disabled || (ranked && !anthology)}
                  aria-label={
                    anthology
                      ? `Choose a season or the series for ${item.title}`
                      : ranked
                        ? `${item.title} already ranked`
                        : `Rank ${item.title}`
                  }
                  onClick={() => onPick(item)}
                  className="group block w-full rounded-xl text-left enabled:cursor-pointer focus-visible:outline-(--accent-soft)"
                >
                  <span className="relative block">
                    <Poster item={item} />
                    <span
                      className={`absolute right-1.5 bottom-1.5 grid size-7 place-items-center rounded-full border border-white/25 font-medium text-white shadow-lg transition ${ranked ? "bg-(--accent)" : "bg-black/75 group-hover:bg-(--accent)"}`}
                    >
                      {ranked ? "✓" : "+"}
                    </span>
                  </span>
                  <span className="mt-2 line-clamp-2 text-sm leading-snug font-semibold sm:text-base">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-neutral-400">
                    {anthology ? (
                      <span className="font-medium text-neutral-300">{item.year} · Seasons ▾</span>
                    ) : ranked ? (
                      "Ranked"
                    ) : (
                      [item.year, item.genres[0]].filter(Boolean).join(" · ")
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!loading && items && items.length > limit && (
        <button
          type="button"
          onClick={() => setLimit(limit + 15)}
          className="mx-auto mt-6 block rounded-full border border-(--border) px-5 py-2 text-sm font-medium hover:border-(--muted)"
        >
          Show more
        </button>
      )}
    </section>
  );
}
