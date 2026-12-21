import "server-only";
import { catalogDetails } from "./catalog";
import type { ScreenKind } from "./types";

function isVideoId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{11}$/.test(value);
}

/** Resolve a YouTube ID only. Never pass through a catalog-supplied URL. */
export async function lookupTrailer(kind: ScreenKind, id: string): Promise<string | null> {
  // The Office's catalog trailer was removed and The Last of Us has no entry.
  // These promos are published by The Office US and HBO Max respectively.
  if (kind === "shows" && id === "tt0386676") return "9VRpoC4TFMA";
  if (kind === "shows" && id === "tt3581920") return "uLtkt8BonwM";

  const details = await catalogDetails(kind, id).catch(() => null);
  if (!details) return null;
  const { trailers, trailerStreams, title } = details;
  if (Array.isArray(trailers) && trailers.length) {
    for (const trailer of trailers) {
      if (trailer?.type === "Trailer" && isVideoId(trailer.source)) return trailer.source;
    }
    return null;
  }
  if (Array.isArray(trailerStreams)) {
    for (const stream of trailerStreams) {
      if (stream?.title && stream.title !== title.title) continue;
      if (isVideoId(stream?.ytId)) return stream.ytId;
    }
  }
  return null;
}
