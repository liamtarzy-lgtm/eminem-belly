"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  prepareAppleMusic, connectAppleMusic, disconnectAppleMusic, getReplay, getStorefront, appleRequest, MusicConnectionError, ReplayUnavailableError,
} from "@/lib/apple/client";
import { pendingHandoff } from "@/lib/apple/return";
import { pickAppleTrack, isMusicViewer, playlistRecordingCodes } from "@/lib/apple/actions";
import {
  createPrivatePlaylist, defaultPlaylistSize, matchPlaylist, parsePlaylistSize, PartialPlaylistError, PublicPlaylistError,
} from "@/lib/apple/playlist";
import { selectList } from "@/lib/ranking/actions";
import type { MusicSource } from "./AppleMusicButton";
import type { PlaylistSummary } from "../apple-music/usePlaylistSync";
import { Library } from "../apple-music/Library";
import { useSongPicker } from "./useSongPicker";

const primary = "w-full rounded-xl bg-(--accent) px-4 py-3 text-sm font-semibold text-white hover:bg-(--accent-soft) disabled:opacity-50";
const input = "mt-1 w-full rounded-xl border border-(--border) bg-(--surface) p-3 text-base text-foreground";
type Props = { accountId: string; source: MusicSource; onClose: () => void };

type LibraryProps = { accountId: string; summaries: PlaylistSummary[] };
export function AppleMusicLibrary(props: LibraryProps) {
  return <MusicPanel {...props} />;
}

export default function AppleMusicDialog(props: Props) {
  return <MusicPanel {...props} />;
}

function MusicPanel({ accountId, source, onClose, summaries }: (Props & { summaries?: never }) |
  (LibraryProps & { source?: never; onClose?: never })) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "connected" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const reload = useCallback(() => {
    setError("");
    setState("loading");
    setAttempt(n => n + 1);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    let active = true;
    prepareAppleMusic(accountId).then(
      (connected) => { if (active) setState(connected ? "connected" : "ready"); },
      () => { if (active) setState("failed"); },
    );
    return () => { active = false; };
  }, [accountId, attempt]);

  useEffect(() => {
    if (state !== "ready" || busy || !pendingHandoff(accountId)) return;
    function onReturn() {
      if (!document.hidden && pendingHandoff(accountId)) reload();
    }
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [state, busy, accountId, reload]);

  useEffect(() => {
    if (state !== "connected") return;
    let active = true;
    async function checkViewer() {
      if (document.hidden) return;
      const valid = await isMusicViewer(accountId).catch(() => false);
      if (!valid && active) {
        setState("failed");
        router.refresh();
      }
    }
    window.addEventListener("focus", checkViewer);
    document.addEventListener("visibilitychange", checkViewer);
    return () => {
      active = false;
      window.removeEventListener("focus", checkViewer);
      document.removeEventListener("visibilitychange", checkViewer);
    };
  }, [state, accountId, router]);

  async function changeConnection(connect: boolean) {
    setError("");
    setBusy(true);
    try {
      if (connect) await connectAppleMusic();
      else await disconnectAppleMusic();
      setState(connect ? "connected" : "ready");
    } catch (failure) {
      if (failure instanceof MusicConnectionError) setError(failure.message);
      else if (connect) setState("failed");
      else setError("Couldn’t disconnect. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <>
      {source && (
        <header className={`flex items-center justify-between gap-3 px-5 pt-4 ${state === "connected" ? "border-b border-(--border) pb-4" : ""}`}>
          <h2 className="text-xl font-bold tracking-tight" id="apple-music-title">
            Create a playlist
          </h2>
          <button type="button" disabled={busy && state === "connected"} aria-label="Close Apple Music" onClick={onClose}
            className="grid size-9 place-items-center rounded-full bg-(--surface-2) text-xl disabled:opacity-50">×</button>
        </header>
      )}
      {state !== "connected" ? (
        <section className={source ? "space-y-4 overflow-y-auto px-5 pt-2 pb-5" : "space-y-4 rounded-2xl border border-(--border) bg-(--surface) p-5"}>
          {state === "failed" ? (
            <>
              <p role="alert" className="text-sm">Apple Music couldn’t load. Check your connection and sign-in.</p>
              <button className={primary} onClick={reload}>Try again</button>
            </>
          ) : (
            <>
              {error ? (
                <div role="alert" className="space-y-2 text-sm leading-relaxed text-neutral-300">
                  <p>{error}</p>
                  <button type="button" onClick={reload} className="font-medium text-(--accent-soft) underline underline-offset-4">Check connection</button>
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-neutral-300">
                  {source
                    ? "Review your songs before saving a private playlist in Apple Music."
                    : summaries.length ? "Connect the same Apple Music library to continue your saved playlist rankings."
                      : "Browse your top artists, playlists and Replay songs. Playlist rankings sync privately to your SongRanker account."}
                </p>
              )}
              <button type="button" className={primary} disabled={state === "loading" || busy}
                onClick={() => changeConnection(true)}>
                {state === "loading" ? "Loading Apple Music…" : busy ? "Connecting…" : "Connect Apple Music"}
              </button>
            </>
          )}
        </section>
      ) : (
        <>
          {source
            ? <Playlist source={source} accountId={accountId} onClose={onClose} setBusy={setBusy} reload={reload} />
            : (
              <Library accountId={accountId} summaries={summaries} busy={busy} reload={reload}>
                <Replay accountId={accountId} setBusy={setBusy} reload={reload} />
              </Library>
            )}
          <footer className="flex items-center justify-between border-t border-(--border) px-4 py-2 text-xs text-neutral-400">
            <span>Apple Music connected</span>
            <button type="button" disabled={busy} className="p-2 hover:text-foreground" onClick={() => changeConnection(false)}>Disconnect</button>
          </footer>
        </>
      )}
      {error && state === "connected" && <p role="alert" className="p-3 text-sm text-(--accent-soft)">{error}</p>}
    </>
  );
  if (!source) return content;
  return (
    <dialog
      data-song-dialog ref={ref} aria-labelledby="apple-music-title"
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy || state !== "connected") onClose?.();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-2xl border border-(--border) bg-background text-left text-base text-foreground shadow-2xl backdrop:bg-black/80 open:flex open:flex-col"
    >
      {content}
    </dialog>
  );
}

type SectionProps = { accountId: string; setBusy: (busy: boolean) => void; reload: () => void };

function Replay({ accountId, setBusy, reload }: SectionProps) {
  const router = useRouter();
  const [replay, setReplay] = useState<Awaited<ReturnType<typeof getReplay>>>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("");
  const [finding, setFinding] = useState("");
  const [error, setError] = useState("");
  const [last, setLast] = useState<{ key: string; label: string }>();
  const [placed, setPlaced] = useState<string[]>([]);
  const selected = useRef("");
  const picker = useSongPicker(accountId, result => {
    const id = selected.current;
    setPlaced(ids => [...ids, id]);
    setLast({ key: result.listKey, label: result.scope });
    router.refresh();
  }, "import");
  useEffect(() => {
    let active = true;
    getReplay().then(data => { if (active) setReplay(data); }, error => {
      if (!active) return;
      if (error instanceof MusicConnectionError) reload();
      else if (error instanceof ReplayUnavailableError) setReplay({ year: "", songs: [] });
      else setFailed(true);
    });
    return () => { active = false; };
  }, [reload]);

  async function pick(id: string) {
    setBusy(true);
    setFinding(id);
    setError("");
    selected.current = id;
    try {
      const result = await pickAppleTrack(accountId, await getStorefront(), id);
      if ("song" in result && result.song) picker.pick(result.song);
      else setError(result.error ?? "Couldn’t match this song.");
    } catch {
      setError("Couldn’t load this track. Try reconnecting to Apple Music.");
    } finally {
      setFinding("");
      setBusy(false);
    }
  }

  if (failed) return (
    <div className="space-y-3 p-5 text-sm">
      <p role="alert">Replay couldn’t load. Try again or browse your playlists.</p>
      <button className={primary} onClick={reload}>Try again</button>
    </div>
  );
  if (!replay) return <p role="status" className="p-6 text-center text-sm">Loading top songs…</p>;
  if (!replay.songs.length) return (
    <p role="status" className="p-5 text-sm">No Replay songs yet. Try the Playlists tab to rank songs in your library.</p>
  );
  const query = filter.trim().toLowerCase();
  const rows = replay.songs.map((song, index) => ({ song, index }))
    .filter(({ song }) => [song.title, song.artist].some(s => s.toLowerCase().includes(query)));
  return (
    <>
      <div className="space-y-2 p-4">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-neutral-300">Most played · {replay.year || "Latest Replay"}</span>
          {last && <button className="truncate font-medium text-(--accent-soft)" onClick={async () => {
            await selectList(last.key);
            router.push("/list");
          }}>View {last.label} list →</button>}
        </div>
        <input className={input} type="search" placeholder="Filter songs or artists" aria-label="Filter Replay"
          value={filter} onChange={event => setFilter(event.target.value)} />
        <p className="text-xs text-neutral-400">Only songs you rank appear on your lists.</p>
        {error && <p role="alert" className="text-sm text-(--accent-soft)">{error}</p>}
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain border-t border-(--border)">
        {rows.map(({ song, index }) => (
          <button type="button" key={song.id} disabled={!!finding || picker.pending}
            aria-label={`Rank ${song.title} by ${song.artist}`} aria-haspopup="dialog"
            onClick={() => pick(song.id)}
            className="flex w-full items-center gap-3 border-b border-(--border) px-4 py-3 text-left hover:bg-(--surface) disabled:opacity-70">
            <span className="w-6 text-right text-xs tabular-nums text-neutral-400">{index + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{song.title}</span>
              <span className="block truncate text-sm text-neutral-400">{song.artist}</span>
            </span>
            <span className="text-xs font-semibold text-(--accent-soft)">
              {finding === song.id ? "Matching…" : placed.includes(song.id) ? "Rank again" : "Rank it"}
            </span>
          </button>
        ))}
        {!rows.length && <p className="p-6 text-center text-sm text-neutral-400">No matching songs</p>}
      </div>
      {picker.dialog}
      {picker.notice}
    </>
  );
}

function Playlist({ source, accountId, setBusy, reload, onClose }: SectionProps & {
  source: MusicSource; onClose: () => void;
}) {
  const total = source.songs.length;
  const [count, setCount] = useState(() => String(defaultPlaylistSize(total, source.saved)));
  const limit = parsePlaylistSize(count, total);
  const [customName, setCustomName] = useState<string>();
  const suffix = !source.saved && limit && limit < total ? ` · Top ${limit}` : "";
  const name = customName ?? source.name.slice(0, 100 - suffix.length) + suffix;
  const [matched, setMatched] = useState<(string | null)[]>();
  const [progress, setProgress] = useState<number>();
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ message: string; url?: string; skipped?: MusicSource["songs"] }>();
  const request = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  useEffect(() => () => request.current?.abort(), []);

  async function review() {
    if (request.current || limit === null || !name.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setProgress(0);
    try {
      const ids = await matchPlaylist(source.songs.slice(0, limit), setProgress, controller.signal, {
        appleRequest, getStorefront,
        recordingCodes: ids => playlistRecordingCodes(accountId, ids),
      });
      if (!controller.signal.aborted) setMatched(ids);
    } catch {
      if (!controller.signal.aborted) setError("Apple Music couldn’t check this list. Try reconnecting.");
    } finally {
      request.current = null;
      setProgress(undefined);
    }
  }

  const ready = matched?.filter((id): id is string => !!id) ?? [];
  async function create() {
    if (submitting.current || !name.trim() || !ready.length) return;
    submitting.current = true;
    setBusy(true);
    setWriting(true);
    const skipped = matched?.flatMap((id, i) => id ? [] : [source.songs[i]]);
    try {
      if (!await isMusicViewer(accountId).catch(() => false)) {
        setResult({ message: "Couldn’t verify your SongRanker account. No playlist was created. Refresh to continue." });
        return;
      }
      const playlist = await createPrivatePlaylist(name.trim(), ready);
      setResult({
        message: `“${name.trim()}” was added to your Apple Music library with ${ready.length} ${ready.length === 1 ? "song" : "songs"}.`,
        url: playlist.url,
        skipped,
      });
    } catch (e) {
      if (e instanceof PartialPlaylistError) setResult({ message: e.message, url: e.url, skipped });
      else if (e instanceof PublicPlaylistError) setResult({ message: e.message });
      else setResult({ message: "Couldn’t confirm playlist creation. Check your Apple Music library before trying again." });
    } finally {
      setWriting(false);
      setBusy(false);
    }
  }

  if (result) return (
    <div className="space-y-4 overflow-y-auto p-5">
      <p role="status" className="wrap-anywhere">{result.message}</p>
      {result.url && (
        <a className={`${primary} block text-center`} href={result.url} rel="noopener noreferrer" target="_blank">
          Open in Apple Music <span aria-hidden="true">↗</span>
        </a>
      )}
      {!!result.skipped?.length && (
        <section className="space-y-2 text-sm">
          <h3 className="font-semibold">Skipped {result.skipped.length} {result.skipped.length === 1 ? "song" : "songs"}</h3>
          <p className="text-neutral-400">No playable match on Apple Music.</p>
          <ul className="divide-y divide-(--border) border-y border-(--border)">
            {result.skipped.map((song, i) => (
              <li key={i} className="py-2 wrap-anywhere">
                {song.title} <span className="text-neutral-400">· {song.artist}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <button className={result.url ? "min-h-11 w-full rounded-xl bg-(--surface-2) text-sm font-semibold" : primary}
        onClick={onClose}>Done</button>
    </div>
  );

  if (matched) return (
    <>
      <div className="space-y-1 p-4">
        <h3 className="font-semibold wrap-anywhere">{name.trim()}</h3>
        <p role="status" className="text-sm text-neutral-300">
          {!ready.length
            ? "No playable matches on Apple Music. Go back to change the selection."
            : `${ready.length} of ${matched.length} matched. ${ready.length < matched.length ? "Unmatched songs will be skipped." : "All songs available."}`}
        </p>
      </div>
      <ol className="min-h-0 divide-y divide-(--border) overflow-y-auto overscroll-contain border-y border-(--border)">
        {matched.map((id, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-2 text-sm">
            <span className="w-6 text-right tabular-nums text-neutral-400">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate">{source.songs[i].title}</p>
              <p className="truncate text-xs text-neutral-400">{source.songs[i].artist}</p>
            </div>
            <span className={id ? "text-neutral-300" : "text-xs text-(--accent-soft)"}>{id ? "✓" : "No match"}</span>
          </li>
        ))}
      </ol>
      <div className="flex gap-4 p-4">
        <button className="px-1 text-sm text-neutral-300" disabled={writing} onClick={() => setMatched(undefined)}>Back</button>
        <button className={primary} disabled={!ready.length || writing} onClick={create}>
          {writing ? "Creating playlist…" : "Create private playlist"}
        </button>
      </div>
    </>
  );

  const checking = progress !== undefined;
  const presets = [10, 15, 20, 25, 30, 50, 100].filter(n => n < total);
  return (
    <div className="space-y-4 overflow-y-auto p-4 text-sm">
      {total > 1 && (
        <fieldset disabled={checking} className="space-y-2">
          <label className="flex items-center gap-2">
            <span className="mr-auto font-medium">Songs to include</span>
            <input
              type="number" inputMode="numeric" min={1} max={total} required
              value={count} onChange={e => setCount(e.target.value)}
              onFocus={e => e.target.select()}
              aria-invalid={limit === null}
              aria-describedby={limit === null ? "playlist-count-error" : undefined}
              className="h-11 w-20 rounded-lg border border-(--border) bg-(--surface) px-2 text-center text-base font-semibold tabular-nums focus:border-(--accent-soft) focus:outline-none aria-invalid:border-(--accent-soft)"
            />
            <span className="text-neutral-400">of {total}</span>
          </label>
          {limit === null && (
            <p id="playlist-count-error" role="alert" className="text-(--accent-soft)">
              Enter a whole number from 1 to {total}.
            </p>
          )}
          {presets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {[...presets, total].map(n => (
                <button
                  key={n} type="button" aria-pressed={limit === n}
                  onClick={() => setCount(String(n))}
                  className="min-h-10 grow basis-[21%] rounded-lg border border-(--border) bg-(--surface) text-[13px] font-medium tabular-nums enabled:cursor-pointer enabled:hover:border-(--muted) aria-pressed:border-(--accent-soft) aria-pressed:bg-(--accent)/15 aria-pressed:text-(--accent-soft)"
                >
                  {n === total ? "All" : source.saved ? "First" : "Top"} {n}
                </button>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <label className="block">Playlist name
        <input className={input} maxLength={100} disabled={checking} value={name} onChange={e => setCustomName(e.target.value)} />
      </label>
      <p className="leading-relaxed text-neutral-400">
        {source.saved ? "Songs start with your most recent save." : "Songs start at #1 and follow the ranking."} You’ll review Apple Music matches before saving.
      </p>
      {error && <p role="alert" className="text-(--accent-soft)">{error} <button onClick={reload} className="underline">Reconnect</button></p>}
      <button className={primary} disabled={checking || limit === null || !name.trim()} onClick={review}>
        {checking ? `Checking songs · ${progress} of ${limit}` : limit === null ? "Review songs" : `Review ${limit} ${limit === 1 ? "song" : "songs"}`}
      </button>
    </div>
  );
}
