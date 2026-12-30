import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { EMINEM_DEEZER_ID, parseListKey } from "@/lib/lists";
import { isScreenKind } from "@/lib/screen/types";
import { publicListPath, publicProfilePath, rankingPath } from "./links";

// Group before joining so a 5,000-book shelf is still just one URL. No
// account names, email addresses, signatures or profile tokens are needed.
export async function publicRankingPaths(limit: number) {
  if (limit < 1) return [];
  const { rankings, screenRankings, artists, rankingVisibility } = schema;
  const rows = await db.all<{ id: string; key: string; showProfile: number; curated: number }>(sql`
    WITH lists(id, key) AS (
      SELECT user_id, list_key FROM ${rankings} WHERE user_id NOT GLOB 'guest_*' GROUP BY user_id, list_key
      UNION ALL
      SELECT user_id, kind FROM ${screenRankings} WHERE user_id NOT GLOB 'guest_*' GROUP BY user_id, kind
    )
    SELECT l.id, l.key, coalesce(p.audience, 'public') = 'public' AS showProfile,
           a.deezer_artist_id = ${EMINEM_DEEZER_ID} AS curated
    FROM lists l
    LEFT JOIN ${artists} a ON a.id = substr(l.key, 3)
    LEFT JOIN ${rankingVisibility} p ON p.user_id = l.id AND p.scope = 'profile'
    LEFT JOIN ${rankingVisibility} v ON v.user_id = l.id AND v.scope = l.key
    WHERE coalesce(p.audience, 'public') <> 'private'
      AND coalesce(v.audience, 'public') = 'public'
      AND (l.key IN ('all', 'books', 'movies', 'shows') OR l.key = 'a:' || a.id)
    ORDER BY l.id, l.key LIMIT ${limit}
  `);
  const paths = new Set<string>();
  for (const row of rows) {
    const key = isScreenKind(row.key) ? row.key : parseListKey(row.key);
    if (!key) continue;
    if (row.showProfile) paths.add(publicProfilePath(row.id));
    paths.add(row.curated ? rankingPath(row.id) : publicListPath(row.id, key));
    if (paths.size >= limit) break;
  }
  return [...paths].slice(0, limit);
}
