import "server-only";
import { normalizeIsrc } from "./match";

export async function lookupRecordingCodes(deezerIds: number[]): Promise<Record<number, string>> {
  if (!Array.isArray(deezerIds) || !deezerIds.length || deezerIds.length > 25) return {};
  const ids = [...new Set(deezerIds)];
  if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) return {};

  // This optional fallback shares one deadline across the batch. Avoid
  // retrying each missed track while the listener waits for the review.
  const signal = AbortSignal.timeout(5000);
  const codes: Record<number, string> = {};
  async function worker() {
    while (ids.length && !signal.aborted) {
      const id = ids.shift()!;
      try {
        const response = await fetch(`https://api.deezer.com/track/${id}`, {
          next: { revalidate: 86400 }, redirect: "error", signal,
        });
        if (!response.ok) continue;
        const track = await response.json();
        if (track?.id !== id || typeof track.isrc !== "string" || track.error) continue;
        const code = normalizeIsrc(track.isrc);
        if (code) codes[id] = code;
      } catch {
        // A missing recording or timeout should keep other matches intact.
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return codes;
}
