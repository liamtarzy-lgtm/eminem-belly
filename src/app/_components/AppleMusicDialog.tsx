"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  prepareAppleMusic, connectAppleMusic, disconnectAppleMusic, getReplay, getStorefront, MusicConnectionError,
} from "@/lib/apple/client";
import { pendingHandoff } from "@/lib/apple/return";
import { pickAppleTrack, isMusicViewer } from "@/lib/apple/actions";
import { createPrivatePlaylist, matchPlaylist, PartialPlaylistError, PublicPlaylistError } from "@/lib/apple/playlist";
import { selectList } from "@/lib/ranking/actions";
import type { MusicSource } from "./AppleMusicButton";
import { useSongPicker } from "./useSongPicker";

const primary = "w-full rounded-xl bg-(--accent) px-4 py-3 text-sm font-semibold text-white hover:bg-(--accent-soft) disabled:opacity-50";
const input = "mt-1 w-full rounded-xl border border-(--border) bg-(--surface) p-3 text-base text-foreground";
type Props = { accountId: string; source?: MusicSource; onClose: () => void };

export default function AppleMusicDialog({ accountId, source, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const changed = useRef(false);
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "connected" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  function close() {
    onClose();
    if (changed.current) router.refresh();
  }

  useEffect(() => {
    const el = ref.current!;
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
  }, [state, busy, accountId]);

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

  function reload() {
    setError("");
    setState("loading");
    setAttempt(n => n + 1);
  }

  return (
    <dialog
      data-song-dialog ref={ref} aria-labelledby="apple-music-title"
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy || state !== "connected") close();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-2xl border border-(--border) bg-background text-left text-base text-foreground shadow-2xl backdrop:bg-black/80 open:flex open:flex-col"
    >
      <header className={`flex items-center justify-between gap-3 px-5 pt-4 ${state === "connected" ? "border-b border-(--border) pb-4" : ""}`}>
        <h2 className="text-xl font-bold tracking-tight" id="apple-music-title">
          {source ? "Create a playlist" : "Apple Music Replay"}
        </h2>
        <button type="button" disabled={busy && state === "connected"} aria-label="Close Apple Music" onClick={close}
          className="grid size-9 place-items-center rounded-full bg-(--surface-2) text-xl disabled:opacity-50">×</button>
      </header>
      {state !== "connected" ? (
        <section className="space-y-4 overflow-y-auto px-5 pt-2 pb-5">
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
                    : "Rank your most-played songs. Your Replay stays private."}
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
            : <Replay accountId={accountId} setBusy={setBusy} reload={reload} onRanked={() => { changed.current = true; }} />}
          <footer className="flex items-center justify-between border-t border-(--border) px-4 py-2 text-xs text-neutral-400">
            <span>Apple Music connected</span>
            <button type="button" disabled={busy} className="p-2 hover:text-foreground" onClick={() => changeConnection(false)}>Disconnect</button>
          </footer>
        </>
      )}
      {error && state === "connected" && <p role="alert" className="p-3 text-sm text-(--accent-soft)">{error}</p>}
    </dialog>
  );
}

type SectionProps = { accountId: string; setBusy: (busy: boolean) => void; reload: () => void };

function Replay({ accountId, setBusy, reload, onRanked }: SectionProps & { onRanked: () => void }) {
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
    onRanked();
  });
  useEffect(() => {
    let active = true;
    getReplay().then(data => { if (active) setReplay(data); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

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
      <p role="alert">Replay couldn’t load. You can still try creating a playlist from your list.</p>
      <button className={primary} onClick={reload}>Try again</button>
    </div>
  );
  if (!replay) return <p role="status" className="p-6 text-center text-sm">Loading top songs…</p>;
  if (!replay.songs.length) return (
    <p role="status" className="p-5 text-sm">Apple hasn’t returned any Replay songs yet. You can still create playlists from your rankings under Your list.</p>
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
  const [name, setName] = useState(source.name.slice(0, 100));
  const [limit, setLimit] = useState(source.songs.length);
  const [matched, setMatched] = useState<(string | null)[]>();
  const [progress, setProgress] = useState<number>();
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ message: string; url?: string }>();
  const request = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  useEffect(() => () => request.current?.abort(), []);

  async function review() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setProgress(0);
    try {
      const ids = await matchPlaylist(source.songs.slice(0, limit), setProgress, controller.signal);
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
    try {
      if (!await isMusicViewer(accountId).catch(() => false)) {
        setResult({ message: "Couldn’t verify your SongRanker account. No playlist was created. Refresh to continue." });
        return;
      }
      const playlist = await createPrivatePlaylist(name.trim(), ready);
      setResult({
        message: `“${name.trim()}” was added to your Apple Music library with ${ready.length} ${ready.length === 1 ? "song" : "songs"}.`,
        url: playlist.url,
      });
    } catch (e) {
      if (e instanceof PartialPlaylistError) setResult({ message: e.message, url: e.url });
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
      {result.url && <a className="block text-sm font-semibold text-(--accent-soft)" href={result.url}
        rel="noreferrer" target="_blank">Open in Apple Music ↗</a>}
      <button className={primary} onClick={onClose}>Done</button>
    </div>
  );

  if (matched) return (
    <>
      <div className="space-y-1 p-4">
        <h3 className="font-semibold wrap-anywhere">{name.trim()}</h3>
        <p role="status" className="text-sm text-neutral-300">
          {ready.length} of {limit} matched. {ready.length < limit ? "Unmatched songs will be skipped." : "All songs available."}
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
  return (
    <div className="space-y-4 overflow-y-auto p-4 text-sm">
      <label className="block">Playlist name
        <input className={input} maxLength={100} disabled={checking} value={name} onChange={e => setName(e.target.value)} />
      </label>
      <label className="block">Songs to include
        <select className={input} value={limit} disabled={checking} onChange={e => setLimit(Number(e.target.value))}>
          <option value={source.songs.length}>All {source.songs.length} {source.songs.length === 1 ? "song" : "songs"}</option>
          {[10, 25, 50, 100].filter(n => n < source.songs.length).map(n => (
            <option key={n} value={n}>{source.saved ? "First" : "Top"} {n}</option>
          ))}
        </select>
      </label>
      <p className="leading-relaxed text-neutral-400">
        Apple Music checks these songs in {source.saved ? "saved" : "rank"} order. You’ll review the matches before saving.
      </p>
      {error && <p role="alert" className="text-(--accent-soft)">{error} <button onClick={reload} className="underline">Reconnect</button></p>}
      <button className={primary} disabled={checking || !name.trim()} onClick={review}>
        {checking ? `Checking songs · ${progress} of ${limit}` : "Review songs"}
      </button>
    </div>
  );
}
