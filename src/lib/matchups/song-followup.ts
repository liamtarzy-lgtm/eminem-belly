import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";
import { getSongLink } from "@/lib/ranking/song-link";
import type { MatchupChoice } from "./data";
import type { MatchupItem } from "./types";

export type MatchupArtist = {
  name: string;
  listKey: ListKey | null;
  started: boolean;
  unranked: { songId: number; title: string; primaryArtist: string }[];
};

// Use the responder's actual artist lists. The sender, the active list cookie
// and placements on All Songs tell us nothing about these rankings.
export async function getMatchupArtists(
  accountId: string, items: [MatchupItem, MatchupItem], answer: MatchupChoice,
) {
  const ids = items.map(item => Number(item.id));
  const links = await Promise.all(ids.map(getSongLink));
  const keys = links.flatMap(link => link?.artist ? [link.artist.key] : []);
  const { rankings } = schema;
  const lists = keys.length ? await db.select({
    key: rankings.listKey,
    left: sql<number>`max(${rankings.songId} = ${ids[0]})`,
    right: sql<number>`max(${rankings.songId} = ${ids[1]})`,
  }).from(rankings).where(and(
    eq(rankings.userId, accountId), inArray(rankings.listKey, keys),
  )).groupBy(rankings.listKey) : [];

  // Put the pick first, preserving the original order for a tie. A snapshot
  // can outlive a recording, so only offer songs still in the catalog.
  const artists: MatchupArtist[] = [];
  for (const i of answer === "right" ? [1, 0] : [0, 1]) {
    const link = links[i];
    if (!link) continue;
    const { song, artist } = link;
    const listKey = artist?.key ?? null;
    const list = lists.find(row => row.key === listKey);
    let group = artists.find(row => row.listKey === listKey && row.name === song.primaryArtist);
    if (!group) {
      group = { name: song.primaryArtist, listKey, started: !!list, unranked: [] };
      artists.push(group);
    }
    if (i === 0 ? list?.left : list?.right) continue;
    group.unranked.push({ songId: song.id, title: song.title, primaryArtist: song.primaryArtist });
  }
  return artists;
}
