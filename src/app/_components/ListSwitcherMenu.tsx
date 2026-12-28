"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  searchArtistsAction,
  selectArtist,
  selectList,
} from "@/lib/ranking/actions";
import { ListAvatar } from "./ListAvatar";

type Item = { key: string; label: string; pictures: string[] };
type ArtistHit = { id: number; name: string; picture: string | null; fans: number };

function fmtFans(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K fans`;
  return `${n} fans`;
}

export function ListSwitcherMenu({
  current,
  artists,
  allPictures,
}: {
  current: Item;
  artists: Item[];
  /** pictures of every artist you rank — the All songs collage */
  allPictures: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ArtistHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const ref = useRef<HTMLDivElement>(null);

  // Debounced artist search (Deezer, cached server-side).
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const id = setTimeout(async () => {
      setSearching(true);
      try {
        setHits(await searchArtistsAction(q));
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  const go = (label: string, action: () => Promise<void>) => {
    setOpen(false);
    setQuery("");
    setHits([]);
    setPendingLabel(label);
    startTransition(async () => {
      await action();
      // Stay on the current page (rank, list, games) — it re-renders for the
      // newly selected list.
      router.refresh();
    });
  };

  const lists: Item[] = [...artists, { key: "all", label: "All songs", pictures: allPictures }];
  const shown = isPending && pendingLabel ? { ...current, label: pendingLabel } : current;
  const mineIds = new Set(artists.map((a) => a.label.toLowerCase()));

  return (
    <div ref={ref} className="min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex max-w-full items-center gap-2 rounded-full border border-(--border) bg-(--surface) py-1 pl-1 pr-3 text-sm font-semibold hover:border-(--accent-soft)"
      >
        <ListAvatar
          pictures={isPending ? [] : shown.pictures}
          label={shown.label}
          collage={!isPending && shown.key === "all"}
        />
        <span className="max-w-[12rem] truncate">{shown.label}</span>
        {isPending ? (
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-(--accent-soft) border-t-transparent" />
        ) : (
          <span className="text-(--muted)">▾</span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-2 max-h-[55dvh] w-full max-w-xs overflow-y-auto rounded-xl border border-(--border) bg-(--surface) shadow-2xl">
          <div className="max-h-56 overflow-auto py-1">
            {lists.map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() =>
                  l.key === current.key ? setOpen(false) : go(l.label, () => selectList(l.key))
                }
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-(--surface-2)"
              >
                <ListAvatar pictures={l.pictures} label={l.label} collage={l.key === "all"} />
                <span className="flex-1 truncate">{l.label}</span>
                {l.key === current.key && <span className="text-(--accent-soft)">✓</span>}
              </button>
            ))}
          </div>
          <div className="border-t border-(--border) p-2">
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) setHits([]);
              }}
              placeholder="+ Rank a new artist..."
              autoFocus
              className="w-full rounded-lg border border-(--border) bg-(--background) px-3 py-2 text-base sm:text-sm outline-none focus:border-(--accent) placeholder:text-(--muted)"
            />
            {!query.trim() && (
              <Link
                href="/artists"
                prefetch={false}
                onClick={() => setOpen(false)}
                className="block px-2 pt-3 pb-1 text-sm font-medium text-(--accent-soft) hover:underline"
              >
                Browse artists A–Z →
              </Link>
            )}
            {query.trim() && (
              <div className="mt-1 max-h-64 overflow-auto">
                {searching && hits.length === 0 && (
                  <div className="p-2 text-center text-xs text-(--muted)">searching...</div>
                )}
                {!searching && hits.length === 0 && (
                  <div className="p-2 text-center text-xs text-(--muted)">no artists found</div>
                )}
                {hits.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => go(a.name, () => selectArtist(a.id))}
                    className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-(--surface-2)"
                  >
                    <ListAvatar pictures={a.picture ? [a.picture] : []} label={a.name} />
                    <span className="flex-1 truncate">{a.name}</span>
                    <span className="shrink-0 text-[11px] text-(--muted)">
                      {mineIds.has(a.name.toLowerCase()) ? "yours" : fmtFans(a.fans)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
