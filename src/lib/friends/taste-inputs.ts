import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { songKey } from "@/lib/deezer";
import { fanCatalogVersion, parseFanCatalog } from "@/lib/ranking/fan-catalog";
import { displayTitle, recordingInfo } from "@/lib/ranking/fan-records";
import { fanStyles, fanTraits, hasEditorialStyles } from "@/lib/ranking/fan-styles";
import { seasonOptions } from "@/lib/screen/seasons";
import { tones } from "@/lib/screen/taste";
import type { TastePick } from "./throughline";
import { visibleList } from "./visibility";

type Row = Pick<TastePick, "kind" | "id" | "title" | "image" | "credit" | "rank" | "weight" | "year"> & {
  listKey: string;
  genres: string | null;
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

// The caller authorizes profile access. Filter *before* choosing artists,
// resolving ties or assigning weights, including on the owner's public preview.
export async function getTasteInputs(ownerId: string, own: boolean, publicOnly: boolean): Promise<TastePick[]> {
  if (!ownerId || ownerId.startsWith("guest_")) return [];
  const { rankings, screenRankings, songs, artists, screenTitles } = schema;
  const ownerView = own && !publicOnly;
  const music = ownerView ? sql`1` : visibleList(ownerId, rankings.listKey, publicOnly);
  const screens = ownerView ? sql`1` : visibleList(ownerId, screenRankings.kind, publicOnly);

  // Mirror withDisplayRanks and withScreenRanks. Share each tie's available
  // points (5, 4, 3, 2, 1) evenly across all peers, even across fifth place.
  // Omit oversized ties as a whole. All songs decides a recording's placement
  // even when it falls below fifth on that visible list. For artist names,
  // use CASE because hosted libSQL requires GROUP BY before HAVING.
  const rows = await db.all<Row>(sql`
    WITH music AS (
      SELECT list_key, song_id, position, tied_with_song_id FROM ${rankings}
      WHERE user_id = ${ownerId} AND ${music}
    ), leaders AS (
      SELECT list_key FROM music JOIN ${artists} a ON a.id = substr(list_key, 3)
      WHERE list_key = 'a:' || a.id
      GROUP BY list_key ORDER BY count(*) DESC, list_key LIMIT 5
    ), placements(kind, list_key, item, position, tied_song, tie_group) AS (
      SELECT 'songs', list_key, song_id, position, tied_with_song_id, NULL FROM music
      WHERE list_key = 'all' OR list_key IN (SELECT list_key FROM leaders)
      UNION ALL
      SELECT kind, kind, title_id, position, NULL, nullif(tie_group, '') FROM ${screenRankings}
      WHERE user_id = ${ownerId} AND ${screens}
    ), neighbors AS (
      SELECT kind, list_key, item, row_number() OVER list AS n,
             tied_song = lag(item) OVER list OR item = lag(tied_song) OVER list
               OR tie_group = lag(tie_group) OVER list AS tied
      FROM placements WINDOW list AS (PARTITION BY list_key ORDER BY position)
    ), ranked AS (
      SELECT *, max(CASE WHEN tied THEN NULL ELSE n END) OVER (
        PARTITION BY list_key ORDER BY n
      ) AS display_rank FROM neighbors
    ), favorites AS (
      SELECT *, avg(max(0, 6 - n)) OVER peers AS weight, count(*) OVER peers AS size
      FROM ranked WHERE display_rank <= 5
      WINDOW peers AS (PARTITION BY list_key, display_rank)
    )
    SELECT f.kind, f.list_key AS listKey, cast(f.item AS text) AS id, f.display_rank AS rank, f.weight,
           coalesce(s.title, t.title) AS title, coalesce(s.art_url, t.poster) AS image, t.year, t.genres,
           CASE WHEN f.kind = 'books' THEN coalesce(t.author, '')
                WHEN f.kind = 'songs' THEN coalesce(a.name, s.primary_artist)
                ELSE cast(coalesce(t.year, '') AS text) END AS credit,
           a.deezer_artist_id AS artistId, a.picture_url AS artistImage,
           s.deezer_track_id AS trackId, s.album, s.release_date AS releaseDate
    FROM favorites f
    LEFT JOIN ${songs} s ON f.kind = 'songs' AND s.id = f.item
    LEFT JOIN ${screenTitles} t ON t.kind = f.kind AND t.id = f.item
    LEFT JOIN ${artists} a ON f.kind = 'songs' AND a.id = CASE WHEN f.list_key <> 'all' THEN substr(f.list_key, 3)
      ELSE (SELECT CASE WHEN count(*) = 1 THEN min(id) END FROM ${artists}
            WHERE name = s.primary_artist COLLATE NOCASE) END
    WHERE f.size <= 50 AND (f.kind <> 'songs' OR f.list_key = 'all' OR f.item NOT IN (
      SELECT song_id FROM music WHERE list_key = 'all'
    ))
    ORDER BY f.list_key = 'all' DESC, f.weight DESC, f.list_key, f.item
  `);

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
      const values = parse(r.genres);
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
