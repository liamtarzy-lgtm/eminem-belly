import "server-only";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { songKey } from "@/lib/deezer";
import { fanCatalogVersion, parseFanCatalog } from "@/lib/ranking/fan-catalog";
import { displayTitle, recordingInfo } from "@/lib/ranking/fan-records";
import { fanStyles, fanTraits, hasEditorialStyles } from "@/lib/ranking/fan-styles";
import { isScreenKind } from "@/lib/screen/types";
import { seasonOptions } from "@/lib/screen/seasons";
import { tones } from "@/lib/screen/taste";
import type { TastePick } from "./throughline";
import { visibleList } from "./visibility";

type Row = Pick<TastePick, "kind" | "id" | "title" | "image" | "credit" | "rank" | "weight" | "year"> & {
  listKey: string;
  genres: string[];
  artistId: number | null;
  artistImage: string | null;
  trackId: number | null;
  album: string | null;
  releaseDate: string | null;
};

function parse(value: string | null): unknown {
  if (!value) return null;
  try { return JSON.parse(value); } catch { return null; }
}

// Only the fixed editorial catalogs are reused between requests. No user,
// ranking or unknown artist keys enter this map.
const editorial = new Map<number, Map<string, string[]>>();
function songTraits(id: number, title: string) {
  if (!hasEditorialStyles(id)) return [];
  let labels = editorial.get(id);
  if (!labels) {
    labels = fanTraits(id);
    for (const [key, style] of fanStyles(id)) labels.set(key, [...(labels.get(key) ?? []), style.label]);
    editorial.set(id, labels);
  }
  return labels.get(songKey(title)) ?? [];
}

// A profile view can reuse tags, but must never trigger inference or create
// tables. Either cache can be absent until a listener first requests a card.
async function screenTags(rows: Row[]) {
  const tags = new Map<string, string[]>();
  const keys = rows.filter(r => r.kind !== "songs").map(r => [r.kind, r.id]);
  if (!keys.length) return tags;
  const cached = await db.all<{ kind: string; id: string; payload: string }>(sql`
    SELECT kind, item_id AS id, payload FROM ${schema.screenTasteCache}
    WHERE version = 1 AND payload IS NOT NULL AND (kind, item_id) IN (
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(${JSON.stringify(keys)})
    )
  `).catch(() => []);
  for (const { kind, id, payload } of cached) {
    const labels = parse(payload);
    if (Array.isArray(labels) && labels.length <= 2 && labels.every(tag => tones.includes(tag))) {
      tags.set(kind + "/" + id, [...new Set(labels)]);
    }
  }
  return tags;
}

async function songTags(rows: Row[]) {
  const tags = new Map<string, string[]>();
  const ids = new Set(rows.flatMap(r => r.artistId && r.trackId && !hasEditorialStyles(r.artistId) ? [r.artistId] : []));
  if (!ids.size) return tags;
  const cached = await db.all<{ id: number; payload: string }>(sql`
    SELECT artist_id AS id, payload FROM ${schema.fanArtistCache}
    WHERE version BETWEEN 1 AND ${fanCatalogVersion} AND payload IS NOT NULL
      AND artist_id IN (SELECT value FROM json_each(${JSON.stringify([...ids])}))
    ORDER BY version
  `).catch(() => []);
  for (const { id, payload } of cached) {
    const catalog = parseFanCatalog(parse(payload));
    if (!catalog) continue;
    catalog.tracks.forEach((track, i) => {
      const labels = catalog.groups.filter(g => g.songs.includes(i + 1)).map(g => g.trait);
      tags.set(id + "/" + track.id, labels);
    });
  }
  return tags;
}

type Placed = Omit<Row, "rank" | "weight"> & {
  tie: string | null;
  inAll?: boolean;
};

function topFive(items: Placed[]) {
  const picks: Row[] = [];
  for (let i = 0; i < Math.min(5, items.length);) {
    let end = i + 1;
    while (end < items.length) {
      const a = items[end - 1], b = items[end];
      const tied = a.kind === "songs" ? a.tie === b.id || b.tie === a.id : a.tie && a.tie === b.tie;
      if (!tied) break;
      end++;
    }
    // At most 55 rows are read per list. A group larger than 50 can never
    // be mistaken for a complete tie, even if it starts in fifth place.
    if (end - i <= 50) {
      let points = 0;
      for (let j = i; j < Math.min(5, end); j++) points += 5 - j;
      for (const item of items.slice(i, end)) {
        if (!item.inAll) picks.push({ ...item, rank: i + 1, weight: points / (end - i) });
      }
    }
    i = end;
  }
  return picks;
}

// Repeat the access check on the rows themselves. A stale list key must
// never cause a newly hidden list to leak into the card.
async function readList(ownerId: string, own: boolean, publicOnly: boolean, key: string): Promise<Placed[]> {
  const { rankings: r, screenRankings: sr, songs: s, artists: a, screenTitles: t } = schema;
  if (isScreenKind(key)) {
    const rows = await db.select({
      id: t.id, title: t.title, image: t.poster, year: t.year, author: t.author,
      genres: t.genres, tie: sr.tieGroup,
    }).from(sr).innerJoin(t, and(eq(t.kind, sr.kind), eq(t.id, sr.titleId)))
      .where(and(eq(sr.userId, ownerId), eq(sr.kind, key), own ? undefined : visibleList(ownerId, sr.kind, publicOnly)))
      .orderBy(sr.position).limit(55);
    return rows.map(row => ({
      ...row, listKey: key, kind: key, credit: key === "books" ? row.author ?? "" : String(row.year ?? ""),
      artistId: null, artistImage: null, trackId: null, album: null, releaseDate: null,
    }));
  }
  const visible = own ? undefined : visibleList(ownerId, r.listKey, publicOnly);
  const all = db.select({ id: r.songId }).from(r)
    .where(and(eq(r.userId, ownerId), eq(r.listKey, "all"), visible));
  const rows = await db.select({
    songId: s.id, title: s.title, credit: s.primaryArtist, image: s.artUrl, artistName: a.name,
    artistId: a.deezerArtistId, artistImage: a.pictureUrl, trackId: s.deezerTrackId,
    album: s.album, releaseDate: s.releaseDate, tied: r.tiedWithSongId,
    inAll: key === "all" ? sql<number>`0` : inArray(r.songId, all),
  }).from(r).innerJoin(s, eq(r.songId, s.id))
    .leftJoin(a, key === "all"
      ? eq(a.id, sql`(SELECT CASE WHEN count(*) = 1 THEN min(id) END FROM ${a} WHERE name = ${s.primaryArtist} COLLATE NOCASE)`)
      : eq(a.id, Number(key.slice(2))))
    .where(and(eq(r.userId, ownerId), eq(r.listKey, key), visible)).orderBy(r.position).limit(55);
  return rows.map(row => ({
    ...row, kind: "songs", id: String(row.songId), credit: row.artistName ?? row.credit, listKey: key,
    tie: row.tied === null ? null : String(row.tied), inAll: Boolean(row.inAll), year: null, genres: [],
  }));
}

// Reuse the verified profile's list selection. Other server callers can
// discover the same most-ranked visible artists without a profile fetch.
export async function getTasteInputs(ownerId: string, own: boolean, publicOnly: boolean, visibleKeys?: string[]): Promise<TastePick[]> {
  if (!ownerId || ownerId.startsWith("guest_")) return [];
  const ownerView = own && !publicOnly;
  let keys = visibleKeys;
  if (!keys) {
    const { rankings: r, artists: a } = schema;
    const leaders = await db.select({ key: r.listKey }).from(r)
      .innerJoin(a, eq(r.listKey, sql`'a:' || ${a.id}`))
      .where(and(eq(r.userId, ownerId), ownerView ? undefined : visibleList(ownerId, r.listKey, publicOnly)))
      .groupBy(r.listKey).orderBy(desc(count()), r.listKey).limit(5);
    keys = ["all", "movies", "shows", "books", ...leaders.map(l => l.key)];
  }
  const lists = await Promise.all(keys.map(key => readList(ownerId, ownerView, publicOnly, key)));
  const rows = lists.flatMap(topFive);

  // Prefer the All songs placement when a recording also leads an artist
  // list. Give the artist lists together at most one top five's worth of votes.
  const seen = new Set<string>();
  const picks = rows.filter(r => {
    if (r.kind !== "songs") return true;
    const key = r.trackId ? "track/" + r.trackId : "song/" + r.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const artistWeight = picks.reduce((sum, r) => sum + (r.listKey.startsWith("a:") ? r.weight : 0), 0);
  const [works, recordings] = await Promise.all([screenTags(picks), songTags(picks)]);
  return picks.map(r => {
    const { kind, id, rank, image, credit, weight } = r;
    if (kind !== "songs") {
      const values = r.genres;
      const genres = Array.isArray(values) ? values.filter(value => typeof value === "string") : [];
      const item = { id, title: r.title, poster: image, year: r.year, genres };
      const season = kind === "shows" && id.includes(":s") ? seasonOptions(item).find(s => s.id === id) : null;
      const traits = works.get(kind + "/" + id);
      return { kind, id, rank, image, credit, weight, genres, title: season?.title ?? r.title, year: r.year,
        ...(traits?.length && { traits, assisted: true }) };
    }
    const artistId = r.artistId ?? 0;
    const cached = recordings.get(artistId + "/" + r.trackId);
    const traits = cached ?? songTraits(artistId, r.title);
    return { kind, id, rank, image, credit, title: displayTitle(r.title), genres: [],
      weight: r.listKey === "all" ? weight : weight * 15 / Math.max(15, artistWeight),
      year: recordingInfo(artistId, r).year, artistImage: r.artistImage,
      ...(artistId && { artistId }), ...(traits.length && { traits }), ...(cached?.length && { assisted: true }) };
  });
}
