"use client";

import { useEffect, useState } from "react";
import { searchSongs, type SearchResult } from "@/lib/ranking/actions";
import type { SongOption, SongRanks } from "@/lib/ranking/catalog";

export type Catalog = { songs: SongOption[]; ranks: SongRanks; sessionId: number | null };

export function normalize(value: string) {
  return value.trim().toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ");
}

export function filterSongs(songs: SongOption[], filter: string) {
  if (!filter) return songs;
  return songs.filter((song) =>
    [song.title, song.album, song.primaryArtist].some((value) =>
      value && normalize(value).includes(filter),
    ),
  );
}

export function withRanks(songs: SongOption[], ranks: SongRanks): SearchResult[] {
  return songs.map((song) => {
    const ranked = ranks[song.key];
    return { ...song, songId: ranked?.songId ?? song.songId, rank: ranked?.rank ?? null };
  });
}

type Result = { query: string; sessionId?: number | null; songs?: SearchResult[] | null };

// A blank query means the caller has enough local results or is closed.
export function useSongSearch(query: string, sessionId?: number | null) {
  const [result, setResult] = useState<Result>();
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let cancelled = false;
    const slow = setTimeout(() => setResult({ query: q, sessionId }), 500);
    const id = setTimeout(async () => {
      const songs = await searchSongs(q).catch(() => null);
      clearTimeout(slow);
      if (!cancelled) setResult({ query: q, sessionId, songs });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(id);
      clearTimeout(slow);
    };
  }, [q, sessionId]);

  const current = result?.query === q && result.sessionId === sessionId ? result : undefined;
  if (!q || current?.songs) return { songs: current?.songs ?? [], message: "" };
  if (current?.songs === null) return { songs: [], message: "Search is unavailable. Try again." };
  return { songs: [], message: current && sessionId !== undefined ? "Checking more credits…" : "Searching…" };
}
