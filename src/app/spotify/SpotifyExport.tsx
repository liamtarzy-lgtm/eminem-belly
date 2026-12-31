"use client";

import { useEffect, useRef, useState } from "react";
import { defaultPlaylistSize, parsePlaylistSize } from "@/lib/playlist-size";
import type { PlaylistSong } from "@/lib/apple/types";
import { disconnectSpotify, spotifyCreate, spotifyMatch } from "@/lib/spotify/actions";
import type { SpotifyTrack } from "@/lib/spotify/api";

export function Disconnect({ accountId, source, clearOnly }: { accountId: string; source: string; clearOnly?: boolean }) {
  return (
    <form action={disconnectSpotify.bind(null, accountId, source)} onSubmit={() => {
      try {
        const prefix = `songranker.spotify.order:${encodeURIComponent(accountId)}:`;
        for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
      } catch { /* A browser storage restriction must not block sign-out. */ }
    }}>
      <button className="min-h-11 text-sm text-neutral-300 underline hover:text-white">
        {clearOnly ? "Clear local Spotify orders" : "Disconnect Spotify"}
      </button>
    </form>
  );
}

const primary = "w-full rounded-xl bg-(--accent) px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";
const field = "mt-1 block w-full rounded-lg border border-(--border) bg-background p-3 text-base";

export function SpotifyExport({ accountId, connectionId, name, songs, saved }: {
  accountId: string; connectionId: string; name: string; songs: PlaylistSong[]; saved: boolean;
}) {
  const total = Math.min(songs.length, 10000);
  const [count, setCount] = useState(defaultPlaylistSize(total, saved));
  const [title, setTitle] = useState(name.slice(0, 100));
  const [matches, setMatches] = useState<(SpotifyTrack | null)[]>();
  const [progress, setProgress] = useState<number>();
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ url: string; added: number; complete: boolean }>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  useEffect(() => () => request.current?.abort(), []);

  async function review(data: FormData) {
    const size = parsePlaylistSize(String(data.get("count")), total);
    if (!size || request.current) return;
    setCount(size);
    const controller = new AbortController();
    request.current = controller;
    setProgress(0);
    setError("");
    const checked: (SpotifyTrack | null)[] = [];
    try {
      for (let start = 0; start < size; start += 10) {
        const result = await spotifyMatch(accountId, connectionId, songs.slice(start, Math.min(start + 10, size)));
        if (controller.signal.aborted) return;
        if ("error" in result) return setError(result.error);
        checked.push(...result);
        setProgress(checked.length);
      }
      setMatches(checked);
    } catch {
      setError("Couldn’t check these songs. Please try again.");
    } finally {
      setProgress(undefined);
      request.current = null;
    }
  }

  const ids = matches?.flatMap(track => track ? [track.id] : []) ?? [];
  async function create() {
    if (submitting.current || !ids.length || !title.trim()) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await spotifyCreate(accountId, connectionId, title.trim(), ids);
      if ("error" in result) setError(result.error);
      else setCreated(result);
    } catch {
      setError("Couldn’t confirm creation. Check your Spotify library before trying again to avoid a duplicate.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  if (created) return (
    <div role="status" className="space-y-4 rounded-xl bg-(--surface) p-5">
      <p>{created.complete ? `Created “${title.trim()}” with ${created.added} ${created.added === 1 ? "song" : "songs"}.`
        : `Spotify created the playlist but only confirmed ${created.added} of ${ids.length} songs. Check your library before trying again.`}</p>
      <a href={created.url} target="_blank" rel="noreferrer" className="font-semibold underline">Open in Spotify ↗</a>
    </div>
  );
  return (
    <section className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-4 text-sm">
      <label className="block">Playlist name
        <input className={field} required maxLength={100} value={title} disabled={saving} onChange={e => setTitle(e.target.value)} />
      </label>
      {matches ? (
        <>
          <p>{ids.length} of {matches.length} matched. Unmatched songs will be skipped.</p>
          <ol className="max-h-[40dvh] divide-y divide-(--border) overflow-y-auto">
            {matches.map((match, i) => (
              <li key={i} className="py-2 wrap-anywhere">
                {i + 1}. {match ? (
                  <a href={`https://open.spotify.com/track/${match.id}`} target="_blank" rel="noreferrer" className="hover:underline">
                    {match.title}{match.explicit && " (Explicit)"} · {match.artist} ↗
                  </a>
                ) : <span className="text-amber-200">{songs[i].title} · {songs[i].artist} — No match</span>}
              </li>
            ))}
          </ol>
          <button className={primary} disabled={saving || !title.trim() || !ids.length} onClick={create}>
            {saving ? "Creating…" : "Create private playlist"}
          </button>
          <button className="w-full py-2 font-semibold" disabled={saving} onClick={() => { setMatches(undefined); setError(""); }}>
            Change selection
          </button>
        </>
      ) : (
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          void review(new FormData(event.currentTarget));
        }}>
          <label className="block">Number of {saved ? "saved" : "top"} songs to include (1–{total})
            <input className={field} type="number" name="count" required min={1} max={total} inputMode="numeric"
              disabled={progress !== undefined} defaultValue={count} />
          </label>
          <p className="text-neutral-300">Spotify will search for these songs by title and artist. Review the matches before creating your playlist.</p>
          {progress === undefined ? (
            <button className={primary} disabled={!title.trim()}>Review songs</button>
          ) : (
            <div className="flex items-center justify-between">
              <span role="status">Checking songs… {progress} of {count}</span>
              <button type="button" className="min-h-11 font-semibold" onClick={() => request.current?.abort()}>Cancel</button>
            </div>
          )}
        </form>
      )}
      {error && <p role="alert" className="text-amber-200">{error}</p>}
    </section>
  );
}
