import type { PlaylistSong } from "./types";

type Recording = PlaylistSong & { featuredArtists?: string[] };
export const durationToleranceMs = 2000;

export function normalizeIsrc(code?: string): string | null {
  if (typeof code !== "string") return null;
  const value = code.toUpperCase().replace(/[-\s]/g, "");
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(value) ? value : null;
}

function key(value: string) {
  return value.normalize("NFKD").toLowerCase()
    .replace(/\p{M}/gu, "").replace(/['’‘]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const separator = /\s*,\s*|\s+(?:&|x|feat\.?|ft\.?|featuring|with)\s+/i;

// Apple can put joint credits on the artist line, while Deezer puts guests
// in the title or contributor list. Keep every other version qualifier.
function credits(song: Recording) {
  const [lead, ...guests] = song.artist.trim().split(separator);
  const title = song.title.replace(
    /[([](?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/gi,
    (_, names: string) => {
      guests.push(...names.split(separator));
      return " ";
    },
  );
  const names = new Set([...guests, ...(song.featuredArtists ?? [])].map(key).filter(Boolean));
  names.delete(key(lead));
  return { title: key(title), artist: key(lead), guests: [...names].sort().join("|") };
}

// A score only orders plausible candidates. A matching album can break a
// tie but cannot override a different version, artist, or recording length.
export function recordingScore(expected: Recording, candidate: Recording): number | null {
  const a = credits(expected);
  const b = credits(candidate);
  if (!a.title || !a.artist || a.title !== b.title || a.artist !== b.artist) return null;
  if (a.guests && b.guests && a.guests !== b.guests) return null;
  let score = a.guests === b.guests ? 1 : 0;
  if (expected.durationMs && candidate.durationMs) {
    const delta = Math.abs(expected.durationMs - candidate.durationMs);
    if (delta > durationToleranceMs) return null;
    score += durationToleranceMs + 1 - delta;
  }
  if (expected.album && candidate.album && key(expected.album) === key(candidate.album)) score += 3000;
  return score;
}
