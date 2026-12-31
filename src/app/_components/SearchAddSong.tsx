"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { track, trackPlacement } from "@/lib/analytics";
import { pickSong, type SearchResult } from "@/lib/ranking/actions";
import { BrowseSongs, type BrowseArtist } from "./BrowseSongs";
import { SongResults } from "./SongResults";
import { useSongPicker } from "./useSongPicker";
import { AppleMusicButton } from "./AppleMusicButton";
import { filterSongs, normalize, useSongSearch, withRanks, type Catalog } from "./useSongSearch";

function matchingSongs(catalog: Catalog | undefined, query: string) {
  const filter = normalize(query);
  if (!catalog || !filter) return { songs: [], exact: false };
  const matches = filterSongs(catalog.songs, filter);
  const exact = matches.findIndex((song) => normalize(song.title) === filter);
  // An album or artist match can otherwise push an exact title off screen.
  if (exact > 0) matches.unshift(matches.splice(exact, 1)[0]);
  return { songs: withRanks(matches.slice(0, 20), catalog.ranks), exact: exact >= 0 };
}

function mergeHits(local: SearchResult[], remote: SearchResult[]) {
  if (!local.length || !remote.length) return local.length ? local : remote;
  // The same recording may also be returned under a different release ID.
  const recording = (song: SearchResult) => normalize(`${song.title}|${song.primaryArtist}`);
  const keys = new Set(local.map((song) => song.key));
  const titles = new Set(local.map(recording));
  return [...local, ...remote.filter((song) => !keys.has(song.key) && !titles.has(recording(song)))];
}

export function SearchAddSong({ artist, accountId, appleMusic, spotify }: {
  artist: BrowseArtist | null; accountId: string | null; appleMusic: boolean; spotify: boolean;
}) {
  const placeholder = artist
    ? `Search for a song by ${artist.name}…`
    : "Search for any song…";
  const router = useRouter();
  const [query, setQuery] = useState("");
  // Search and Browse share one artist's catalog. The page keys this
  // component by list, so switching artists releases the previous catalog.
  const [catalog, setCatalog] = useState<Catalog>();
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const [pendingSong, setPendingSong] = useState<SearchResult | null>(null);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const local = matchingSongs(catalog?.sessionId === artist?.sessionId ? catalog : undefined, query);
  const remote = useSongSearch(open && !local.exact ? query : "", artist?.sessionId, local.songs.length > 0);
  const songs = mergeHits(local.songs, remote.songs);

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
    setOpen(false);
    setError("");
    inputRef.current?.blur();
  };

  const picker = useSongPicker(accountId, () => {
    reset();
    router.refresh();
  });

  const onPick = (song: SearchResult) => {
    if (!artist) {
      picker.pick(song);
      return;
    }
    setPendingSong(song);
    reset();
    // Everything — the action AND the page refresh that renders the new
    // matchup — runs inside one transition, so isPending stays true (and
    // the loading pill stays up) until the new comparison is on screen.
    startTransition(async () => {
      try {
        const result = await pickSong(artist.key, song.songId, song.deezerId, song.rank !== null || !!song.ranked);
        if (result.error) {
          track("ranking_error", { kind: "songs", source: "search", reason: "save" });
          setError(result.error);
        } else {
          if (result.count) trackPlacement("songs", result.count, artist.key, "search");
          router.refresh();
        }
      } catch {
        track("ranking_error", { kind: "songs", source: "search", reason: "save" });
        setError("Couldn’t start the comparison. Try again.");
      }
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
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setError("");
          }}
          onFocus={() => setOpen(true)}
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
      {(artist || ((appleMusic || spotify) && accountId)) && (
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center justify-center gap-x-2 sm:gap-x-4">
          {artist && (
            <BrowseSongs
              artist={artist}
              catalog={catalog}
              onCatalog={setCatalog}
              accountId={accountId}
              onOpen={reset}
              disabled={isPending}
            />
          )}
          {artist && appleMusic && accountId && <span aria-hidden className="h-3.5 w-px shrink-0 bg-(--border)" />}
          {appleMusic && accountId && (
            <AppleMusicButton key={accountId} accountId={accountId} disabled={isPending} onOpen={reset} />
          )}
          {spotify && accountId && (
            <Link href="/spotify" prefetch={false} className="inline-flex min-h-11 items-center px-1 text-[13px] font-medium text-neutral-300 hover:text-foreground sm:text-sm">
              Spotify
            </Link>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-(--accent-soft)">{error}</p>}
      {loading && (
        <div
          role="status"
          className="mt-2 flex items-center gap-2 rounded-lg border border-(--accent)/40 bg-(--accent)/10 px-3 py-2 text-sm"
        >
          <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-(--accent-soft) border-t-transparent" />
          <span className="truncate">
            {pendingSong.rank !== null || pendingSong.ranked ? "Re-ranking" : "Adding"}{" "}
            <span className="font-semibold">{pendingSong.title}</span>…
          </span>
        </div>
      )}
      {open && query.trim() && (
        <div className="absolute left-0 right-0 top-full mt-2 z-30 max-h-96 overflow-auto text-left rounded-lg border border-(--border) bg-(--surface) shadow-xl">
          <SongResults songs={songs} artistName={artist?.name} onPick={onPick} disabled={isPending || picker.pending} />
          {(remote.message || !songs.length) && (
            <div role="status" className="sticky bottom-0 bg-(--surface) p-3 text-center text-sm text-(--muted)">
              {remote.message || "No matches"}
            </div>
          )}
        </div>
      )}
      {picker.dialog}
      {picker.notice}
    </div>
  );
}
