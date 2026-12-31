import "server-only";
import { cache } from "react";
import { and, asc, count, countDistinct, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseListKey, type ListKey } from "@/lib/lists";
import type { ScreenKind } from "@/lib/screen/types";
import { areFriends, getFriends } from "./data";
import { getProfileMatches } from "./profile-matches";
import { profilePhotos, readProfileSettings, sharedProfileOwner } from "./profile-settings";
import { profileIdentity } from "./requests";
import { overallUnlock } from "./overall-unlock";
import { getVisibility, visibleList, visibleToFriends, type Audience } from "./visibility";

const { users, artists, rankings, songs, screenTitles, screenRankings } = schema;

export type ProfileList = {
  key: ListKey | ScreenKind;
  label: string;
  count: number;
  pictureUrl: string | null;
  first: string;
};

// Both the Friends comparison and the owner's card teaser use these totals
// within one request. Keep the ordering used by comparisons unchanged.
const artistTotals = cache(async (userId: string) =>
  db.select({ key: rankings.listKey, label: artists.name, count: count() })
    .from(rankings)
    .innerJoin(artists, eq(artists.id, sql`substr(${rankings.listKey}, 3)`))
    .where(eq(rankings.userId, userId))
    .groupBy(rankings.listKey)
    .orderBy(desc(count()), rankings.listKey)
    .all(),
);

async function artistCounts(userId: string) {
  const rows = await artistTotals(userId);
  return new Map(rows.map((row) => [row.key, row.count]));
}

// Only called with the session's own ID. No profile, favorites, or card
// analysis is needed to show progress on the Friends page.
export async function getOwnerTasteProgress(viewerId: string) {
  if (!viewerId || viewerId.startsWith("guest_")) return null;
  const [music, screen] = await Promise.all([
    artistTotals(viewerId),
    db.select({ kind: screenRankings.kind, count: count() }).from(screenRankings)
      .where(and(eq(screenRankings.userId, viewerId), inArray(screenRankings.kind, ["movies", "shows"])))
      .groupBy(screenRankings.kind),
  ]);
  const lists = music.flatMap(row => {
    const key = parseListKey(row.key);
    return key && key !== "all" && row.label ? [{ ...row, key }] : [];
  });
  return overallUnlock({
    artists: lists.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "en", { sensitivity: "base" })),
    counts: {
      movies: screen.find(row => row.kind === "movies")?.count ?? 0,
      shows: screen.find(row => row.kind === "shows")?.count ?? 0,
    },
  });
}

export async function getFriendSummaries(viewerId: string) {
  if (!viewerId || viewerId.startsWith("guest_")) return [];
  const friends = (await getFriends(viewerId)).filter(({ id }) => !id.startsWith("guest_"));
  if (!friends.length) return [];
  const ids = friends.filter((friend) => !friend.private).map((friend) => friend.id);
  const [mine, photos, screenCounts] = await Promise.all([
    artistCounts(viewerId),
    profilePhotos(ids),
    db.select({ id: screenRankings.userId, count: countDistinct(screenRankings.kind) })
      .from(screenRankings)
      .where(and(inArray(screenRankings.userId, ids), visibleToFriends(screenRankings.userId, screenRankings.kind)))
      .groupBy(screenRankings.userId),
  ]);
  const screens = new Map(screenCounts.map(({ id, count }) => [id, count]));
  return friends.map(({ id, name, image, lists, private: hidden }) => ({
    id,
    ...(hidden && { private: true as const }),
    ...profileIdentity(name, image),
    ...(photos.has(id) && { image: photos.get(id)! }),
    listCount: lists.length + (screens.get(id) ?? 0),
    commonArtists: lists.filter((list) => mine.has(list.key)).length,
  }));
}

// Read one cover and first pick per list, even for very large catalogs.
async function musicLists(ownerId: string, own: boolean, publicOnly: boolean) {
  const lists = db.select({
    key: rankings.listKey,
    total: count().as("total"),
    first: sql<number>`min(${rankings.position})`.as("first_position"),
  }).from(rankings).where(and(eq(rankings.userId, ownerId),
    own ? undefined : visibleList(ownerId, rankings.listKey, publicOnly),
  )).groupBy(rankings.listKey).as("lists");
  const rows = await db.select({
    key: lists.key, count: lists.total, label: artists.name, pictureUrl: artists.pictureUrl,
    title: songs.title, primaryArtist: songs.primaryArtist, art: songs.artUrl,
  })
    .from(lists)
    .innerJoin(rankings, and(
      eq(rankings.userId, ownerId), eq(rankings.listKey, lists.key), eq(rankings.position, lists.first),
    ))
    .innerJoin(songs, eq(songs.id, rankings.songId))
    .leftJoin(artists, eq(artists.id, sql`substr(${lists.key}, 3)`))
    .orderBy(desc(lists.total), asc(sql`${artists.name} collate nocase`), lists.key);

  const music: ProfileList[] = [];
  for (const row of rows) {
    const key = parseListKey(row.key);
    if (key === "all") {
      music.push({ key, label: "All songs", count: row.count, pictureUrl: row.art,
        first: `${row.title} · ${row.primaryArtist}` });
    } else if (key && row.label) {
      music.push({ key, label: row.label, count: row.count, pictureUrl: row.pictureUrl, first: row.title });
    }
  }
  return music;
}

async function screenLists(ownerId: string, own: boolean, publicOnly: boolean): Promise<ProfileList[]> {
  const rows = await db.select({
    key: screenRankings.kind,
    count: count(),
    first: sql<string>`max(${screenTitles.title} || coalesce(' · ' || ${screenTitles.author}, ''))`,
    pictureUrl: sql<string | null>`max(${screenTitles.poster})`,
  })
    .from(screenRankings)
    .leftJoin(screenTitles, and(
      eq(screenTitles.kind, screenRankings.kind), eq(screenTitles.id, screenRankings.titleId),
      eq(screenRankings.position, 1),
    ))
    .where(and(eq(screenRankings.userId, ownerId),
      own ? undefined : visibleList(ownerId, screenRankings.kind, publicOnly),
    ))
    .groupBy(screenRankings.kind)
    .orderBy(screenRankings.kind);
  const labels = { movies: "Movies", shows: "TV shows", books: "Books" };
  return rows.map((row) => ({ ...row, label: labels[row.key] }));
}

// Only the server session supplies viewerId. A public ranking URL or a pending
// invitation grants no access to the rest of the person's rankings.
export async function getRankingProfile(viewerId: string, ownerId: string) {
  if ([viewerId, ownerId].some((id) => !id || id.startsWith("guest_"))) return null;
  const own = viewerId === ownerId;
  if (!own && (!(await areFriends(viewerId, ownerId)) ||
    (await getVisibility(ownerId, "profile")).profile === "private")) return null;
  return loadProfile(viewerId, ownerId);
}

export async function getPublicProfile(ownerId: string, viewerId: string | null) {
  if ((await getVisibility(ownerId, "profile")).profile !== "public") return null;
  // Even owners preview the exact selection a visitor can see.
  const compare = viewerId === ownerId || viewerId?.startsWith("guest_") ? null : viewerId;
  return loadProfile(compare, ownerId, true);
}

export async function getSharedProfile(token: string, viewerId: string | null) {
  const ownerId = await sharedProfileOwner(token);
  if (!ownerId) return null;
  return loadProfile(viewerId?.startsWith("guest_") ? null : viewerId, ownerId);
}

async function loadProfile(viewerId: string | null, ownerId: string, publicOnly = false) {
  const own = viewerId === ownerId;
  const compare = viewerId && !own ? viewerId : null;

  const [person, settings, music, screens, totals, mine, matches, visibility] = await Promise.all([
    db.select({ name: users.name, image: users.image }).from(users).where(eq(users.id, ownerId)).get(),
    readProfileSettings(ownerId, own),
    musicLists(ownerId, own, publicOnly),
    screenLists(ownerId, own, publicOnly),
    db.select({ songs: countDistinct(rankings.songId) }).from(rankings)
      .where(and(eq(rankings.userId, ownerId), own ? undefined : visibleList(ownerId, rankings.listKey, publicOnly))).get(),
    compare ? artistCounts(compare) : null,
    compare ? getProfileMatches(compare, ownerId, publicOnly) : null,
    own ? db.select({ scope: schema.rankingVisibility.scope, audience: schema.rankingVisibility.audience })
      .from(schema.rankingVisibility).where(eq(schema.rankingVisibility.userId, ownerId)) : [],
  ]);
  if (!person) return null;

  const artists = music.filter((list) => list.key !== "all");
  const general = [...music.filter((list) => list.key === "all"), ...screens];
  const common = artists.filter((list) => mine?.has(list.key));
  const [top, second] = artists;
  const [myTop, mySecond] = mine?.entries() ?? [];
  // Equal counts don't establish a single most-ranked artist.
  const sameTop = top && myTop && top.key === myTop[0] && top.count !== second?.count
    && myTop[1] !== mySecond?.[1] ? top : null;
  const { name, image: googleImage } = profileIdentity(person.name, person.image);
  const avatar = settings?.avatar ?? (googleImage ? "google" : "initials");
  const audiences = new Map<string, Audience>(visibility.map(({ scope, audience }) => [scope, audience]));
  return {
    id: ownerId,
    name,
    image: avatar === "google" ? googleImage : settings?.photo ?? null,
    bio: settings?.bio ?? "",
    editor: own ? { googleImage, avatar, shareToken: settings?.shareToken ?? null,
      audience: audiences.get("profile") ?? "public", audiences } : null,
    own,
    counts: {
      songs: totals?.songs ?? 0,
      movies: screens.find((list) => list.key === "movies")?.count ?? 0,
      shows: screens.find((list) => list.key === "shows")?.count ?? 0,
      books: screens.find((list) => list.key === "books")?.count ?? 0,
    },
    artists,
    general,
    overlap: matches && { ...matches, common, sameTop },
  };
}

export type RankingProfile = NonNullable<Awaited<ReturnType<typeof getRankingProfile>>>;
