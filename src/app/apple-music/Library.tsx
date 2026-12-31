"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { getLibraryPlaylists, getTopArtists, type LibraryPlaylist } from "@/lib/apple/library";
import { MusicConnectionError } from "@/lib/apple/client";
import { isMusicViewer } from "@/lib/apple/actions";
import { searchArtistsAction, selectArtist } from "@/lib/ranking/actions";
import { ArtistSearch } from "../_components/ArtistPicker";
import type { PlaylistSummary } from "./usePlaylistSync";
import { PlaylistRanking } from "./PlaylistRanking";

const tabs = ["Artists", "Playlists", "Replay songs"] as const;
const row = "flex min-h-16 w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-(--surface-2) disabled:opacity-70";
const action = "min-h-11 px-2 text-sm font-semibold text-(--accent-soft) hover:underline";

type Props = { accountId: string; reload: () => void };

export function Library({ accountId, busy, children, reload, summaries }: Props & {
  busy: boolean; children: ReactNode; summaries: PlaylistSummary[];
}) {
  const [tab, setTab] = useState<typeof tabs[number]>("Artists");
  const [visited, setVisited] = useState(new Set<string>());
  return (
    <section className="min-w-0">
      <div role="group" aria-label="Browse Apple Music" className="mb-4 grid grid-cols-3 rounded-2xl border border-(--border) bg-(--surface) p-1">
        {tabs.map(name => (
          <button key={name} aria-pressed={name === tab} disabled={busy}
            onClick={() => { setVisited(prev => new Set(prev).add(name)); setTab(name); }}
            className="min-h-11 rounded-xl text-[13px] font-semibold text-neutral-400 hover:text-white aria-pressed:bg-neutral-700 aria-pressed:text-white sm:text-sm">
            {name}
          </button>
        ))}
      </div>
      <div hidden={tab !== "Artists"}><Artists accountId={accountId} reload={reload} /></div>
      {visited.has("Playlists") && <div hidden={tab !== "Playlists"}><Playlists accountId={accountId} reload={reload} summaries={summaries} active={tab === "Playlists"} /></div>}
      {visited.has("Replay songs") && <div hidden={tab !== "Replay songs"}>{children}</div>}
    </section>
  );
}

function Tile({ artwork, name, round = false }: { artwork?: string | null; name: string; round?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`grid size-12 shrink-0 place-items-center overflow-hidden bg-gradient-to-br from-rose-400/30 to-purple-400/20 font-bold ${round ? "rounded-full" : "rounded-lg"}`}>
      {artwork && !failed
        ? <Image src={artwork} width={48} height={48} unoptimized alt="" className="size-full object-cover" onError={() => setFailed(true)} />
        : <span aria-hidden="true">{round ? Array.from(name)[0] : "♫"}</span>}
    </span>
  );
}

function Filter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <input type="search" placeholder={label} aria-label={label} value={value} onChange={e => onChange(e.target.value)}
    className="mb-3 w-full rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-base" />;
}

function Artists({ accountId, reload }: Props) {
  const router = useRouter();
  const [data, setData] = useState<Awaited<ReturnType<typeof getTopArtists>>>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState("");
  const [options, setOptions] = useState<Awaited<ReturnType<typeof searchArtistsAction>>>();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    let active = true;
    getTopArtists().then(value => { if (active) setData(value); }, error => {
      if (!active) return;
      if (error instanceof MusicConnectionError) reload();
      else setFailed(true);
    });
    return () => { active = false; };
  }, [attempt, reload]);

  function pick(name: string, artistId?: number) {
    setChosen(name);
    setError("");
    start(async () => {
      try {
        // Apple and SongRanker use different catalog IDs. Only look up the
        // selected artist, and let the listener resolve ambiguous names.
        if (artistId === undefined) {
          const matches = await searchArtistsAction(name);
          const exact = matches.filter(hit => hit.name.toLowerCase() === name.toLowerCase());
          if (exact.length !== 1) {
            setOptions(matches);
            return;
          }
          artistId = exact[0].id;
        }
        if (!await isMusicViewer(accountId)) {
          setError("Your account changed. Refresh to continue.");
          return;
        }
        await selectArtist(artistId);
        router.push("/");
        router.refresh();
      } catch {
        setError("Couldn’t open this artist. Try again or search by name.");
      }
    });
  }

  if (failed || data?.artists.length === 0) return (
    <div className="space-y-3 text-sm text-neutral-300">
      <p role="status">{failed ? "Couldn’t load your Replay artists." : "No Replay artists yet. Pick an artist or open Playlists."}</p>
      {failed && <button className={action} onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Try again</button>}
      <ArtistSearch />
    </div>
  );
  if (!data) return <p role="status" className="py-5 text-center text-sm">Loading your top artists…</p>;
  if (options) return (
    <>
      <button className={action} onClick={() => { setOptions(undefined); setError(""); }} disabled={pending}>← Top artists</button>
      <h2 className="mb-3 font-semibold wrap-anywhere">{options.length ? "Choose the artist" : `No match for “${chosen}”`}</h2>
      {error && <p role="alert" className="mb-2 text-sm">{error}</p>}
      {options.map(hit => (
        <button key={hit.id} className={row} disabled={pending} onClick={() => pick(hit.name, hit.id)}>
          <Tile artwork={hit.picture} name={hit.name} round />
          <span className="min-w-0 flex-1 truncate">{hit.name}</span>
          <span className="text-xs text-neutral-400">{hit.fans.toLocaleString()} fans</span>
        </button>
      ))}
      <ArtistSearch />
    </>
  );
  const results = data.artists.map((artist, i) => ({ artist, i })).filter(({ artist }) => artist.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <h2 className="mb-3 font-semibold">
        {data.source === "top-artists" ? "Your top artists" : "Artists by Replay song count"}
        {data.year && <span className="text-sm font-normal text-neutral-400"> · {data.source === "top-artists" && "Replay "}{data.year}</span>}
      </h2>
      {data.artists.length > 8 && <Filter label="Filter artists" value={query} onChange={setQuery} />}
      {!results.length && <p className="py-5 text-sm text-neutral-400">No matching artists</p>}
      {results.map(({ artist, i }) => (
        <div key={artist.id ?? artist.name}>
          <button className={row} disabled={pending} onClick={() => pick(artist.name)}>
            <span className="w-5 text-right text-xs text-neutral-400 tabular-nums">{i + 1}</span>
            <Tile artwork={artist.artwork} name={artist.name} round />
            <span className="min-w-0 flex-1 truncate font-semibold">{artist.name}</span>
            <span className="text-sm font-semibold text-(--accent-soft)">{pending && chosen === artist.name ? "Opening…" : "Rank →"}</span>
          </button>
          {error && chosen === artist.name && <div role="alert" className="space-y-2 p-2 text-sm"><p>{error}</p><ArtistSearch /></div>}
        </div>
      ))}
    </>
  );
}

function Playlists({ accountId, reload, summaries, active }: Props & { summaries: PlaylistSummary[]; active: boolean }) {
  const [saved, setSaved] = useState(() => new Map(summaries.map(s => [s.id, s])));
  function update(summary: PlaylistSummary) {
    setSaved(previous => new Map(previous).set(summary.id, summary));
  }
  function label(id: string) {
    const entry = saved.get(id);
    return entry?.inProgress ? "Resume comparison" : entry?.ranked ? `${entry.ranked} ranked` : null;
  }
  const [items, setItems] = useState<LibraryPlaylist[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [next, setNext] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<LibraryPlaylist>();

  useEffect(() => {
    let active = true;
    getLibraryPlaylists(cursor).then(page => {
      if (!active) return;
      setItems(current => [...new Map([...current, ...page.playlists].map(item => [item.id, item])).values()]);
      setNext(page.next);
      setStatus("loaded");
    }, error => {
      if (!active) return;
      if (error instanceof MusicConnectionError) reload();
      else setStatus("error");
    });
    return () => { active = false; };
  }, [cursor, attempt, reload]);

  if (selected) return (
    <>
      <button className={action} onClick={() => setSelected(undefined)}>← All playlists</button>
      <PlaylistRanking key={selected.id} accountId={accountId} playlist={selected}
        reload={reload} active={active} onSaved={update} />
    </>
  );
  const results = items.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(!!label(b.id)) - Number(!!label(a.id)));
  return (
    <>
      <h2 className="mb-3 font-semibold">Your playlists</h2>
      {(items.length > 8 || next) && <Filter label="Filter loaded playlists" value={query} onChange={setQuery} />}
      {results.map(item => (
        <button className={row} key={item.id} onClick={() => { setSelected(item); window.scrollTo(0, 0); }}>
          <Tile artwork={item.artwork} name={item.name} />
          <span className="min-w-0 flex-1 font-medium">
            <span className="block truncate">{item.name}</span>
            {label(item.id) && <span className="block text-xs text-(--accent-soft)">{label(item.id)}</span>}
          </span>
          <span className="text-(--accent-soft)" aria-hidden="true">→</span>
        </button>
      ))}
      {status === "loading" && <p role="status" className="py-5 text-center text-sm">Loading playlists…</p>}
      {status === "loaded" && !results.length && <p className="text-sm text-neutral-400">{query ? "No matches in the playlists loaded so far." : "No playlists found in your library."}</p>}
      {status === "error" && <p role="alert" className="text-sm">Couldn’t load your playlists.</p>}
      {status !== "loading" && (status === "error" || next) && (
        <button className={action} onClick={() => {
          setStatus("loading");
          if (status === "error") setAttempt(n => n + 1);
          else setCursor(next);
        }}>{status === "error" ? "Try again" : "Load more playlists"}</button>
      )}
    </>
  );
}
