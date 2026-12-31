"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { track } from "@/lib/analytics";
import type { SongOption, SongRanks } from "@/lib/ranking/catalog";
import { SongResults } from "./SongResults";
import { useSongPicker } from "./useSongPicker";
import { filterSongs, normalize, useSongSearch, withRanks, type Catalog } from "./useSongSearch";

export type BrowseArtist = { key: string; name: string; sessionId: number | null };
type Props = {
  artist: BrowseArtist;
  catalog?: Catalog;
  onCatalog: (catalog: Catalog) => void;
  disabled: boolean;
  onOpen: () => void;
  accountId: string | null;
};

const pageSize = 20;

export function BrowseSongs({ artist, catalog, onCatalog, disabled, onOpen, accountId }: Props) {
  const router = useRouter();
  const changed = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const ready = catalog && catalog.sessionId === artist.sessionId;
  const picker = useSongPicker(accountId, ({ ranks }) => {
    if (catalog && ranks) onCatalog({ ...catalog, ranks });
    changed.current = true;
  });

  // A shared song can open the catalog directly. Consume the fragment
  // once, and only in the artist list that the recipient selected.
  useEffect(() => {
    if (window.location.hash !== `#browse-${artist.key}`) return;
    const frame = requestAnimationFrame(() => {
      if (!dialog.current || window.location.hash !== `#browse-${artist.key}`) return;
      window.history.replaceState(null, "", location.pathname + location.search);
      setOpen(true);
      dialog.current.showModal();
    });
    return () => cancelAnimationFrame(frame);
  }, [artist.key]);

  useEffect(() => {
    if (!open || ready || error) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ list: artist.key });
    // A new matchup may mean the viewer finished ranking a song. Refresh
    // only the small map of positions and reuse the cached catalog.
    if (catalog) params.set("ranksOnly", "1");
    async function load() {
      try {
        const response = await fetch(`/api/songs?${params}`, {
          signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const data: { songs?: SongOption[]; ranks: SongRanks } = await response.json();
        const songs = catalog?.songs ?? data.songs;
        if (!songs || !data.ranks) throw new Error();
        if (!controller.signal.aborted) onCatalog({ songs, ranks: data.ranks, sessionId: artist.sessionId });
      } catch {
        if (!controller.signal.aborted) {
          track("search_failed", { kind: "songs", source: "search", reason: "request" });
          setError("Couldn’t load these songs.");
        }
      }
    }
    load();
    return () => controller.abort();
  }, [open, ready, error, artist.key, artist.sessionId, catalog, onCatalog]);

  const filter = normalize(query);
  const filtered = open && ready ? filterSongs(catalog.songs, filter) : [];
  const remote = useSongSearch(
    open && ready && !filtered.length && filter.length >= 3 ? query : "",
    artist.sessionId,
  );
  const total = filtered.length || remote.songs.length;
  const start = page * pageSize;
  const visible = catalog && filtered.length
    ? withRanks(filtered.slice(start, start + pageSize), catalog.ranks)
    : remote.songs.slice(start, start + pageSize).map((song) => ({
        ...song, ...catalog?.ranks[song.key], ranked: song.ranked || !!catalog?.ranks[song.key],
      }));

  return (
    <>
      <div className="min-w-0">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`Browse songs by ${artist.name}`}
          disabled={disabled}
          className="flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-lg px-1 text-[13px] font-medium text-neutral-300 transition-colors hover:text-foreground focus-visible:outline-(--accent-soft) disabled:opacity-50 sm:text-sm"
          onClick={() => {
            onOpen();
            setError("");
            setQuery("");
            setPage(0);
            setOpen(true);
            dialog.current?.showModal();
          }}
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden className="size-4 shrink-0 text-(--accent-soft)">
            <path d="M7 5h10M7 10h10M7 15h10M3 5h.2M3 10h.2M3 15h.2" />
          </svg>
          <span className="truncate">Browse <span className="hidden sm:inline">songs by </span>{artist.name}</span>
        </button>
      </div>
      <dialog
        ref={dialog}
        data-song-dialog
        aria-labelledby="song-browser-title"
        onCancel={(event) => { if (picker.pending) event.preventDefault(); }}
        onClose={() => {
          setOpen(false);
          if (changed.current) {
            changed.current = false;
            router.refresh();
          }
        }}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl border border-(--border) bg-background text-left text-foreground shadow-2xl backdrop:bg-black/80 open:flex open:flex-col"
      >
        <header className="space-y-3 border-b border-(--border) p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="song-browser-title" className="text-xl font-bold tracking-tight wrap-anywhere">
              Songs by {artist.name}
            </h2>
            <button
              type="button"
              aria-label="Close"
              disabled={picker.pending}
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-(--surface-2) text-xl hover:bg-(--border)"
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </div>
          <input
            type="search"
            aria-label="Filter songs"
            placeholder="Filter by song or album…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
            className="w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 outline-none focus:border-(--accent-soft)"
          />
        </header>
        <div key={query + ":" + page} className="min-h-0 overflow-y-auto overscroll-contain">
          {error ? (
            <p role="alert" className="p-8 text-center text-sm text-neutral-400">
              {error}{" "}
              <button type="button" className="text-(--accent-soft) hover:underline" onClick={() => setError("")}>
                Try again
              </button>
            </p>
          ) : !ready || !visible.length ? (
            <p role="status" className="p-8 text-center text-sm text-neutral-400">
              {!ready ? "Loading songs…" : remote.message || (filter ? "No matching songs." : "No songs available.")}
            </p>
          ) : (
            <SongResults
              songs={visible}
              artistName={artist.name}
              disabled={picker.pending}
              onPick={(song) => picker.pick(song, artist.key)}
            />
          )}
        </div>
        {total > pageSize && (
          <div className="flex items-center justify-between border-t border-(--border) px-3 py-1 text-sm">
            <button
              type="button"
              disabled={page === 0}
              className="min-h-10 cursor-pointer text-(--accent-soft) disabled:text-(--muted)"
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span role="status" className="text-xs tabular-nums text-neutral-400">
              {start + 1}–{start + visible.length} of {total}
            </span>
            <button
              type="button"
              disabled={start + pageSize >= total}
              className="min-h-10 cursor-pointer text-(--accent-soft) disabled:text-(--muted)"
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
        {picker.notice}
      </dialog>
      {picker.dialog}
    </>
  );
}
