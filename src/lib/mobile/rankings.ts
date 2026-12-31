import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { getDeezerArtist } from "@/lib/deezer";
import { artistListKey, EMINEM_DEEZER_ID, type ListInfo } from "@/lib/lists";
import {
  answerIn, getOrStartNextStepIn, latestComparisonId, recordUserArtist,
  StaleComparison, undoLastIn, type Song, type Step,
} from "@/lib/ranking/engine";
import { getRanking, getRankingCount, withDisplayRanks } from "@/lib/ranking/queries";

const artistId = z.int().nonnegative();
const id = z.int().positive();
export const mobileMove = z.discriminatedUnion("action", [
  z.strictObject({ artistId, action: z.literal("next") }),
  z.strictObject({ artistId, action: z.literal("undo"), undoId: id }),
  z.strictObject({
    artistId, action: z.enum(["win", "lose", "tie"]), sessionId: id, targetId: id, opponentId: id,
  }),
]);

// External IDs are Deezer IDs throughout the native app. The server's
// internal artist row IDs and the browser's list cookie never cross the API.
async function resolveList(deezerId: number, create = false): Promise<ListInfo | null> {
  if (deezerId === 0) return { key: "all", kind: "all", label: "All songs" };
  const { artists } = schema;
  let artist = await db.select().from(artists).where(eq(artists.deezerArtistId, deezerId)).get();
  if (!artist && create) {
    const hit = await getDeezerArtist(deezerId);
    if (hit?.id !== deezerId || !hit.name?.trim()) return null;
    [artist] = await db.insert(artists).values({
      deezerArtistId: hit.id, name: hit.name, pictureUrl: hit.picture,
    }).onConflictDoUpdate({
      target: artists.deezerArtistId, set: { name: hit.name, pictureUrl: hit.picture },
    }).returning();
  }
  if (!artist) return null;
  return {
    key: artistListKey(artist.id), kind: "artist", artist,
    label: artist.name, curated: deezerId === EMINEM_DEEZER_ID,
  };
}

export async function mobileLists(userId: string) {
  // Include empty artist lists the user has selected and older lists that
  // predate user_artists. One grouped read also covers the All songs list.
  const { artists, userArtists, rankings } = schema;
  return db.all<{ artistId: number; name: string; count: number }>(sql`
    WITH totals AS (
      SELECT list_key, count(*) AS n FROM ${rankings} WHERE user_id = ${userId} GROUP BY list_key
    ), selected AS (
      SELECT artist_id AS id FROM ${userArtists} WHERE user_id = ${userId}
      UNION
      SELECT CAST(substr(list_key, 3) AS INTEGER) FROM totals WHERE list_key LIKE 'a:%'
    )
    SELECT 0 AS artistId, 'All songs' AS name, coalesce((SELECT n FROM totals WHERE list_key = 'all'), 0) AS count
    UNION ALL
    SELECT a.deezer_artist_id, a.name, coalesce(t.n, 0) FROM selected
      JOIN ${artists} AS a ON a.id = selected.id
      LEFT JOIN totals AS t ON t.list_key = 'a:' || selected.id
  `);
}

function songCard({ id, title, album, artUrl }: Song) {
  return { id, title, album, artURL: artUrl?.startsWith("https://") ? artUrl : null };
}

export async function mobileStandings(userId: string, artistId: number) {
  const list = await resolveList(artistId);
  if (!list) return [];
  return withDisplayRanks(await getRanking(userId, list.key))
    .map(({ song, displayRank }) => ({ ...songCard(song), rank: displayRank }));
}

export async function mobilePlay(userId: string, move: z.infer<typeof mobileMove>) {
  const list = await resolveList(move.artistId, move.action === "next");
  if (!list) {
    if (move.action === "next") throw new Error("Artist unavailable");
    throw new StaleComparison();
  }

  let answer: Step | undefined;
  if (move.action === "next") {
    if (list.kind === "artist") await recordUserArtist(userId, list.artist.id);
  } else if (move.action === "undo") {
    const result = await undoLastIn(userId, list.key, undefined, move.undoId);
    if (!result.ok) throw new StaleComparison();
  } else {
    answer = await answerIn(userId, move.sessionId, move.opponentId, move.action, {
      listKey: list.key, targetId: move.targetId,
    });
  }

  const step = answer?.kind === "compare" ? answer : await getOrStartNextStepIn(userId, list);
  const [count, undoId] = await Promise.all([
    getRankingCount(userId, list.key), latestComparisonId(userId, list.key),
  ]);
  return {
    step: step && {
      sessionId: step.sessionId, target: songCard(step.target), opponent: songCard(step.opponent),
    },
    count, canUndo: undoId !== null, undoId,
  };
}
