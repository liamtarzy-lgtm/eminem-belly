import "server-only";
import type { Client } from "@libsql/client";
import { getArtistPreview, getTopTracks, type CatalogTrack } from "@/lib/deezer";
import type { Artist } from "./fan-taste";
import { hasEditorialStyles } from "./fan-styles";
import { fanCatalogVersion as version, parseFanCatalog, type FanCatalog } from "./fan-catalog";
import { claimFanCache, ensureFanCache, failFanCache, readFanCache, saveFanCache } from "./fan-cache";
import { classifyCatalog, FanAnalysisError, fanConfig, publicCatalog } from "./fan-model";

export async function sampleFor(artistId: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getArtistPreview(artistId, 100).catch(() => []),
      new Promise<CatalogTrack[]>((resolve) => { timer = setTimeout(() => resolve([]), 1500); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function cachedCatalog(client: Client, artistId: number): Promise<FanCatalog | null> {
  if (hasEditorialStyles(artistId)) return null;
  try {
    const raw = await readFanCache(client, artistId, version, 1);
    return raw ? parseFanCatalog(JSON.parse(raw)) : null;
  } catch {
    // Existing deployments can serve their normal card before migration.
    return null;
  }
}

// Also support existing deployments on the first explicit request. Reads,
// server renders, prefetches and automated crawls do not create any tables.
async function reserve(client: Client, id: number, limit: number) {
  try {
    return await claimFanCache(client, id, version, limit);
  } catch (error) {
    if (!(error instanceof Error) || !/no such table: (?:main\.)?fan_(?:daily_usage|artist_cache)\b/i.test(error.message)) throw error;
    await ensureFanCache(client);
    return claimFanCache(client, id, version, limit);
  }
}

export async function requestCatalog(client: Client, artist: Artist, sample: CatalogTrack[]) {
  const id = artist.deezerArtistId;
  if (hasEditorialStyles(id)) return null;
  const existing = await cachedCatalog(client, id);
  if (existing) return existing;
  const config = fanConfig();
  if (!config) return null;

  const token = await reserve(client, id, config.limit);
  if (!token) return cachedCatalog(client, id);
  try {
    // Top tracks include collaborations and already have studio credits.
    // Fall back to the public preview on an upstream catalog outage.
    const top = await getTopTracks(id).catch(() => []);
    const input = publicCatalog(artist, top.length ? top : sample);
    if (input.index.length >= 4) {
      const catalog = await classifyCatalog(config.model, input);
      if (catalog && await saveFanCache(client, id, version, token, JSON.stringify(catalog))) {
        return catalog;
      }
    }
  } catch (error) {
    // Never log the provider body, request headers or a user's songs.
    const code = error instanceof FanAnalysisError ? error.code : "response";
    console.warn("Fan catalog analysis unavailable", code);
    const unavailable = code === "identity" || /^gateway (401|402|403|429)\b/.test(code);
    await failFanCache(client, id, version, token, unavailable);
    if (error instanceof FanAnalysisError) throw error;
    throw new FanAnalysisError(error instanceof SyntaxError ? "response" : "connection");
  }
  await failFanCache(client, id, version, token);
  return null;
}
