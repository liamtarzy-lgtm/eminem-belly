"use client";

import { useEffect, useRef, useState } from "react";
import { track } from "@/lib/analytics";

// Module-level singleton: only one preview plays at a time. We also store
// metadata so a sibling NowPlaying indicator can label the current track.
type Current = {
  audio: HTMLAudioElement;
  meta: { songId: number; title: string; artist: string };
};
let current: Current | null = null;
const subscribers = new Set<() => void>();
function notifyAll() {
  for (const fn of subscribers) fn();
}

export function getCurrentPlaying(): Current["meta"] | null {
  return current?.meta ?? null;
}

export function subscribePlaying(cb: () => void) {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

export function stopPlayback() {
  if (current) {
    current.audio.pause();
    current = null;
    notifyAll();
  }
}

type Props = {
  /** a saved song… */
  songId?: number;
  /** …or a live Deezer track that isn't saved yet (search results) */
  deezerId?: number;
  hasPreview: boolean;
  title: string;
  artist: string;
  size?: "sm" | "md";
  className?: string;
};

export function PlayPreview({
  songId,
  deezerId,
  hasPreview,
  title,
  artist,
  size = "md",
  className = "",
}: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    return subscribePlaying(() => setPlaying(!!current && current.audio === audioRef.current));
  }, []);

  // Defensive: if the singleton points to an audio element that's no longer
  // in the DOM (e.g. its component unmounted without firing cleanup), clear
  // it so this component doesn't render a stale "playing" state.
  useEffect(() => {
    if (current && !current.audio.isConnected) {
      current = null;
      notifyAll();
    }
  });

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onEnd = () => {
      if (current?.audio === audio) current = null;
      setLoading(false);
      notifyAll();
    };
    audio.addEventListener("ended", onEnd);
    audio.addEventListener("pause", onEnd);
    audio.addEventListener("error", onEnd);
    return () => {
      audio.removeEventListener("ended", onEnd);
      audio.removeEventListener("pause", onEnd);
      audio.removeEventListener("error", onEnd);
      // If we're unmounting while this audio is the active one, clear the
      // singleton AND notify subscribers so the NowPlaying pill hides too.
      if (current?.audio === audio) {
        audio.pause();
        current = null;
        notifyAll();
      }
    };
  }, []);

  if (!hasPreview) return null;

  const dim = size === "sm" ? "h-7 w-7 text-xs" : "h-10 w-10 text-base sm:h-12 sm:w-12";

  const toggle = (e: React.MouseEvent | React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    if (current?.audio === audio) {
      audio.pause();
      current = null;
      notifyAll();
      return;
    }
    if (current) current.audio.pause();
    setLoading(true);
    audio.src =
      songId !== undefined
        ? `/api/preview/${songId}?t=${Date.now()}`
        : `/api/preview/deezer/${deezerId}?t=${Date.now()}`;
    audio.currentTime = 0;
    audio
      .play()
      .then(() => {
        track("preview_played", { kind: "songs" });
        current = { audio, meta: { songId: songId ?? -(deezerId ?? 0), title, artist } };
        setLoading(false);
        notifyAll();
      })
      .catch((error) => {
        if (error?.name !== "AbortError") track("preview_failed", { kind: "songs" });
        current = null;
        setLoading(false);
        notifyAll();
      });
  };

  // Drawn as an SVG because iOS turns the ▶ character into a blue emoji.
  const icon = loading ? "···" : (
    <svg width="1em" height="1em" viewBox="0 0 16 16" fill="currentColor">
      <path d={playing ? "M3 2h4v12H3zM9 2h4v12H9z" : "M4 2l10 6-10 6z"} />
    </svg>
  );

  return (
    <>
      <audio ref={audioRef} preload="none" />
      <button
        type="button"
        onClick={toggle}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={playing ? "Pause preview" : "Play 30s preview"}
        className={`${className} ${dim} flex items-center justify-center rounded-full border border-white/30 bg-black/65 text-white shadow-lg backdrop-blur transition hover:scale-110 hover:bg-black/85 active:scale-95`}
      >
        <span aria-hidden>{icon}</span>
      </button>
    </>
  );
}
