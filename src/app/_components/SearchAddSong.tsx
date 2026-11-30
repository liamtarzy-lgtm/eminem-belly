"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  searchSongs,
  startInsertion,
  startInsertionFromDeezer,
  startRecompare,
  type SearchResult,
} from "@/lib/ranking/actions";
import { SongImage } from "./SongImage";
import { PlayPreview } from "./PlayPreview";

export function SearchAddSong({ placeholder }: { placeholder: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [pendingSong, setPendingSong] = useState<SearchResult | null>(null);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setOpen(false);
      setSearching(false);
      return;
    }
    setSearching(true);
    const id = setTimeout(async () => {
      const songs = await searchSongs(q);
      setResults(songs);
      setSearching(false);
      setOpen(true);
    }, 220);
    return () => clearTimeout(id);
  }, [query]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  const reset = () => {
    setQuery("");
    setResults([]);
    setOpen(false);
    setSearching(false);
    inputRef.current?.blur();
  };

  const onPick = (song: SearchResult) => {
    setPendingSong(song);
    reset();
    // Everything — the action AND the page refresh that renders the new
    // matchup — runs inside one transition, so isPending stays true (and
    // the loading pill stays up) until the new comparison is on screen.
    startTransition(async () => {
      // Already-ranked songs get re-ranked: pulled out of the list and
      // re-inserted via a fresh set of comparisons.
      if (song.rank !== null && song.songId) await startRecompare(song.songId);
      else if (song.songId) await startInsertion(song.songId);
      else if (song.deezerId) await startInsertionFromDeezer(song.deezerId);
      // This component only lives on "/", so one refresh re-renders the
      // matchup (push("/") + refresh() rendered the page twice).
      router.refresh();
    });
  };

  const loading = isPending && pendingSong;

  return (
    <div className="relative" ref={containerRef}>
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") reset();
          }}
          placeholder={placeholder}
          className="w-full rounded-lg border border-(--border) bg-(--surface) px-4 py-3 pr-10 outline-none focus:border-(--accent) placeholder:text-(--muted)"
        />
        {query && (
          <button
            type="button"
            onClick={reset}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-(--muted) hover:bg-(--surface-2) hover:text-foreground"
          >
            ✕
          </button>
        )}
      </div>
      {loading && (
        <div
          role="status"
          className="mt-2 flex items-center gap-2 rounded-lg border border-(--accent)/40 bg-(--accent)/10 px-3 py-2 text-sm"
        >
          <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-(--accent-soft) border-t-transparent" />
          <span className="truncate">
            {pendingSong.rank !== null ? "Re-ranking" : "Adding"}{" "}
            <span className="font-semibold">{pendingSong.title}</span>…
          </span>
        </div>
      )}
      {open && query.trim() && (
        <div className="absolute left-0 right-0 top-full mt-2 z-30 max-h-96 overflow-auto rounded-lg border border-(--border) bg-(--surface) shadow-xl">
          {searching && (
            <div className="p-3 text-center text-sm text-(--muted)">
              searching...
            </div>
          )}
          {!searching && results.length === 0 && (
            <div className="p-3 text-center text-sm text-(--muted)">
              no matches
            </div>
          )}
          {results.map((song) => (
            <div
              key={song.key}
              className="flex w-full items-center gap-3 border-b border-(--border) px-3 py-2 last:border-b-0 hover:bg-(--surface-2)"
            >
              {/* Cover + play: separate from the pick button (no nested buttons). */}
              <div className="relative shrink-0">
                <SongImage song={song} size="sm" />
                {song.hasPreview && (
                  <PlayPreview
                    songId={song.songId ?? undefined}
                    deezerId={song.songId === null ? (song.deezerId ?? undefined) : undefined}
                    hasPreview={song.hasPreview}
                    title={song.title}
                    artist={song.primaryArtist}
                    size="sm"
                    className="absolute inset-0 m-auto"
                  />
                )}
                {song.rank !== null && (
                  <span className="pointer-events-none absolute -left-1.5 -top-1.5 rounded-full bg-(--accent) px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none text-white shadow">
                    #{song.rank}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={isPending}
                onClick={() => onPick(song)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-50"
              >
                <div className="flex-1 min-w-0">
                  <div className="truncate font-medium">{song.title}</div>
                  <div className="truncate text-sm text-(--muted)">
                    {song.primaryArtist}
                    {song.isFeature && " · feature"}
                    {song.album && (
                      <span className="text-(--muted)/70"> · {song.album}</span>
                    )}
                  </div>
                </div>
                {isPending && pendingSong?.key === song.key ? (
                  <span className="shrink-0 text-xs text-(--muted)">
                    {song.rank !== null ? "loading..." : "adding..."}
                  </span>
                ) : song.rank !== null ? (
                  <span className="flex shrink-0 flex-col items-end leading-tight">
                    <span className="text-xs font-semibold tabular-nums text-foreground">
                      ranked #{song.rank}
                    </span>
                    <span className="text-[11px] text-(--accent-soft)">re-rank ↺</span>
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-(--accent-soft)">add +</span>
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
