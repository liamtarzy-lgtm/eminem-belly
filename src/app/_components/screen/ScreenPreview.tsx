"use client";

import { useEffect, useState } from "react";
import { anthologyFor, baseScreenId } from "@/lib/screen/seasons";
import type { ScreenKind, ScreenTitle } from "@/lib/screen/types";

// Mounted on demand and keyed by title. Switching or closing the comparison
// unmounts the iframe, so a previous preview can't keep playing off screen.
export function ScreenPreview({ kind, item }: { kind: ScreenKind; item: ScreenTitle }) {
  const [video, setVideo] = useState<string | null>();
  const query = [item.title, item.year, kind === "shows" ? "TV series" : "movie", "official trailer"]
    .filter(Boolean)
    .join(" ");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ kind, id: baseScreenId(item.id) });
    fetch(`/api/screen/trailer?${params}`, { signal: controller.signal })
      .then(async (res) => (res.ok ? (await res.json()).videoId : null))
      .then((id: unknown) => {
        if (!controller.signal.aborted) {
          setVideo(typeof id === "string" && /^[\w-]{11}$/.test(id) ? id : null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setVideo(null);
      });
    return () => controller.abort();
  }, [item.id, kind]);

  return (
    <section aria-label={`Preview of ${item.title}`} className="mb-3">
      <div className="relative flex aspect-video min-h-[200px] w-full items-center justify-center overflow-hidden rounded-lg bg-black">
        {video ? (
          <iframe
            title={`${item.title} trailer preview`}
            src={`https://www.youtube-nocookie.com/embed/${video}?autoplay=1&playsinline=1&end=30&rel=0`}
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
          {item.id.includes(":s") ? `${anthologyFor(item.id)?.name} series` : item.title}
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
