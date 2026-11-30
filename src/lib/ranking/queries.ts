import { db, schema } from "@/db";
import { and, asc, desc, eq, inArray, like, notInArray, or, sql } from "drizzle-orm";
import { rankToScore } from "@/lib/score";
import type { ListKey } from "@/lib/lists";

export type RankedSong = {
  rankingId: number;
  position: number;
  tiedWithSongId: number | null;
  song: typeof schema.songs.$inferSelect;
};

export async function getRanking(
  userId: string,
  listKey: ListKey,
): Promise<RankedSong[]> {
  return db
    .select({
      rankingId: schema.rankings.id,
      position: schema.rankings.position,
      tiedWithSongId: schema.rankings.tiedWithSongId,
      song: schema.songs,
    })
    .from(schema.rankings)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
    .where(
      and(
        eq(schema.rankings.userId, userId),
        eq(schema.rankings.listKey, listKey),
      ),
    )
    .orderBy(asc(schema.rankings.position))
    .all();
}

// Walks a position-sorted ranking and assigns each entry a display rank.
// Adjacent entries marked tied (via tied_with_song_id pointing at each other)
// share the same display rank — matches Beli's "too tough" semantics.
export type RankedSongWithDisplay = RankedSong & { displayRank: number };

export function withDisplayRanks(items: RankedSong[]): RankedSongWithDisplay[] {
  const out: RankedSongWithDisplay[] = [];
  let prevDisplayRank = 0;
  let prevSongId: number | null = null;
  let prevTied: number | null = null;
  for (let i = 0; i < items.length; i++) {
    const r = items[i];
    const tiedToPrev =
      prevSongId !== null &&
      (r.tiedWithSongId === prevSongId || prevTied === r.song.id);
    const displayRank = tiedToPrev ? prevDisplayRank : i + 1;
    out.push({ ...r, displayRank });
    prevDisplayRank = displayRank;
    prevSongId = r.song.id;
    prevTied = r.tiedWithSongId;
  }
  return out;
}

export async function getSongAtPosition(
  userId: string,
  listKey: ListKey,
  position: number,
) {
  return db
    .select({ song: schema.songs, rankingId: schema.rankings.id })
    .from(schema.rankings)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
    .where(
      and(
        eq(schema.rankings.userId, userId),
        eq(schema.rankings.listKey, listKey),
        eq(schema.rankings.position, position),
      ),
    )
    .get();
}

export async function getSongInRangeExcluding(
  userId: string,
  listKey: ListKey,
  lowInclusive: number,
  highExclusive: number,
  excludeSongIds: number[],
) {
  // Pick the "middle" position first; if that song is excluded, fall back to a
  // different position in the range that's not excluded.
  const mid = Math.floor((lowInclusive + highExclusive) / 2);
  const midRow = await getSongAtPosition(userId, listKey, mid);
  if (midRow && !excludeSongIds.includes(midRow.song.id)) {
    return { ...midRow, position: mid };
  }

  const conditions = [
    eq(schema.rankings.userId, userId),
    eq(schema.rankings.listKey, listKey),
    sql`${schema.rankings.position} >= ${lowInclusive}`,
    sql`${schema.rankings.position} < ${highExclusive}`,
  ];
  if (excludeSongIds.length) {
    conditions.push(notInArray(schema.rankings.songId, excludeSongIds));
  }

  const candidates = await db
    .select({
      song: schema.songs,
      rankingId: schema.rankings.id,
      position: schema.rankings.position,
    })
    .from(schema.rankings)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
    .where(and(...conditions))
    .all();

  if (candidates.length === 0) return null;

  candidates.sort(
    (a, b) => Math.abs(a.position - mid) - Math.abs(b.position - mid),
  );
  return candidates[0];
}

// Normalizes user input to ASCII-safe lowercase: strips curly/straight
// apostrophes + quotes so "don't front" matches "Don't Front" (which is
// stored with a curly U+2019 apostrophe).
function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’‚‛′ʼ`´'"“”„″]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Same normalization expressed in SQL so the column side strips the same
// quote variants before LIKE matches.
function normSqlExpr(
  col: typeof schema.songs.title | typeof schema.songs.primaryArtist | typeof schema.songs.album,
) {
  return sql`replace(replace(replace(replace(replace(replace(lower(${col}), char(39), ''), char(34), ''), char(8216), ''), char(8217), ''), char(8220), ''), char(8221), '')`;
}

export async function searchCatalog(
  query: string,
  catalogArtistId: number,
  limit = 20,
) {
  const normalized = normalizeSearch(query);
  if (!normalized) return [];
  const tokens = normalized.split(" ").filter(Boolean);
  if (tokens.length === 0) return [];

  // For each token, it must appear in title OR artist OR album. AND across
  // tokens — so "lose yourself" matches but "yourself lose" does too, while
  // "lose pizza" returns nothing.
  const titleN = normSqlExpr(schema.songs.title);
  const artistN = normSqlExpr(schema.songs.primaryArtist);
  const albumN = normSqlExpr(schema.songs.album);

  const conditions = tokens.map((t) => {
    const pat = `%${t}%`;
    return sql`(${titleN} LIKE ${pat} OR ${artistN} LIKE ${pat} OR ${albumN} LIKE ${pat})`;
  });

  return db
    .select()
    .from(schema.songs)
    .where(and(eq(schema.songs.catalogArtistId, catalogArtistId), ...conditions))
    .orderBy(
      desc(eq(schema.songs.eminemRole, "primary")),
      asc(schema.songs.title),
    )
    .limit(limit)
    .all();
}

export async function getSongById(id: number) {
  return db.select().from(schema.songs).where(eq(schema.songs.id, id)).get();
}

export async function getRankingForSong(
  userId: string,
  listKey: ListKey,
  songId: number,
) {
  return db
    .select()
    .from(schema.rankings)
    .where(
      and(
        eq(schema.rankings.userId, userId),
        eq(schema.rankings.listKey, listKey),
        eq(schema.rankings.songId, songId),
      ),
    )
    .get();
}

export async function getActiveSession(userId: string, listKey: ListKey) {
  return db
    .select()
    .from(schema.insertionSessions)
    .where(
      and(
        eq(schema.insertionSessions.userId, userId),
        eq(schema.insertionSessions.listKey, listKey),
        eq(schema.insertionSessions.status, "active"),
      ),
    )
    .orderBy(desc(schema.insertionSessions.createdAt))
    .get();
}

export type RankingStats = {
  songsRanked: number;
  albumsCovered: number;
  comparisons: number;
  topScore: number;
};

export async function getStats(
  userId: string,
  listKey: ListKey,
): Promise<RankingStats> {
  const inList = and(
    eq(schema.rankings.userId, userId),
    eq(schema.rankings.listKey, listKey),
  );
  const [songsRankedRow, comparisonsRow, albumsRow] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.rankings)
      .where(inList)
      .get(),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.comparisons)
      .where(
        and(
          eq(schema.comparisons.userId, userId),
          eq(schema.comparisons.listKey, listKey),
        ),
      )
      .get(),
    db
      .select({ n: sql<number>`count(distinct ${schema.songs.album})` })
      .from(schema.rankings)
      .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
      .where(and(inList, sql`${schema.songs.album} is not null`))
      .get(),
  ]);
  const songsRanked = songsRankedRow?.n ?? 0;
  const topScore = songsRanked > 0 ? rankToScore(1, songsRanked) : 0;

  return {
    songsRanked,
    albumsCovered: albumsRow?.n ?? 0,
    comparisons: comparisonsRow?.n ?? 0,
    topScore,
  };
}

export async function getRankingCount(
  userId: string,
  listKey: ListKey,
): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(schema.rankings)
    .where(
      and(
        eq(schema.rankings.userId, userId),
        eq(schema.rankings.listKey, listKey),
      ),
    )
    .get();
  return row?.n ?? 0;
}

export type AlbumRanking = {
  album: string;
  avgScore: number;
  songCount: number;
  topSong: typeof schema.songs.$inferSelect;
  songs: { position: number; song: typeof schema.songs.$inferSelect; score: number }[];
};

export async function getAlbumRankings(
  userId: string,
  listKey: ListKey,
  curated: boolean,
): Promise<AlbumRanking[]> {
  const ranked = await db
    .select({
      position: schema.rankings.position,
      song: schema.songs,
    })
    .from(schema.rankings)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
    .where(
      and(
        eq(schema.rankings.userId, userId),
        eq(schema.rankings.listKey, listKey),
      ),
    )
    .orderBy(asc(schema.rankings.position))
    .all();

  const total = ranked.length;
  if (total === 0) return [];
  if (!curated) return groupBySongAlbum(ranked, total);

  // Look up every album each ranked song appears on (8 Mile + Curtain Call +
  // studio original, etc.). A song's score gets credited to *all* its
  // albums — so an album you've ranked many tracks from gets a higher avg.
  const songIds = ranked
    .filter((r) => r.song.eminemRole === "primary")
    .map((r) => r.song.id);
  if (songIds.length === 0) return [];
  const appearances = await db
    .select()
    .from(schema.songAlbums)
    .where(inArray(schema.songAlbums.songId, songIds))
    .all();

  // Map song_id → its list of (album, art) appearances
  const appearancesBySongId = new Map<number, typeof appearances>();
  for (const a of appearances) {
    const arr = appearancesBySongId.get(a.songId) ?? [];
    arr.push(a);
    appearancesBySongId.set(a.songId, arr);
  }

  // Group rankings by album, attributing each ranked song to every album it
  // ships on. Track the song's primary album cover so the album header can
  // show its canonical art (not e.g. the Curtain Call cover for Lose Yourself).
  type Entry = {
    position: number;
    song: typeof schema.songs.$inferSelect;
    score: number;
  };
  const byAlbum = new Map<
    string,
    { entries: Entry[]; cover: string | null }
  >();
  for (const r of ranked) {
    if (r.song.eminemRole !== "primary") continue;
    const score = rankToScore(r.position, total);
    const apps = appearancesBySongId.get(r.song.id) ?? [];
    if (apps.length === 0) {
      // Fallback: legacy rows where the song has an album field but no
      // song_albums entry — credit just that one album.
      if (!r.song.album) continue;
      const bucket = byAlbum.get(r.song.album) ?? {
        entries: [],
        cover: r.song.artUrl,
      };
      bucket.entries.push({ position: r.position, song: r.song, score });
      byAlbum.set(r.song.album, bucket);
      continue;
    }
    for (const a of apps) {
      const bucket = byAlbum.get(a.albumName) ?? {
        entries: [],
        cover: a.albumArtUrl ?? r.song.artUrl,
      };
      bucket.entries.push({ position: r.position, song: r.song, score });
      // Prefer a cover that matches the album appearance over the song's
      // primary artUrl.
      if (a.albumArtUrl && !bucket.cover) bucket.cover = a.albumArtUrl;
      byAlbum.set(a.albumName, bucket);
    }
  }

  const result: AlbumRanking[] = [];
  for (const [album, bucket] of byAlbum.entries()) {
    const songsList = bucket.entries.sort((a, b) => a.position - b.position);
    const avgScore =
      songsList.reduce((s, x) => s + x.score, 0) / songsList.length;
    // topSong is the highest-ranked song from this album; its art is used as
    // the album header thumbnail (overriding bucket.cover if needed).
    const topSong = songsList[0].song;
    result.push({
      album,
      avgScore,
      songCount: songsList.length,
      topSong: { ...topSong, artUrl: bucket.cover ?? topSong.artUrl },
      songs: songsList,
    });
  }
  result.sort((a, b) => b.avgScore - a.avgScore);
  return result;
}

// Non-curated artists: no song_albums data, so group by each song's own
// album (features without an album of this artist's are skipped).
function groupBySongAlbum(
  ranked: { position: number; song: typeof schema.songs.$inferSelect }[],
  total: number,
): AlbumRanking[] {
  const byAlbum = new Map<
    string,
    { position: number; song: typeof schema.songs.$inferSelect; score: number }[]
  >();
  for (const r of ranked) {
    if (!r.song.album) continue;
    const arr = byAlbum.get(r.song.album) ?? [];
    arr.push({ ...r, score: rankToScore(r.position, total) });
    byAlbum.set(r.song.album, arr);
  }
  return [...byAlbum.entries()]
    .map(([album, songs]) => ({
      album,
      avgScore: songs.reduce((s, x) => s + x.score, 0) / songs.length,
      songCount: songs.length,
      topSong: songs[0].song,
      songs,
    }))
    .sort((a, b) => b.avgScore - a.avgScore);
}

// Title patterns + age filter for tracks not worth ranking. Applied at query
// time (no destructive deletes) — songs already ranked stay in the user's
// list even if they'd now be filtered.
const NOT_A_SONG_PATTERN = sql`(
  ${schema.songs.title} LIKE '%(skit)%'
  OR ${schema.songs.title} LIKE '%[skit]%'
  OR ${schema.songs.title} LIKE '%(intro)%'
  OR ${schema.songs.title} LIKE '%(outro)%'
  OR ${schema.songs.title} LIKE '%(interlude)%'
  OR lower(${schema.songs.title}) LIKE '%- intro%'
  OR lower(${schema.songs.title}) LIKE '%- outro%'
  OR lower(${schema.songs.title}) LIKE '%- skit%'
  OR lower(${schema.songs.title}) = 'intro'
  OR lower(${schema.songs.title}) = 'outro'
  OR lower(${schema.songs.title}) = 'skit'
  OR lower(${schema.songs.title}) = 'interlude'
  OR (${schema.songs.durationMs} IS NOT NULL AND ${schema.songs.durationMs} < 60000)
  -- Pre-98 dropout: skip Slim Shady EP and any feature with a known release
  -- date before 1998. Keep Infinite (1996) per user preference.
  OR ${schema.songs.album} = 'Slim Shady EP'
  OR (
    ${schema.songs.releaseDate} IS NOT NULL
    AND ${schema.songs.releaseDate} < '1998-01-01'
    AND (${schema.songs.album} IS NULL OR ${schema.songs.album} != 'Infinite')
  )
)`;

// ─── Saved songs ───────────────────────────────────────────────────────
export type SavedSongRow = {
  savedId: number;
  song: typeof schema.songs.$inferSelect;
  createdAt: Date;
};

export async function getSavedSongs(userId: string): Promise<SavedSongRow[]> {
  return db
    .select({
      savedId: schema.savedSongs.id,
      song: schema.songs,
      createdAt: schema.savedSongs.createdAt,
    })
    .from(schema.savedSongs)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.savedSongs.songId))
    .where(eq(schema.savedSongs.userId, userId))
    .orderBy(desc(schema.savedSongs.createdAt))
    .all();
}

export async function getSavedSongIds(userId: string): Promise<Set<number>> {
  const rows = await db
    .select({ songId: schema.savedSongs.songId })
    .from(schema.savedSongs)
    .where(eq(schema.savedSongs.userId, userId))
    .all();
  return new Set(rows.map((r) => r.songId));
}

export async function isSongSaved(
  userId: string,
  songId: number,
): Promise<boolean> {
  const row = await db
    .select({ id: schema.savedSongs.id })
    .from(schema.savedSongs)
    .where(
      and(
        eq(schema.savedSongs.userId, userId),
        eq(schema.savedSongs.songId, songId),
      ),
    )
    .get();
  return !!row;
}

/** Random unranked song from a curated catalog (Eminem). */
export async function getCuratedRecommendation(
  userId: string,
  listKey: ListKey,
  catalogArtistId: number,
  excludeSongIds: number[] = [],
) {
  const rankedSubquery = db
    .select({ songId: schema.rankings.songId })
    .from(schema.rankings)
    .where(
      and(
        eq(schema.rankings.userId, userId),
        eq(schema.rankings.listKey, listKey),
      ),
    );

  const baseConditions = [
    eq(schema.songs.catalogArtistId, catalogArtistId),
    notInArray(schema.songs.id, rankedSubquery),
    sql`NOT ${NOT_A_SONG_PATTERN}`,
  ];
  if (excludeSongIds.length) {
    baseConditions.push(notInArray(schema.songs.id, excludeSongIds));
  }

  // Truly random pick — features and deep cuts surface alongside primary tracks.
  return db
    .select()
    .from(schema.songs)
    .where(and(...baseConditions))
    .orderBy(sql`random()`)
    .limit(1)
    .get();
}

/** Deezer ids already ranked in a list (to filter live catalogs). */
export async function getRankedDeezerIds(
  userId: string,
  listKey: ListKey,
): Promise<Set<number>> {
  const rows = await db
    .select({ deezerId: schema.songs.deezerTrackId })
    .from(schema.rankings)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
    .where(
      and(
        eq(schema.rankings.userId, userId),
        eq(schema.rankings.listKey, listKey),
      ),
    )
    .all();
  return new Set(rows.map((r) => r.deezerId).filter((x): x is number => x !== null));
}

/** All list: a song you've ranked in an artist list but not yet in All. */
export async function getAllListRecommendation(
  userId: string,
  excludeSongIds: number[] = [],
) {
  const inAll = db
    .select({ songId: schema.rankings.songId })
    .from(schema.rankings)
    .where(
      and(eq(schema.rankings.userId, userId), eq(schema.rankings.listKey, "all")),
    );
  const conditions = [
    eq(schema.rankings.userId, userId),
    sql`${schema.rankings.listKey} != 'all'`,
    notInArray(schema.rankings.songId, inAll),
  ];
  if (excludeSongIds.length) {
    conditions.push(notInArray(schema.rankings.songId, excludeSongIds));
  }
  // Favor songs near the top of their artist list — the All list is about
  // your favorites across artists.
  const row = await db
    .select({ song: schema.songs })
    .from(schema.rankings)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
    .where(and(...conditions))
    .orderBy(sql`${schema.rankings.position} * (0.5 + random() / 9223372036854775807.0 / 2)`)
    .limit(1)
    .get();
  return row?.song;
}
