import "server-only";
import type { TitlePage } from "./paging";
import { anthologyFor, anthologySearch, baseScreenId, isScreenId, seasonOptions } from "./seasons";
import { isScreenKind, screenGenre, type ScreenKind, type ScreenTitle } from "./types";

// Public metadata only. Browsing and searching never touch the ranking database.
const BASE = "https://v3-cinemeta.strem.io";
const TYPES = { shows: "series", movies: "movie" };
const ID = /^tt\d{7,10}$/;
const DAY = 86_400;
const poster = (id: string) => `https://images.metahub.space/poster/small/${id}/img`;

function starter(id: string, title: string, year: number, ...genres: string[]): ScreenTitle {
  return { id, title, year, genres, poster: poster(id) };
}

// A few verified favorites keep every genre usable if the live feed is down.
// These are suggestions only, never a database seed.
const STARTERS: Record<ScreenKind, ScreenTitle[]> = {
  shows: [
    starter("tt0903747", "Breaking Bad", 2008, "Crime", "Drama", "Thriller"),
    starter("tt0386676", "The Office", 2005, "Comedy"),
    starter("tt0944947", "Game of Thrones", 2011, "Drama", "Fantasy", "Action", "Adventure"),
    starter("tt4574334", "Stranger Things", 2016, "Drama", "Fantasy", "Horror", "Sci-Fi", "Mystery"),
    starter("tt0108778", "Friends", 1994, "Comedy", "Romance"),
    starter("tt11280740", "Severance", 2022, "Drama", "Mystery", "Sci-Fi"),
    starter("tt0096697", "The Simpsons", 1989, "Animation", "Comedy"),
    starter("tt3581920", "The Last of Us", 2023, "Action", "Adventure", "Drama"),
    starter("tt0795176", "Planet Earth", 2006, "Documentary", "Family"),
  ],
  movies: [
    starter("tt0468569", "The Dark Knight", 2008, "Crime", "Thriller", "Action", "Drama"),
    starter("tt1375666", "Inception", 2010, "Adventure", "Sci-Fi", "Thriller", "Action"),
    starter("tt0114709", "Toy Story", 1995, "Animation", "Adventure", "Comedy", "Family"),
    starter("tt0133093", "The Matrix", 1999, "Action", "Sci-Fi"),
    starter("tt0120338", "Titanic", 1997, "Drama", "Romance"),
    starter("tt0111161", "The Shawshank Redemption", 1994, "Drama"),
    starter("tt5052448", "Get Out", 2017, "Horror", "Mystery", "Thriller"),
    starter(
      "tt0120737",
      "The Lord of the Rings: The Fellowship of the Ring",
      2001,
      "Adventure",
      "Drama",
      "Fantasy",
    ),
    starter("tt7775622", "Free Solo", 2018, "Documentary", "Adventure", "Sport"),
  ],
};

type Meta = {
  id: string;
  type: string;
  name: string;
  genres?: string[];
  genre?: string[];
  year?: string | number;
  releaseInfo?: string;
  imdbRating?: string;
  poster?: string;
  adult?: boolean;
  isAdult?: boolean;
  trailers?: { type?: string; source?: string }[];
  trailerStreams?: { title?: string; ytId?: string }[];
};

async function request(
  path: string,
  revalidate: number,
  timeout = 3500,
): Promise<{ meta?: Meta; metas?: Meta[] }> {
  const response = await fetch(BASE + path, {
    next: { revalidate },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error("Title catalog unavailable");
  return response.json();
}

function valid(kind: ScreenKind, row: Meta) {
  if (row?.type !== TYPES[kind] || typeof row.id !== "string" || !ID.test(row.id)) return false;
  if (typeof row.name !== "string" || !row.name.trim() || row.adult || row.isAdult) return false;
  const genres = row.genres ?? row.genre;
  return (
    genres == null ||
    (Array.isArray(genres) && genres.every((g) => typeof g === "string" && !/^adult$/i.test(g.trim())))
  );
}

function normalize(kind: ScreenKind, row: Meta): ScreenTitle | null {
  if (!valid(kind, row)) return null;
  // A mismatched movie/series ID can produce a partial live fallback for an
  // unrelated work instead of a 404. Never accept that as a confirmed title.
  if (typeof row.poster === "string" && row.poster.startsWith("https://live.metahub.space/"))
    return null;
  const genres = row.genres ?? row.genre;
  if (!genres?.length) return null;
  const year = /^\d{4}/.exec(String(row.releaseInfo ?? row.year));
  return {
    id: row.id,
    title: row.name.trim(),
    year: year ? Number(year[0]) : null,
    genres,
    poster: poster(row.id),
  };
}

function matching(titles: (ScreenTitle | null)[], genre: string | null) {
  const result = new Map<string, ScreenTitle>();
  for (const title of titles) {
    if (title && (!genre || title.genres.includes(genre)) && !result.has(title.id)) {
      result.set(title.id, title);
    }
  }
  return [...result.values()];
}

// These are upstream windows, independent of the number of tiles displayed.
// Cinemeta can return fewer than 50 titles in the middle of the popular feed.
const browseWindow = 50;
const searchWindow = 20;

export async function discoverPage(
  kind: ScreenKind, genre: string | null, offset = 0,
): Promise<TitlePage> {
  if (!isScreenKind(kind) || (genre && !screenGenre(genre))) return { items: [], nextOffset: null };
  const filter = screenGenre(genre);
  const extras = new URLSearchParams();
  if (filter) extras.set("genre", filter);
  if (offset) extras.set("skip", String(offset));
  const suffix = extras.size ? `/${extras}` : "";
  const { metas } = await request(`/catalog/${TYPES[kind]}/top${suffix}.json`, 6 * 3600);
  if (!Array.isArray(metas)) throw new Error("Title catalog unavailable");
  const live = metas
    .sort((a, b) => (Number(b.imdbRating) || 0) - (Number(a.imdbRating) || 0))
    .map((row) => normalize(kind, row));
  return {
    items: matching(offset ? live : [...STARTERS[kind], ...live], filter),
    nextOffset: metas.length ? offset + browseWindow : null,
  };
}

// Serve the local picks immediately on an outage. Scrolling then retries
// the first live page instead of skipping ahead or repeating the starters.
export async function initialPicks(kind: ScreenKind, genre: string | null): Promise<TitlePage> {
  return discoverPage(kind, genre).catch(() => ({
    items: matching(STARTERS[kind], screenGenre(genre)), nextOffset: 0,
  }));
}

export async function discoverTitles(kind: ScreenKind, genre: string | null): Promise<ScreenTitle[]> {
  return (await initialPicks(kind, genre)).items;
}

// Keep trailer data out of ScreenTitle, ranking records and the picker response.
// The same metadata checks apply to saved picks and on-demand previews.
export async function catalogDetails(kind: ScreenKind, id: string, timeout?: number) {
  if (!isScreenKind(kind) || typeof id !== "string" || !ID.test(id)) return null;
  const { meta } = await request(`/meta/${TYPES[kind]}/${id}.json`, DAY, timeout);
  if (!meta || meta.id !== id) return null;
  const title = normalize(kind, meta);
  return title ? { title, trailers: meta.trailers, trailerStreams: meta.trailerStreams } : null;
}

async function details(kind: ScreenKind, id: string, timeout?: number): Promise<ScreenTitle | null> {
  if (!isScreenKind(kind)) return null;
  const known = STARTERS[kind].find((t) => t.id === id);
  if (known) return known;
  return (await catalogDetails(kind, id, timeout))?.title ?? null;
}

export async function lookupTitle(kind: ScreenKind, id: string): Promise<ScreenTitle | null> {
  if (typeof id !== "string" || !isScreenId(id)) return null;
  const base = baseScreenId(id);
  if (base !== id && (kind !== "shows" || !anthologyFor(id))) return null;
  const title = await details(kind, base).catch(() => null);
  if (!title || id === base) return title;
  return seasonOptions(title).find((option) => option.id === id) ?? null;
}

export async function searchPage(
  kind: ScreenKind,
  query: string,
  genre: string | null,
  offset = 0,
): Promise<TitlePage> {
  const term = query.trim();
  if (!isScreenKind(kind) || !term || term.length > 100 || (genre && !screenGenre(genre))) {
    return { items: [], nextOffset: null };
  }
  const filter = screenGenre(genre);
  const known = offset ? [] : matching(
    STARTERS[kind].filter((t) => t.title.toLowerCase().includes(term.toLowerCase())),
    filter,
  );
  const seriesId = kind === "shows" ? anthologySearch(term) : undefined;
  const search = seriesId ? anthologyFor(seriesId)!.name : term;
  const start = offset % searchWindow;
  const skip = offset - start;
  try {
    const { metas } = await request(
      `/catalog/${TYPES[kind]}/top/search=${encodeURIComponent(search)}${skip ? `&skip=${skip}` : ""}.json`,
      600,
    );
    if (!Array.isArray(metas)) throw new Error("Title catalog unavailable");
    // Search hits lack genres. Hydrate only the next slice of the cached
    // search window, moving forward even if none match the selected genre.
    const ids = [...new Set(metas.filter((row) => valid(kind, row)).map((row) => row.id))];
    const end = start + (term.length === 1 ? 3 : 8);
    const batch = new Set(!offset && seriesId ? [seriesId] : []);
    for (const id of ids.slice(start, end)) batch.add(id);
    const hits = await Promise.allSettled(
      [...batch].map((id, i) => details(kind, id, i === 0 ? 3500 : 1600)),
    );
    const titles = hits.flatMap((hit) => (hit.status === "fulfilled" ? [hit.value] : []));
    if (hits.length && !titles.length) throw new Error("Title catalog unavailable");
    const nextOffset = end < ids.length ? skip + end : metas.length >= searchWindow ? skip + searchWindow : null;
    return { items: matching([...titles, ...known], filter), nextOffset };
  } catch (error) {
    if (known.length) return { items: known, nextOffset: null };
    throw error;
  }
}

export async function searchTitles(kind: ScreenKind, query: string, genre: string | null) {
  return (await searchPage(kind, query, genre)).items;
}
