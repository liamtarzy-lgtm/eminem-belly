"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { MusicConnectionError } from "@/lib/apple/client";
import { getPlaylistTracks, type LibraryPlaylist, type PlaylistTrack } from "@/lib/apple/library";
import { cleanGroups, placement, type Choice, type Groups } from "@/lib/apple/playlist-ranking";

const primary = "min-h-12 w-full rounded-xl bg-(--accent) px-4 py-3 text-sm font-semibold text-white hover:bg-red-700";
const secondary = "min-h-11 px-3 text-sm font-semibold text-neutral-300 hover:text-white";

type PlaylistData = {
  tracks: Map<string, PlaylistTrack>;
  unavailable: number;
  groups: Groups;
};

export function PlaylistRanking({ accountId, playlist, reload }: { accountId: string; playlist: LibraryPlaylist; reload: () => void }) {
  const key = `songranker.appleMusic.ranking.v1:${encodeURIComponent(accountId)}:${playlist.id}`;
  const [data, setData] = useState<PlaylistData>();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      const tracks = new Map<string, PlaylistTrack>();
      let unavailable = 0;
      let cursor: string | undefined;
      do {
        const page = await getPlaylistTracks(playlist.id, cursor);
        if (!active) return;
        for (const song of page.songs) tracks.set(song.id, song);
        unavailable += page.unavailable;
        cursor = page.next;
        setLoaded(tracks.size);
      } while (cursor);

      // Reconcile only after the last page so later tracks keep their ranks.
      let groups: Groups = [];
      try {
        groups = cleanGroups(JSON.parse(localStorage.getItem(key) ?? "[]"), [...tracks.keys()]);
      } catch { /* Storage is optional. A failed write shows a warning. */ }
      setData({ tracks, unavailable, groups });
    }
    load().catch(error => {
      if (!active) return;
      if (error instanceof MusicConnectionError) reload();
      else setFailed(true);
    });
    return () => { active = false; };
  }, [key, playlist.id, attempt, reload]);

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold wrap-anywhere">{playlist.name}</h2>
      {failed ? (
        <div role="alert" className="text-sm">
          Couldn’t load this playlist.
          <button className={secondary} onClick={() => { setFailed(false); setLoaded(0); setAttempt(n => n + 1); }}>Try again</button>
        </div>
      ) : !data ? (
        <p role="status" className="text-sm">Loading songs… {loaded || ""}</p>
      ) : !data.tracks.size ? (
        <p className="text-sm text-neutral-300">No songs available to rank in this playlist.</p>
      ) : (
        <RankTracks storageKey={key} data={data} />
      )}
    </section>
  );
}

type Match = { target: string; opponent: string; choices: Choice[] };

function RankTracks({ storageKey, data }: { storageKey: string; data: PlaylistData }) {
  const { tracks, unavailable } = data;
  const ids = useMemo(() => [...tracks.keys()], [tracks]);
  const [groups, setGroups] = useState(data.groups);
  const [previous, setPrevious] = useState<Groups>();
  const [match, setMatch] = useState<Match>();
  const [warning, setWarning] = useState(false);
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(50);

  const ranks = new Map<string, number>();
  for (const group of groups) {
    const rank = ranks.size + 1;
    for (const id of group) ranks.set(id, rank);
  }
  const remaining = ids.filter(id => !ranks.has(id));
  const query = filter.trim().toLowerCase();
  const rows = [...ranks.keys(), ...remaining].filter(id => {
    const song = tracks.get(id)!;
    return !query || `${song.title} ${song.artist}`.toLowerCase().includes(query);
  });

  function save(result: Groups) {
    setGroups(result);
    try {
      localStorage.setItem(storageKey, JSON.stringify(result));
      setWarning(false);
    } catch { setWarning(true); }
  }

  function advance(target: string, choices: Choice[] = []) {
    const step = placement(groups, ids, target, choices);
    if ("opponent" in step) {
      setMatch({ target, opponent: step.opponent, choices });
    } else {
      setPrevious(groups);
      save(step.result);
      setMatch(undefined);
      const index = step.result.findIndex(group => group.includes(target));
      const rank = 1 + step.result.slice(0, index).flat().length;
      setMessage(`${tracks.get(target)!.title} · #${rank}`);
      setFilter("");
    }
    window.scrollTo(0, 0);
  }

  return (
    <>
      <div className="space-y-2">
        <p className="text-sm font-medium text-neutral-300">{ranks.size} of {ids.length} songs ranked</p>
        <progress className="block h-1 w-full overflow-hidden rounded-full accent-(--accent-soft)" max={ids.length} value={ranks.size} />
        <p className="text-xs leading-relaxed text-neutral-400">
          Saved in this browser only. Your Apple playlist and other rankings stay the same.
          {unavailable > 0 && ` Skipped ${unavailable} unavailable ${unavailable === 1 ? "item" : "items"}.`}
        </p>
        {warning && <p role="alert" className="text-sm text-(--accent-soft)">Storage unavailable. Your changes will be lost when you leave this playlist.</p>}
      </div>
      {match ? (
        <section aria-live="polite" className="text-center">
          <h3 className="mb-3 font-semibold">Which song do you prefer?</h3>
          <div className="grid grid-cols-2 gap-3">
            {(["target", "opponent"] as const).map(side => {
              const song = tracks.get(match[side])!;
              return (
                <button key={side} onClick={() => advance(match.target, [...match.choices, side])}
                  className="flex min-w-0 flex-col items-center gap-2 rounded-2xl border border-(--border) bg-(--surface) p-3 wrap-anywhere hover:border-(--accent-soft) sm:p-5">
                  <Cover song={song} large />
                  <span className="font-semibold">{song.title}</span>
                  <span className="text-sm text-neutral-400">{song.artist}</span>
                  {song.album && <span className="line-clamp-2 text-xs text-neutral-400">{song.album}</span>}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2">
            {!!match.choices.length && <button className={secondary} onClick={() => advance(match.target, match.choices.slice(0, -1))}>Back</button>}
            <button className={secondary} onClick={() => advance(match.target, [...match.choices, "tie"])}>Tie</button>
            <button className={secondary} onClick={() => setMatch(undefined)}>Cancel</button>
          </div>
        </section>
      ) : (
        <>
          {message && (
            <div className="flex items-center gap-2 rounded-xl bg-(--surface) pl-3 text-sm">
              <p role="status" className="min-w-0 flex-1 wrap-anywhere">{message}</p>
              {previous && <button className={secondary} onClick={() => {
                save(previous);
                setPrevious(undefined);
                setMessage("Placement undone.");
              }}>Undo</button>}
            </div>
          )}
          {remaining.length ? (
            <button className={primary} onClick={() => advance(remaining[0])}>{ranks.size ? "Rank next song" : "Start ranking"}</button>
          ) : <p role="status" className="font-semibold">Playlist ranked!</p>}
          {ids.length > 8 && <input type="search" aria-label="Filter playlist songs" placeholder="Filter songs or artists"
            className="w-full rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-base"
            value={filter} onChange={e => { setFilter(e.target.value); setLimit(50); }} />}
          <ul className="divide-y divide-(--border)">
            {rows.slice(0, limit).map(id => {
              const song = tracks.get(id)!;
              const rank = ranks.get(id);
              return (
                <li key={id} className="flex items-center gap-3 py-2">
                  <span className="w-6 shrink-0 text-right font-mono text-sm text-neutral-400">{rank ?? "–"}</span>
                  <Cover song={song} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{song.title}</p>
                    <p className="truncate text-sm text-neutral-400">{song.artist}</p>
                  </div>
                  {(!rank || ids.length > 1) && <button className="min-h-11 shrink-0 px-1 text-sm font-semibold text-(--accent-soft) hover:underline"
                    onClick={() => advance(id)} aria-label={`${rank ? "Re-rank" : "Rank"} ${song.title} by ${song.artist}`}>
                    {rank ? "Re-rank" : "Rank"}
                  </button>}
                </li>
              );
            })}
          </ul>
          {!rows.length && <p className="text-center text-sm text-neutral-400">No matching songs</p>}
          {rows.length > limit && <button className={secondary} onClick={() => setLimit(n => n + 50)}>Show more songs</button>}
        </>
      )}
    </>
  );
}

function Cover({ song, large = false }: { song: PlaylistTrack; large?: boolean }) {
  const [failed, setFailed] = useState<string>();
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-gradient-to-br from-rose-400/30 to-purple-400/20 ${large ? "aspect-square w-full max-w-40 text-4xl" : "size-10"}`}>
      {song.artwork && failed !== song.artwork
        ? <Image src={song.artwork} alt="" width={160} height={160} unoptimized onError={() => setFailed(song.artwork)} className="size-full object-cover" />
        : "♫"}
    </span>
  );
}
