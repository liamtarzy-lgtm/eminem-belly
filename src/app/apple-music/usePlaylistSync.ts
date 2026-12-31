"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { loadPlaylistProgress, savePlaylistProgress } from "@/lib/apple/playlist-actions";
import {
  acknowledge, playlistStorageKeys, readPending, stageSave, syncProgress,
  type Snapshot, type SyncResult,
} from "@/lib/apple/playlist-sync";
import type { PlaylistProgress } from "@/lib/apple/playlist-ranking";

export type PlaylistSummary = { id: string; ranked: number; inProgress: boolean };

function storage() {
  try { return window.localStorage; } catch { return null; }
}

export function usePlaylistSync(account: string, playlist: string, ids: string[], active: boolean,
  onSaved: (summary: PlaylistSummary) => void) {
  const keys = useMemo(() => playlistStorageKeys(account, playlist), [account, playlist]);
  const [current, setCurrent] = useState<Snapshot>();
  const [issue, setIssue] = useState<Exclude<SyncResult, {kind: "ready"}>>();
  const [busy, setBusy] = useState(true);
  const [revision, setRevision] = useState(0);
  const working = useRef(false);

  async function sync(local: ReturnType<typeof readPending>, refresh = false) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setIssue(undefined);
    const result = await syncProgress(ids, storage(), local, save => save
      ? savePlaylistProgress(account, playlist, save.version, save.progress)
      : loadPlaylistProgress(account, playlist));
    if (result.kind === "ready") {
      const { version, progress } = result.current;
      if (refresh && current && current.version !== version) setRevision(n => n + 1);
      setCurrent(result.current);
      onSaved({ id: playlist, ranked: progress.groups.flat().length, inProgress: !!progress.draft });
    } else {
      setIssue(result);
    }
    working.current = false;
    setBusy(false);
  }

  const resume = useEffectEvent(() => {
    if (!document.hidden && !working.current && !issue) {
      void sync(readPending(storage(), keys, ids), true);
    }
  });

  // A second device may have finished a comparison while this one was away.
  useEffect(() => {
    if (!active) return;
    const onReturn = () => resume();
    onReturn();
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [active]);

  function save(progress: PlaylistProgress) {
    if (!current || working.current || issue) return;
    const next = { version: current.version, progress };
    setCurrent(next);
    void sync(stageSave(storage(), keys, next));
  }

  function keepAccount() {
    if (!issue || working.current) return;
    if (issue.local) acknowledge(storage(), issue.local);
    setRevision(n => n + 1);
    void sync(null);
  }

  function keepDevice() {
    if (issue?.kind !== "conflict" || working.current) return;
    const { local, current: server } = issue;
    const item = stageSave(storage(), keys, { version: server.version, progress: local.snapshot.progress });
    if (local.key === keys.legacy && readPending(storage(), keys, ids)?.raw === item.raw) acknowledge(storage(), local);
    setRevision(n => n + 1);
    void sync(item);
  }

  return {
    progress: current?.progress, version: current?.version, revision, busy, issue, save, keepAccount, keepDevice,
    retry: () => { if (issue) void sync(issue.local, true); },
  };
}
