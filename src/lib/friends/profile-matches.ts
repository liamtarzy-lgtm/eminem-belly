import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";
import type { ScreenKind } from "@/lib/screen/types";
import { visibleList } from "./visibility";

export type ProfileMatch = {
  key: ListKey | ScreenKind;
  title: string;
  subtitle: string;
  pictureUrl: string | null;
  viewerRank: number;
  ownerRank: number;
};

type MatchCounts = Record<"songs" | ScreenKind, number>;
export type ProfileMatches = MatchCounts & { highlights: ProfileMatch[] };

/** The caller verifies access to this profile. Filter the owner's placements
 * before computing intersections, so even counts can't reveal a hidden pick. */
export async function getProfileMatches(viewerId: string, ownerId: string, publicOnly = false): Promise<ProfileMatches> {
  if (viewerId === ownerId || [viewerId, ownerId].some((id) => !id || id.startsWith("guest_"))) {
    return { songs: 0, movies: 0, shows: 0, books: 0, highlights: [] };
  }

  const { rankings, screenRankings, songs, artists, screenTitles } = schema;
  const music = visibleList(ownerId, rankings.listKey, publicOnly);
  const screens = visibleList(ownerId, screenRankings.kind, publicOnly);
  const [counts, highlights] = await Promise.all([
    // A track can appear on several artist lists and All songs. Count it once
    // even if the two people placed it on completely different lists.
    db.get<MatchCounts>(sql`
      WITH shared_songs AS (
        SELECT song_id FROM ${rankings} WHERE user_id = ${viewerId}
        INTERSECT
        SELECT song_id FROM ${rankings} WHERE user_id = ${ownerId} AND ${music}
      )
      SELECT (SELECT count(*) FROM shared_songs) AS songs,
             count(*) FILTER (WHERE mine.kind = 'movies') AS movies,
             count(*) FILTER (WHERE mine.kind = 'shows') AS shows,
             count(*) FILTER (WHERE mine.kind = 'books') AS books
      FROM ${screenRankings} mine
      JOIN ${screenRankings} theirs USING (kind, title_id)
      WHERE mine.user_id = ${viewerId} AND theirs.user_id = ${ownerId}
        AND ${visibleList(ownerId, sql`theirs.kind`, publicOnly)}
    `),

    // Match withDisplayRanks and withScreenRanks before filtering to top tens.
    // The last untied row number is the display rank, even across a long tie
    // at #10. Skip pairs of one-item lists, then favor the best worst rank
    // before comparing sums. Only winners need title metadata.
    db.all<ProfileMatch>(sql`
      WITH placements(category, list_key, user_id, item, position, tied_song, tie_group) AS (
        SELECT 'songs', list_key, user_id, song_id, position, tied_with_song_id, NULL
        FROM ${rankings} WHERE user_id IN (${viewerId}, ${ownerId})
          AND (user_id = ${viewerId} OR ${music})
        UNION ALL
        SELECT kind, kind, user_id, title_id, position, NULL, nullif(tie_group, '')
        FROM ${screenRankings} WHERE user_id IN (${viewerId}, ${ownerId})
          AND (user_id = ${viewerId} OR ${screens})
      ), neighbors AS (
        SELECT category, list_key, user_id, item, row_number() OVER list AS n,
               lead(item) OVER list IS NOT NULL AS has_next,
               tied_song = lag(item) OVER list OR item = lag(tied_song) OVER list
                 OR tie_group = lag(tie_group) OVER list AS tied
        FROM placements
        WINDOW list AS (PARTITION BY category, list_key, user_id ORDER BY position)
      ), ranked AS (
        SELECT *, max(CASE WHEN tied THEN NULL ELSE n END) OVER (
          PARTITION BY category, list_key, user_id ORDER BY n
        ) AS display_rank
        FROM neighbors
      ), shared AS (
        SELECT category, list_key, item,
               max(display_rank) FILTER (WHERE user_id = ${viewerId}) AS viewerRank,
               max(display_rank) FILTER (WHERE user_id = ${ownerId}) AS ownerRank
        FROM ranked
        WHERE display_rank <= 10
        GROUP BY category, list_key, item
        HAVING count(*) = 2 AND max(n > 1 OR has_next)
      ), favorites AS (
        SELECT shared.*, a.name AS artist, row_number() OVER (
          PARTITION BY category
          ORDER BY max(viewerRank, ownerRank), viewerRank + ownerRank, list_key, item
        ) AS choice
        FROM shared
        LEFT JOIN ${artists} a ON a.id = substr(list_key, 3)
        WHERE category <> 'songs' OR list_key = 'all' OR list_key = 'a:' || a.id
      )
      SELECT f.list_key AS key, coalesce(s.title, t.title) AS title,
             CASE WHEN f.category = 'songs' THEN coalesce(f.artist, 'All songs')
                  WHEN f.category = 'books' THEN 'Book' || coalesce(' · ' || t.author, '')
                  ELSE (CASE WHEN f.category = 'movies' THEN 'Movie' ELSE 'TV show' END)
                    || coalesce(' · ' || t.year, '') END AS subtitle,
             coalesce(s.art_url, t.poster) AS pictureUrl, viewerRank, ownerRank
      FROM favorites f
      LEFT JOIN ${songs} s ON f.category = 'songs' AND s.id = f.item
      LEFT JOIN ${screenTitles} t ON t.kind = f.category AND t.id = f.item
      WHERE choice = 1
      ORDER BY max(viewerRank, ownerRank), viewerRank + ownerRank, f.category
    `),
  ]);
  return { ...counts, highlights };
}
