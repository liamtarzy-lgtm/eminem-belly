import "server-only";
import { unstable_cache } from "next/cache";
import { slugify } from "@/lib/site";
import { alternateTitleKey, catalogArtistIds, isLeadCredit } from "@/lib/artist-catalog";

// Live artist catalogs from Deezer (no API key; ~50 requests / 5s per IP).
// Raw responses go through Next's fetch cache and computed catalogs through
// unstable_cache, so each artist costs Deezer calls at most once a day,
// shared by every user.

const DAY = 60 * 60 * 24;
const BASE = "https://api.deezer.com";

export type CatalogTrack = {
  deezerId: number;
  title: string;
  primaryArtist: string;
  primaryArtistId: number;
  /** An exact-title duet/rework stays available in search and browse. */
  manualOnly?: boolean;
  /** Equivalent releases under a linked solo or band billing. */
  otherLeadIds?: number[];
  featuredArtists: string[];
  album: string | null;
  artUrl: string | null;
  releaseDate: string | null;
  durationMs: number | null;
  /** Deezer popularity; higher = more popular. */
  popularity: number;
};

export type DeezerArtist = {
  id: number;
  name: string;
  picture: string | null;
  fans: number;
};

type RawTrack = {
  isrc?: string;
  id: number;
  title: string;
  title_short?: string;
  duration?: number;
  rank?: number;
  release_date?: string;
  readable?: boolean;
  artist: { id: number; name: string };
  contributors?: Array<{ id: number; name: string }>;
  album?: {
    id: number;
    title: string;
    cover_xl?: string;
    cover_big?: string;
    release_date?: string;
  };
};

type RawAlbum = {
  id: number;
  title: string;
  record_type: "album" | "ep" | "single" | "compile" | string;
  cover_xl?: string;
  cover_big?: string;
  release_date?: string;
};

export class CatalogUnavailableError extends Error {}

async function dz<T>(path: string, revalidate = DAY): Promise<T | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`${BASE}${path}`, { next: { revalidate } });
      if (!res.ok) return null;
      const body = (await res.json()) as T & { error?: { code: number } };
      if (body && typeof body === "object" && "error" in body && body.error) {
        if (body.error.code === 4) {
          // quota exceeded (50 req / 5s window) — back off and retry
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
          continue;
        }
        return null;
      }
      return body;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  return null;
}

// Run fn over items with bounded concurrency; `gapMs` paces each worker
// so bulk builds stay well under Deezer's rate limit and leave headroom
// for interactive requests (search, queue).
async function pool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  gapMs = 0,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
        if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
      }
    }),
  );
  return out;
}

// ── Title normalization / filtering ─────────────────────────────────────

const VARIANT =
  /\b(live|instrumental|karaoke|a ?cappella|acapella|sped ?up|slowed|reverb|8d audio|voice memo|commentary|demo|remix|remixed|mix\b(?! ?tape)|radio edit|clean version|edited|nightcore|cover|tribute|originally performed)\b/i;

/** Collapse a title to the "same song" key (strip (feat…), (Taylor's Version)…). */
export function songKey(title: string): string {
  return title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s*[([][^)\]]*[)\]]/g, " ")
    .replace(/\s+-\s+.*$/, "")
    .replace(/[‘’'`´]/g, "")
    .replace(/[^\p{L}\p{M}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ── Original albums ─────────────────────────────────────────────────────
// A song usually ships on several releases: the studio album, a single, a
// deluxe reissue, a greatest-hits set. Each song is shown once, credited to
// the album it first came out on ("Till I Collapse" → The Eminem Show, not
// Curtain Call).

type AlbumMeta = {
  title: string;
  art: string | null;
  releaseDate: string | null;
  type: string;
};

const REPACKAGE =
  /\b(greatest hits|best of|the hits|number ones|essentials?|the collection|anthology|the singles|retrospective|curtain call)\b|\blive (at|in|from|on)\b|\(live\)|\blive$/i;
const REISSUE = /\b(deluxe|expanded|anniversary|bonus|special edition|collector'?s|remaster(ed)?|reissue|platinum edition|complete edition)\b/i;

export function isRepackage(album: { title: string; record_type?: string }): boolean {
  return album.record_type === "compile" || REPACKAGE.test(album.title);
}

const TYPE_RANK: Record<string, number> = { album: 0, ep: 1, single: 2 };

// Lower sorts first: studio albums before EPs/singles before compilations,
// then earliest release, with reissues breaking ties last.
function albumOrder(a: AlbumMeta): [number, number, string, number] {
  return [
    isRepackage({ title: a.title, record_type: a.type }) ? 1 : 0,
    TYPE_RANK[a.type] ?? 3,
    a.releaseDate ?? "9999",
    REISSUE.test(a.title) ? 1 : 0,
  ];
}

function isBetterAlbum(a: AlbumMeta, b: AlbumMeta): boolean {
  const x = albumOrder(a);
  const y = albumOrder(b);
  for (let i = 0; i < x.length; i++) {
    if (x[i] !== y[i]) return x[i] < y[i];
  }
  return false;
}

/**
 * Key for one *recording* of a song: drops (feat. …) credits but keeps
 * version tags, so "Love Story (Taylor's Version)" stays on the re-recorded
 * album rather than being credited to the 2008 original.
 */
function versionKey(title: string, artist: string): string {
  const t = title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/g, " ")
    .replace(/\b(explicit|clean|album version)\b/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
  return `${t}|${songKey(artist)}`;
}

type OriginalAlbums = Map<string, AlbumMeta>;

function noteAlbum(map: OriginalAlbums, t: RawTrack, album: AlbumMeta) {
  const key = versionKey(t.title, t.artist.name);
  const prev = map.get(key);
  if (!prev || isBetterAlbum(album, prev)) map.set(key, album);
}

function withOriginalAlbum(t: CatalogTrack, map: OriginalAlbums): CatalogTrack {
  const album = map.get(versionKey(t.title, t.primaryArtist));
  if (!album) return t;
  return {
    ...t,
    album: album.title,
    artUrl: album.art ?? t.artUrl,
    releaseDate: album.releaseDate ?? t.releaseDate,
  };
}

function albumMeta(a: RawAlbum): AlbumMeta {
  return {
    title: a.title,
    art: a.cover_xl ?? a.cover_big ?? null,
    releaseDate: a.release_date ?? null,
    type: a.record_type,
  };
}

async function fetchAlbums(artistId: number): Promise<RawAlbum[] | null> {
  const albums: RawAlbum[] = [];
  for (let index = 0; index < 500; index += 100) {
    const page = await dz<{ data: RawAlbum[]; next?: string }>(
      `/artist/${artistId}/albums?limit=100&index=${index}`,
    );
    if (!page) return null;
    albums.push(...page.data);
    if (!page.next) break;
  }
  return albums;
}

async function catalogAlbums(artistId: number) {
  const pages = await Promise.all(catalogArtistIds(artistId).map(fetchAlbums));
  if (!pages[0]) return null;
  const albums = pages.flatMap(page => page ?? []);
  return [...new Map(albums.map(album => [album.id, album])).values()];
}

function fetchAlbumTracks(albumId: number) {
  return dz<{ data: RawTrack[] }>(`/album/${albumId}/tracks?limit=100`);
}

function isVariant(title: string): boolean {
  return VARIANT.test(title);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Does the title credit this artist, e.g. "Song (feat. X)" / "[with X]"? */
function titleCredits(title: string, artistName: string): boolean {
  const re = new RegExp(
    `[([](?:feat\\.?|ft\\.?|featuring|with)[^)\\]]*\\b${escapeRe(artistName)}\\b`,
    "i",
  );
  return re.test(title);
}

// Joint singles often have a plain title and just one primary artist.
// Use the actual credit IDs, including co-leads, when Deezer supplies them.
function creditedTo(track: RawTrack, artistId: number, artistName: string) {
  return isLeadCredit(artistId, track.artist.id) ||
    track.contributors?.some((artist) => artist.id === artistId) ||
    (!!artistName && titleCredits(track.title, artistName));
}

function featuredFromTitle(title: string): string[] {
  const m = title.match(/[([](?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/i);
  if (!m) return [];
  return m[1]
    .split(/\s*(?:,|&| and | x )\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function toCatalog(
  t: RawTrack,
  album?: { title: string; art: string | null; releaseDate: string | null },
): CatalogTrack {
  const contributors = (t.contributors ?? [])
    .map((c) => c.name)
    .filter((n) => n !== t.artist.name);
  return {
    deezerId: t.id,
    title: t.title,
    primaryArtist: t.artist.name,
    primaryArtistId: t.artist.id,
    featuredArtists: contributors.length ? contributors : featuredFromTitle(t.title),
    album: album?.title ?? t.album?.title ?? null,
    artUrl: album?.art ?? t.album?.cover_xl ?? t.album?.cover_big ?? null,
    releaseDate: album?.releaseDate ?? t.album?.release_date ?? t.release_date ?? null,
    durationMs: t.duration ? t.duration * 1000 : null,
    popularity: t.rank ?? 0,
  };
}

// ── Artists ─────────────────────────────────────────────────────────────

async function fetchArtistSearch(query: string): Promise<DeezerArtist[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await dz<{
    data: Array<{ id: number; name: string; picture_xl?: string; picture_big?: string; nb_fan?: number }>;
  }>(`/search/artist?q=${encodeURIComponent(q)}&limit=8`, 0);
  if (!res) throw new CatalogUnavailableError("artist search");
  return res.data.map((a) => ({
    id: a.id,
    name: a.name,
    picture: a.picture_xl ?? a.picture_big ?? null,
    fans: a.nb_fan ?? 0,
  }));
}

// Deezer can return an error within HTTP 200. Cache only validated results.
export const lookupArtists = unstable_cache(fetchArtistSearch, ["deezer-artist-search-v1"], {
  revalidate: 60 * 60,
});

export function searchArtists(query: string): Promise<DeezerArtist[]> {
  return lookupArtists(query).catch(() => []);
}

export async function getDeezerArtist(id: number): Promise<DeezerArtist | null> {
  const a = await dz<{ id: number; name: string; picture_xl?: string; nb_fan?: number }>(
    `/artist/${id}`,
  );
  if (!a?.id) return null;
  return { id: a.id, name: a.name, picture: a.picture_xl ?? null, fans: a.nb_fan ?? 0 };
}

/** What's charting right now — the landing page's "popular" picks. */
async function fetchChartArtists(limit = 24): Promise<DeezerArtist[]> {
  const res = await dz<{
    data: Array<{ id: number; name: string; picture_xl?: string; picture_big?: string }>;
  }>(`/chart/0/artists?limit=${limit}`, 0);
  if (!res) throw new CatalogUnavailableError("artist chart");
  return res.data.map((a) => ({
    id: a.id,
    name: a.name,
    picture: a.picture_xl ?? a.picture_big ?? null,
    fans: 0,
  }));
}

export const getChartArtists = unstable_cache(fetchChartArtists, ["deezer-artist-chart-v1"], {
  revalidate: DAY,
});

/** Resolve a URL slug ("taylor-swift") to the best-known artist of that name. */
export async function findArtistBySlug(slug: string): Promise<DeezerArtist | null> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return null;
  const hits = await lookupArtists(slug.replace(/-/g, " "));
  const exact = hits.filter((a) => slugify(a.name) === slug);
  if (exact.length === 0) return null;
  return exact.reduce((best, a) => (a.fans > best.fans ? a : best));
}

export async function getDeezerTrack(id: number, credit?: { deezerArtistId: number; name: string }) {
  const t = await dz<RawTrack>(`/track/${id}`);
  if (t?.id !== id || !t.artist?.id) return null;
  if (credit && !creditedTo(t, credit.deezerArtistId, credit.name)) return null;
  return { ...toCatalog(t), artistId: t.artist.id, isrc: t.isrc };
}

// ── Catalogs ────────────────────────────────────────────────────────────

// Public previews only need a sample of tracks. Fetching each studio album is
// reserved for the real ranking flow, which also resolves original releases.
export async function fetchArtistSample(artistId: number, allowEmpty = false): Promise<CatalogTrack[]> {
  const res = await dz<{ data: RawTrack[] }>(`/artist/${artistId}/top?limit=100`, 0);
  if (!Array.isArray(res?.data) || (!allowEmpty && !res.data.length)) {
    throw new CatalogUnavailableError(`artist preview for ${artistId}`);
  }
  return res.data
    .filter((t) => t.artist?.id === artistId && t.artist.name && t.title && !isVariant(t.title))
    .map((t) => toCatalog(t));
}

export async function buildArtistPreview(artistId: number, limit = 25): Promise<CatalogTrack[]> {
  const pages = await Promise.all(catalogArtistIds(artistId).map(id =>
    id === artistId ? fetchArtistSample(id) : fetchArtistSample(id).catch(() => []),
  ));
  return dedupe(pages.flat(), true, artistId).slice(0, limit);
}

export const getArtistPreview = unstable_cache(buildArtistPreview, ["artist-preview-v2"], {
  revalidate: DAY,
});

// Contributor IDs also appear on samples, even as "Main". Prefer a lead
// recording when the same multi-word title (or its long reordered form)
// turns up under another act. Preserve unrelated duets and guest verses.
// Compare BEFORE excluding already ranked songs. Otherwise a rework would
// surface as soon as someone ranked the original.
function preferLeads(artistId: number, tracks: CatalogTrack[], reference: CatalogTrack[] = []) {
  const titles = new Set<string>();
  const variants = new Set<string>();
  for (const track of [...tracks, ...reference]) {
    if (!isLeadCredit(artistId, track.primaryArtistId)) continue;
    const title = songKey(track.title);
    if (title.includes(" ")) titles.add(title);
    const variant = alternateTitleKey(track.title);
    if (variant) variants.add(variant);
  }
  const main: CatalogTrack[] = [];
  const alternates: CatalogTrack[] = [];
  for (const track of tracks) {
    if (!isLeadCredit(artistId, track.primaryArtistId)) {
      // A second performance of the exact same title may be a real duet.
      // Keep that choice under its own billing, after the original.
      if (titles.has(songKey(track.title))) {
        alternates.push({ ...track, manualOnly: true });
        continue;
      }
      if (variants.has(alternateTitleKey(track.title))) continue;
    }
    main.push(track);
  }
  return [...main, ...alternates];
}

/** Fast path: the artist's most popular tracks, including verified features. */
export async function buildTopTracks(artistId: number): Promise<CatalogTrack[]> {
  {
    const pages = await Promise.all(catalogArtistIds(artistId).map(id =>
      dz<{ data: RawTrack[] }>(`/artist/${id}/top?limit=100`),
    ));
    // Throwing (instead of returning []) keeps a failed lookup out of the
    // cache, so the next request retries.
    if (!pages.every((page, i) => Array.isArray(page?.data) && (!i || page.data.length))) {
      throw new CatalogUnavailableError(`top tracks for ${artistId}`);
    }
    const raw = pages.flatMap((page, index) => (page?.data ?? []).filter(t =>
      t.artist?.id && t.title && (index === 0 || isLeadCredit(artistId, t.artist.id)),
    ));
    const artistName = raw.find(t => t.artist.id === artistId)?.artist.name ?? "";
    // Deezer's top list often credits a hit to a compilation. Look through
    // the studio albums (a handful of calls, shared with the full build via
    // the fetch cache) to credit each song to its original album.
    const originals: OriginalAlbums = new Map();
    const studio = ((await catalogAlbums(artistId)) ?? [])
      .filter((a) => a.record_type === "album" && !isRepackage(a))
      .sort((a, b) => (a.release_date ?? "9999").localeCompare(b.release_date ?? "9999"))
      .filter(
        (a, i, all) =>
          !REISSUE.test(a.title) || !all.slice(0, i).some((b) => a.title.startsWith(b.title)),
      )
      .slice(0, 24);
    await pool(studio, 4, async (a) => {
      const tracks = await fetchAlbumTracks(a.id);
      for (const t of tracks?.data ?? []) noteAlbum(originals, t, albumMeta(a));
    });
    const tracks = raw.filter(t => !isVariant(t.title) && creditedTo(t, artistId, artistName))
      .map(t => withOriginalAlbum(toCatalog(t), originals));
    return preferLeads(artistId, dedupe(tracks, true, artistId));
  }
}
const cachedTopTracks = unstable_cache(buildTopTracks, ["deezer-top-v3"], {
  revalidate: DAY,
});

export async function getTopTracks(artistId: number) {
  try {
    return await cachedTopTracks(artistId);
  } catch (error) {
    // A band outage mustn't make the solo catalog unusable or turn a
    // sample into the recommended version. Don't cache this partial set.
    if (catalogArtistIds(artistId).length === 1) throw error;
    return dedupe(await fetchArtistSample(artistId));
  }
}

/**
 * Full catalog: every album/EP/single tracklist + top tracks + features
 * found by search. Only built for
 * browsing or when the regular queue runs low on popular songs.
 */
export async function buildFullCatalog(
  artistId: number,
  artistName: string,
): Promise<CatalogTrack[]> {
  {
    const albums = await catalogAlbums(artistId);
    if (!albums) throw new CatalogUnavailableError(`albums for ${artistId}`);
    let failedAlbums = 0;
    const originals: OriginalAlbums = new Map();

    const own = (
      await pool(
        albums.filter((a) => a.record_type !== "compile"),
        2,
        async (a) => {
          const res = await fetchAlbumTracks(a.id);
          if (!res) failedAlbums++;
          const meta = albumMeta(a);
          const tracks = (res?.data ?? []).filter(
            (t) => creditedTo(t, artistId, artistName),
          );
          for (const t of tracks) noteAlbum(originals, t, meta);
          return tracks.map((t) => ({ track: toCatalog(t, meta), type: a.record_type }));
        },
        250, // 2 workers × 250ms gap ≈ 6 req/s, under Deezer's 10/s
      )
    ).flat();
    // Don't cache a badly incomplete catalog — let the next request rebuild.
    if (failedAlbums > Math.max(2, albums.length * 0.1)) {
      throw new CatalogUnavailableError(
        `${failedAlbums}/${albums.length} album lookups failed for ${artistId}`,
      );
    }

    const [top, ...searchPages] = await Promise.all([
      cachedTopTracks(artistId),
      ...[0, 100, 200].map((i) =>
        dz<{ data: RawTrack[] }>(
          `/search?q=${encodeURIComponent(artistName)}&limit=100&index=${i}`,
        ),
      ),
    ]);
    const results = searchPages.flatMap((p) => p?.data ?? []);
    const features = results
      .filter((t) => t.artist.id !== artistId && creditedTo(t, artistId, artistName))
      .map((t) => toCatalog(t));
    const known = [...top, ...own.map((o) => o.track), ...features];
    const collaborations = await checkCredits(artistId, artistName, results, known, 8);

    // One entry per song (the most popular recording), credited to the
    // album that recording first appeared on.
    const tracks = [...known, ...collaborations].filter(t => !isVariant(t.title))
      .map(t => withOriginalAlbum(t, originals));
    return preferLeads(artistId, dedupe(tracks, true, artistId));
  }
}
const cachedFullCatalog = unstable_cache(
  buildFullCatalog,
  ["deezer-full-v4"],
  { revalidate: DAY },
);

// One entry per song. Same-song duplicates (album vs single, "(Taylor's
// Version)" vs original, clean vs explicit) collapse to the most popular
// version. Album credits are settled before this (withOriginalAlbum).
function dedupe(tracks: CatalogTrack[], byPopularity = true, artistId?: number): CatalogTrack[] {
  const byKey = new Map<string, CatalogTrack>();
  const linked = artistId !== undefined && catalogArtistIds(artistId).length > 1;
  for (const t of tracks) {
    if (t.durationMs !== null && t.durationMs < 60_000) continue; // skits/intros
    const title = songKey(t.title);
    if (!title) continue;
    const lead = linked && isLeadCredit(artistId, t.primaryArtistId);
    const key = `${title}|${lead ? "#lead" : songKey(t.primaryArtist)}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, t);
    } else if (lead) {
      const best = t.popularity > prev.popularity ? t : prev;
      const ids = new Set([prev.deezerId, t.deezerId, ...(prev.otherLeadIds ?? []), ...(t.otherLeadIds ?? [])]);
      ids.delete(best.deezerId);
      byKey.set(key, { ...best, otherLeadIds: [...ids] });
    } else if (t.popularity > prev.popularity) {
      byKey.set(key, t);
    }
  }
  const out = [...byKey.values()];
  // Catalogs sort by popularity; searches keep Deezer's relevance order.
  return byPopularity ? out.sort((a, b) => b.popularity - a.popularity) : out;
}

// Search rows often omit co-leads and guest performers. Only a credit on
// the actual track qualifies. Neither a matching title nor an album credit
// establishes that this artist appears on this song.
async function checkCredits(
  artistId: number, artistName: string, candidates: RawTrack[], known: CatalogTrack[], limit: number,
) {
  const seen = new Set(known.map((t) => `${songKey(t.title)}|${songKey(t.primaryArtist)}`));
  const ids = new Set<number>();
  for (const track of candidates) {
    if (track.contributors?.length || isVariant(track.title) || creditedTo(track, artistId, artistName)) continue;
    const key = `${songKey(track.title)}|${songKey(track.artist.name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ids.add(track.id);
    if (ids.size === limit) break;
  }
  const details = await pool([...ids], 2, (id) => dz<RawTrack>(`/track/${id}`), limit > 4 ? 250 : 0);
  return details.flatMap((track) =>
    track?.artist && ids.has(track.id) && creditedTo(track, artistId, artistName) ? [toCatalog(track)] : [],
  );
}

/** Track search scoped to one artist (their own songs + features). */
export async function searchArtistTracks(
  artistId: number,
  artistName: string,
  query: string,
  useTopTracks = true,
): Promise<CatalogTrack[]> {
  const q = query.trim().slice(0, 150);
  const key = songKey(q);
  if (!key) return [];
  const words = key.split(" ");
  const alternate = alternateTitleKey(q);
  function matches(title: string, primary: string) {
    const text = `${songKey(title)} ${songKey(primary)}`;
    return words.every((word) => text.includes(word)) ||
      (!!alternate && alternateTitleKey(title) === alternate);
  }
  const exact = (track: CatalogTrack) => songKey(track.title) === key;
  // The normal matchup queue already has the artist's top tracks, including
  // co-billed songs. Don't build a full discography on each keystroke.
  const top = useTopTracks ? await getTopTracks(artistId).catch(() => []) : [];
  const known = top.filter((t) => matches(t.title, t.primaryArtist));
  const bestFirst = (a: CatalogTrack, b: CatalogTrack) => Number(exact(b)) - Number(exact(a));
  if (known.some(t => isLeadCredit(artistId, t.primaryArtistId) &&
    (exact(t) || (alternate && alternateTitleKey(t.title) === alternate)))) {
    return known.sort(bestFirst).slice(0, 20);
  }

  const res = await dz<{ data: RawTrack[] }>(
    `/search?q=${encodeURIComponent(`${q} ${artistName}`)}&limit=50`,
    60 * 60,
  );
  const candidates = (res?.data ?? []).filter((t) =>
    !isVariant(t.title) && matches(t.title, t.artist.name),
  );
  if (!res && !known.length) throw new CatalogUnavailableError("track search");
  const hits = [...known, ...candidates.filter((t) => creditedTo(t, artistId, artistName)).map((t) => toCatalog(t))];
  if (key.length >= 3 && !hits.some(exact)) {
    candidates.sort((a, b) => Number(songKey(b.title) === key) - Number(songKey(a.title) === key));
    hits.push(...await checkCredits(artistId, artistName, candidates, hits, 4));
  }
  return preferLeads(artistId, dedupe(hits, false, artistId), top).sort(bestFirst).slice(0, 20);
}

/** Global track search (the All list). */
export async function searchAllTracks(query: string): Promise<CatalogTrack[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await dz<{ data: RawTrack[] }>(
    `/search?q=${encodeURIComponent(q)}&limit=40`,
    60 * 60,
  );
  return dedupe(
    (res?.data ?? []).filter((t) => !isVariant(t.title)).map((t) => toCatalog(t)),
    false,
  ).slice(0, 20);
}

// Share a cold build between simultaneous browse and comparison requests.
// Keep only in-flight work in memory. Next caches the finished catalog.
const inflight = new Map<number, Promise<CatalogTrack[]>>();
export function getFullCatalog(artistId: number, artistName: string): Promise<CatalogTrack[]> {
  const existing = inflight.get(artistId);
  if (existing) return existing;
  const p = cachedFullCatalog(artistId, artistName)
    .finally(() => inflight.delete(artistId));
  inflight.set(artistId, p);
  return p;
}
