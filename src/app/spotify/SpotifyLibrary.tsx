"use client";

import { useEffect, useRef, useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import { spotifyCreate, spotifyPlaylists, spotifyTracks } from "@/lib/spotify/actions";
import type { SpotifyTrack } from "@/lib/spotify/api";
import { SortableRanking, SortableRow } from "../_components/SortableRanking";

type Connection = { accountId: string; connectionId: string };
type Playlist = { id: string; name: string };
type Tracks = { songs: Map<string, SpotifyTrack>; skipped: number; duplicates: number };
const action = "min-h-11 text-sm font-semibold text-(--accent-soft) hover:underline disabled:opacity-60";
const input = "w-full rounded-xl border border-(--border) bg-background px-3 py-2 text-base";
const pageSize = 50;

export function SpotifyLibrary(props: Connection) {
  return <Library key={JSON.stringify([props.accountId, props.connectionId])} {...props} />;
}

function Library({ accountId, connectionId }: Connection) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [selected, select] = useState<Playlist>();

  useEffect(() => {
    if (!busy || next === null) return;
    let active = true;
    spotifyPlaylists(accountId, connectionId, next).then(page => {
      if (!active) return;
      if ("error" in page) setError(page.error);
      else {
        setPlaylists(previous => [...new Map([...previous, ...page.items].map(item => [item.id, item])).values()]);
        setNext(page.next !== null && page.next > next ? page.next : null);
      }
    }).catch(() => {
      if (active) setError("Couldn’t load your playlists. Check your connection and try again.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [accountId, connectionId, busy, next]);

  if (selected) return (
    <PlaylistView accountId={accountId} connectionId={connectionId} playlist={selected} back={() => select(undefined)} />
  );

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Your playlists</h2>
      <p className="text-sm text-neutral-300">Arrange songs in a private copy. Your original Spotify playlist stays the same.</p>
      <ul className="divide-y divide-(--border)">
        {playlists.map(playlist => (
          <li key={playlist.id} className="flex items-center justify-between gap-4 py-2">
            <a href={`https://open.spotify.com/playlist/${playlist.id}`} target="_blank" rel="noreferrer"
              className="font-medium wrap-anywhere hover:underline">{playlist.name} ↗</a>
            <button className={action} aria-label={`Arrange ${playlist.name}`} onClick={() => { select(playlist); window.scrollTo(0, 0); }}>
              Arrange
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {busy ? <p role="status" className="text-sm">Loading playlists…</p> : next !== null ? (
        <button className={action} onClick={() => { setError(""); setBusy(true); }}>{error ? "Try again" : "Show more playlists"}</button>
      ) : !playlists.length && <p role="status" className="text-sm">No playlists available to arrange.</p>}
    </section>
  );
}

function PlaylistView({ accountId, connectionId, playlist, back }: Connection & { playlist: Playlist; back: () => void }) {
  const [data, setData] = useState<Tracks>();
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const songs = new Map<string, SpotifyTrack>();
      let skipped = 0, duplicates = 0, offset = 0;
      for (let i = 0; i < 200; i++) {
        const page = await spotifyTracks(accountId, connectionId, playlist.id, offset);
        if (!active) return;
        if ("error" in page) return setError(page.error);
        for (const track of page.items) {
          if (songs.has(track.id)) duplicates++;
          else songs.set(track.id, track);
        }
        skipped += page.skipped;
        setCount(songs.size);
        if (songs.size > 10000) break;
        if (page.next === null) return setData({ songs, skipped, duplicates });
        if (page.next <= offset || page.next >= 10000) break;
        offset = page.next;
      }
      setError("Couldn’t load the full playlist. Try a shorter playlist or reload.");
    }
    load().catch(() => { if (active) setError("Couldn’t load this playlist. Please try again."); });
    return () => { active = false; };
  }, [accountId, connectionId, playlist.id, attempt]);

  return (
    <section className="space-y-3">
      <button disabled={saving} className={action} onClick={back}>← Your playlists</button>
      <h2 className="text-xl font-bold wrap-anywhere">
        <a className="hover:underline" href={`https://open.spotify.com/playlist/${playlist.id}`} target="_blank" rel="noreferrer">
          {playlist.name} ↗
        </a>
      </h2>
      {error ? (
        <div role="alert" className="text-sm text-amber-200">
          {error} <button className={action} onClick={() => { setError(""); setCount(0); retry(n => n + 1); }}>Try again</button>
        </div>
      ) : !data ? <p role="status" className="text-sm">Loading songs… {count || ""}</p>
        : !data.songs.size ? <p role="status">No available songs in this playlist.</p>
        : <Arrange accountId={accountId} connectionId={connectionId} playlist={playlist} data={data} saving={saving} setSaving={setSaving} />}
    </section>
  );
}

// Reconcile only after all pages arrive. Preserve surviving ranks, remove
// repeated or missing songs and append new arrivals in Spotify order.
function restore(key: string, songs: Map<string, SpotifyTrack>) {
  const remaining = new Set(songs.keys());
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(saved)) {
      const kept = saved.filter((id): id is string => typeof id === "string" && remaining.delete(id));
      return { ids: [...kept, ...remaining], stored: true };
    }
  } catch { /* Browser storage may be disabled. */ }
  return { ids: [...songs.keys()], stored: false };
}

function Arrange({ accountId, connectionId, playlist, data, saving, setSaving }: Connection & {
  playlist: Playlist; data: Tracks; saving: boolean; setSaving: (saving: boolean) => void;
}) {
  const { songs, skipped, duplicates } = data;
  const key = `songranker.spotify.order:${encodeURIComponent(accountId)}:${playlist.id}`;
  const [{ ids, stored }, setOrder] = useState(() => restore(key, songs));
  const [limit, setLimit] = useState(pageSize);
  const [notice, setNotice] = useState("");
  const [name, setName] = useState(playlist.name.length <= 90 ? playlist.name + " · Ranked" : "My ranked playlist");
  const [created, setCreated] = useState<{ url: string; added: number; complete: boolean }>();
  const [error, setError] = useState("");
  const writing = useRef(false);
  const visible = ids.slice(0, limit).map(id => songs.get(id)!);

  async function move(id: string, index: number) {
    if (writing.current) return { error: "Wait for Spotify to finish saving." };
    const next = arrayMove(ids, ids.indexOf(id), index);
    setNotice(index >= limit ? `Moved ${songs.get(id)!.title} to #${index + 1}. ` : "");
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setOrder({ ids: next, stored: true });
    } catch {
      setOrder({ ids: next, stored: false });
    }
    if (created?.complete) setCreated(undefined);
    return {};
  }

  async function create() {
    if (writing.current || created || !name.trim()) return;
    writing.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await spotifyCreate(accountId, connectionId, name.trim(), ids);
      if ("error" in result) setError(result.error);
      else setCreated(result);
    } catch {
      setError("Couldn’t confirm creation. Check your Spotify library before trying again to avoid a duplicate.");
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return (
    <fieldset className="min-w-0 space-y-3" disabled={saving}>
      <p className="text-sm text-neutral-300">
        {ids.length} {ids.length === 1 ? "song" : "songs"} · Original playlist unchanged.
        {!!skipped && ` Skipped ${skipped} unavailable or unsupported ${skipped === 1 ? "item" : "items"}.`}
        {!!duplicates && ` Removed ${duplicates} ${duplicates === 1 ? "duplicate" : "duplicates"}.`}
      </p>
      <p role="status" className={`text-xs ${stored ? "text-neutral-400" : "text-amber-200"}`}>
        {notice}
        {stored ? "Changes save in this browser until you disconnect." : "Browser storage unavailable. Changes will be lost when you leave this playlist."}
      </p>
      {created ? (
        <div role="status" className="rounded-xl bg-(--surface) p-4 text-sm">
          {created.complete ? "Created a private playlist." : `Playlist created, but only ${created.added} of ${ids.length} songs were confirmed. Check it before trying again.`}{" "}
          <a href={created.url} target="_blank" rel="noreferrer" className="font-semibold underline">Open in Spotify ↗</a>
        </div>
      ) : (
        <details className="rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold">Save as new private playlist</summary>
          <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void create(); }}>
            <label className="block">Playlist name
              <input className={input + " mt-1"} required maxLength={100} value={name} onChange={event => setName(event.target.value)} />
            </label>
            <p>Spotify will create a private playlist with all {ids.length} songs in this order.</p>
            {error && <p role="alert" className="text-amber-200">{error}</p>}
            <button className="min-h-11 rounded-lg bg-(--accent) px-4 font-semibold text-white disabled:opacity-60" disabled={saving || !name.trim()}>
              {saving ? "Creating…" : "Create private playlist"}
            </button>
          </form>
        </details>
      )}
      <SortableRanking className="flex flex-col gap-1.5" ids={visible.map(song => song.id)} total={ids.length}
        labels={visible.map(song => `${song.title} by ${song.artist}`)} ties={visible.map((_, i) => i + 1)} onMove={move}>
        {visible.map((song, index) => (
          <SortableRow key={song.id} id={song.id} className="flex items-center gap-3 rounded-xl bg-(--surface) px-3 py-2">
            <span className="min-w-6 text-right font-mono text-sm text-neutral-400">{index + 1}</span>
            <a className="min-w-0 flex-1 hover:underline" href={`https://open.spotify.com/track/${song.id}`} target="_blank" rel="noreferrer">
              <span className="block truncate font-medium">{song.title} ↗</span>
              <span className="block truncate text-sm text-neutral-400">
                {song.explicit && <span className="mr-2 rounded bg-neutral-300 px-1 text-xs font-semibold text-black" aria-label="Explicit">E</span>}
                {song.artist}
              </span>
            </a>
          </SortableRow>
        ))}
      </SortableRanking>
      {limit < ids.length && <button className={action} onClick={() => setLimit(limit + pageSize)}>
        Show more songs · {limit} of {ids.length}
      </button>}
    </fieldset>
  );
}
