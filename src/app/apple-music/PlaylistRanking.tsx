"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { MusicConnectionError } from "@/lib/apple/client";
import { getPlaylistTracks, type LibraryPlaylist, type PlaylistTrack } from "@/lib/apple/library";
import { usePlaylistSync, type PlaylistSummary } from "./usePlaylistSync";
import { compareTrack, movePlaylistTrack, type PlaylistProgress, type Choice, type Groups } from "@/lib/apple/playlist-ranking";
import { SortableRanking, SortableRow } from "../_components/SortableRanking";

const primary = "min-h-12 w-full rounded-xl bg-(--accent) px-4 py-3 text-sm font-semibold text-white hover:bg-red-700";
const secondary = "min-h-11 px-3 text-sm font-semibold text-neutral-300 hover:text-white";
const pageSize = 50;

type PlaylistData = {
  tracks: Map<string, PlaylistTrack>;
  unavailable: number;
  ids: string[];
};

type SyncProps = {
  accountId: string;
  active: boolean;
  onSaved: (summary: PlaylistSummary) => void;
};

export function PlaylistRanking({ playlist, reload, ...sync }: SyncProps & { playlist: LibraryPlaylist; reload: () => void }) {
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
      setData({ tracks, unavailable, ids: [...tracks.keys()] });
    }
    load().catch(error => {
      if (!active) return;
      if (error instanceof MusicConnectionError) reload();
      else setFailed(true);
    });
    return () => { active = false; };
  }, [playlist.id, attempt, reload]);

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
        <SavedRanking {...sync} playlistId={playlist.id} data={data} />
      )}
    </section>
  );
}

function SavedRanking({ accountId, playlistId, active, data, onSaved }: SyncProps & {
  playlistId: string; data: PlaylistData;
}) {
  const { progress, version, busy, revision, save, issue, retry, keepAccount, keepDevice } =
    usePlaylistSync(accountId, playlistId, data.ids, active, onSaved);
  if (issue?.kind === "account-changed") {
    return <p role="alert">Your SongRanker account changed. Refresh to continue.</p>;
  }
  if (issue?.kind === "conflict") {
    function describe({ groups, draft }: PlaylistProgress) {
      const count = groups.flat().length;
      const target = draft && data.tracks.get(draft.target)?.title;
      const opponent = draft && data.tracks.get(draft.opponent)?.title;
      const first = data.tracks.get(groups[0]?.[0])?.title;
      const detail = target && opponent ? `${target} vs. ${opponent}` : first && `#1 · ${first}`;
      return `${count} ranked${detail ? " · " + detail : ""}`;
    }
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-4 text-sm wrap-anywhere">
        <p className="font-semibold">Two versions of this ranking</p>
        <p>Choose which version to keep on all devices.</p>
        <p><strong>Account</strong> · {describe(issue.current.progress)}</p>
        <p><strong>This device</strong> · {describe(issue.local.snapshot.progress)}</p>
        <button className={primary} onClick={keepAccount}>Keep account version</button>
        <button className={secondary} onClick={keepDevice}>Replace with this device’s version</button>
      </div>
    );
  }
  return (
    <>
      {issue && <div role="alert" className="text-sm text-amber-200">
        {issue.kind === "invalid"
          ? <>This change couldn’t be synced. <button className={secondary} onClick={keepAccount}>Discard change and reload</button></>
          : <>{issue.local ? "Not saved to your account yet." : "Couldn’t load your saved ranking."}
            <button className={secondary} onClick={retry}>Try again</button></>}
      </div>}
      {!progress ? !issue && <p role="status" className="text-sm">Checking your saved ranking…</p> : (
        <fieldset disabled={busy || !!issue} className="min-w-0 space-y-3">
          <RankTracks key={revision} data={data} progress={progress} save={save} locked={busy || !!issue}
            status={issue ? "Sync paused" : busy ? "Syncing…" : version ? "Saved to SongRanker" : "Saves to SongRanker"} />
        </fieldset>
      )}
    </>
  );
}

function RankTracks({ data, progress, save, status, locked }: {
  data: PlaylistData; progress: PlaylistProgress; save: (progress: PlaylistProgress) => void; status: string;
  locked: boolean;
}) {
  const { tracks, ids, unavailable } = data;
  const { groups, draft: match } = progress;
  const [previous, setPrevious] = useState<Groups>();
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(pageSize);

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

  // Only the unfiltered, ranked prefix is sortable. Finish a tie across
  // the page boundary without mounting an arbitrarily large playlist.
  let end = limit;
  const cap = Math.min(limit + pageSize, ranks.size);
  while (!query && end < cap && ranks.get(rows[end]) === ranks.get(rows[end - 1])) end++;
  const movable = !query && ranks.size > 1 ? rows.slice(0, Math.min(end, ranks.size)) : [];
  const rest = rows.slice(movable.length, end);

  function saveStep(target: string, step: PlaylistProgress) {
    save(step);
    if (!step.draft) {
      setPrevious(groups);
      const index = step.groups.findIndex(group => group.includes(target));
      const rank = 1 + step.groups.slice(0, index).flat().length;
      setMessage(`${tracks.get(target)!.title} · #${rank}`);
      setFilter("");
    }
  }

  function advance(target: string, choices: Choice[] = []) {
    saveStep(target, compareTrack(groups, ids, target, choices, match?.opponents[0] ?? match?.opponent));
    window.scrollTo(0, 0);
  }

  async function move(id: string, to: number) {
    if (locked) return {};
    if (to === movable.length - 1 && ranks.get(rows[to + 1]) === ranks.get(rows[to])) {
      return { error: "Select “Show more songs” to move below this tie." };
    }
    const next = movePlaylistTrack(groups, id, to);
    if (next !== groups) {
      if (to >= limit) setLimit(to + 1);
      saveStep(id, { groups: next, draft: null });
    }
    return {};
  }

  function trackRow(id: string) {
    const song = tracks.get(id)!;
    const rank = ranks.get(id);
    return (
      <SortableRow key={id} id={id} className="flex items-center gap-2 py-2 sm:gap-3">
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
      </SortableRow>
    );
  }

  return (
    <>
      <div className="space-y-2">
        <p className="text-sm font-medium text-neutral-300">{ranks.size} of {ids.length} songs ranked</p>
        <progress className="block h-1 w-full overflow-hidden rounded-full accent-(--accent-soft)" max={ids.length} value={ranks.size} />
        <p className="text-xs leading-relaxed text-neutral-400">
          <span role="status">{status}</span> · Private to you. Your Apple playlist stays the same.
          {unavailable > 0 && ` Skipped ${unavailable} unavailable ${unavailable === 1 ? "item" : "items"}.`}
        </p>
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
            <button className={secondary} onClick={() => save({ groups, draft: null })}>Cancel</button>
          </div>
        </section>
      ) : (
        <>
          {message && (
            <div className="flex items-center gap-2 rounded-xl bg-(--surface) pl-3 text-sm">
              <p role="status" className="min-w-0 flex-1 wrap-anywhere">{message}</p>
              {previous && <button className={secondary} onClick={() => {
                save({ groups: previous, draft: null });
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
            value={filter} onChange={e => { setFilter(e.target.value); setLimit(pageSize); }} />}
          {!!movable.length && (
            <SortableRanking
              ids={movable}
              labels={movable.map(id => `${tracks.get(id)!.title} by ${tracks.get(id)!.artist}`)}
              ties={movable.map(id => ranks.get(id)!)}
              onMove={move}
              className="divide-y divide-(--border)"
            >
              {movable.map(trackRow)}
            </SortableRanking>
          )}
          {!!rest.length && <ul className="divide-y divide-(--border)">{rest.map(trackRow)}</ul>}
          {!rows.length && <p className="text-center text-sm text-neutral-400">No matching songs</p>}
          {rows.length > end && <button className={secondary} onClick={() => setLimit(end + pageSize)}>Show more songs</button>}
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
