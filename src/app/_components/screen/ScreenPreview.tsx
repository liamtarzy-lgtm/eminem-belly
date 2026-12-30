"use client";

import { useCallback, useEffect, useState } from "react";
import { track } from "@/lib/analytics";
import { observeTrailer, trailerOrigin } from "@/lib/screen/playback";
import { anthologyFor, baseScreenId } from "@/lib/screen/seasons";
import { screenTitleLabel, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";

type PreviewProps = {
  kind: ScreenKind;
  item: ScreenTitle;
  source?: "rank" | "list" | "shared" | "search" | "matchup";
};

// Browsing a trailer is separate from starting a comparison, especially
// for a first pick that would otherwise be ranked immediately.
export function TrailerButton({ kind, item, source = "matchup", className }: PreviewProps & { className: string }) {
  const [open, setOpen] = useState(false);
  if (kind === "books") return null;
  const name = screenTitleLabel(item);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Play ${item.id.includes(":s") ? "series " : ""}preview for ${name}`}
        onClick={() => setOpen(true)}
        className={`absolute grid size-8 cursor-pointer place-items-center rounded-full border border-white/30 bg-black/75 text-white shadow-lg hover:bg-(--accent) ${className}`}
      >
        <svg aria-hidden width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
          <path d="M3 1L15 8L3 15z" />
        </svg>
      </button>
      {open && (
        <dialog
          ref={(element) => element?.showModal()}
          aria-label={`Preview of ${name}`}
          onClose={() => setOpen(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}
          className="fixed inset-0 m-auto max-h-[94dvh] w-[calc(100%-1.5rem)] max-w-2xl overscroll-contain rounded-2xl border border-(--border) bg-background p-0 text-left text-foreground shadow-2xl backdrop:bg-black/85"
        >
          <div className="px-4 pt-3 pb-1">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-bold wrap-anywhere sm:text-xl">{name}</h2>
              <form method="dialog">
                <button type="submit" aria-label="Close preview" className="size-9 rounded-full bg-(--surface-2) text-xl hover:bg-(--border)">×</button>
              </form>
            </div>
            <ScreenPreview kind={kind} item={item} source={source} />
          </div>
        </dialog>
      )}
    </>
  );
}

// Mounted on demand and keyed by title. Switching or closing the comparison
// unmounts the iframe, so a previous preview can't keep playing off screen.
export function ScreenPreview({ kind, item, source = "rank" }: PreviewProps) {
  const [video, setVideo] = useState<string | null>();
  const playerRef = useCallback((frame: HTMLIFrameElement | null) => {
    if (frame) return observeTrailer(frame, () => track("preview_played", { kind, source }));
  }, [kind, source]);
  const name = screenTitleLabel(item);
  const query = [item.title, item.year, kind === "shows" ? "TV series" : "movie", "official trailer"]
    .filter(Boolean)
    .join(" ");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ kind, id: baseScreenId(item.id) });
    fetch(`/api/screen/trailer?${params}`, { signal: controller.signal })
      .then(async (res) => (res.ok ? (await res.json()).videoId : null))
      .catch(() => null)
      .then((id: unknown) => {
        if (controller.signal.aborted) return;
        const videoId = typeof id === "string" && /^[\w-]{11}$/.test(id) ? id : null;
        setVideo(videoId);
        if (!videoId) track("preview_unavailable", { kind, source });
      });
    return () => controller.abort();
  }, [item.id, kind, source]);

  return (
    <section aria-label={`Preview of ${name}`} className="mb-3">
      <div className="relative flex aspect-video min-h-[200px] w-full items-center justify-center overflow-hidden rounded-lg bg-black">
        {video ? (
          <iframe
            ref={playerRef}
            title={`${name} trailer preview`}
            src={`${trailerOrigin}/embed/${video}?autoplay=1&playsinline=1&end=30&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            className="absolute inset-0 size-full border-0"
          />
        ) : (
          <p role="status" className="px-3 text-center text-sm text-neutral-300">
            {video === undefined ? "Loading preview…" : "No preview available for this title."}
          </p>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-neutral-400">
        <span className="truncate">
          {video && "30s · "}
          {item.id.includes(":s") ? `${anthologyFor(item.id)?.name} series` : name}
        </span>
        <a
          href={`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 rounded py-1 font-semibold hover:text-foreground"
        >
          Find on YouTube ↗
        </a>
      </div>
    </section>
  );
}
