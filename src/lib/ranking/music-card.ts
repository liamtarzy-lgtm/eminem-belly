import { displayTitle, recordingInfo } from "./fan-records";
import type { Artist, Picked } from "./fan-taste";
import type { FanType } from "./fan-type";

export const minimumMusicPicks = 5;

export type MusicCard = {
  type: string;
  description: string;
  assisted: boolean;
  picks: { title: string; credit: string; image: string | null }[];
  total: number;
  label: string;
};

function creditKey(name: string) {
  return name.normalize("NFKC").trim().toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ");
}

// Each artist's highest-ranked song represents them. Keep the order of the
// ranking, preferring an illustrated recording only within the same tie.
function distinctArtists(rows: Picked[]) {
  const picks = new Map<string, Picked>();
  for (const row of rows) {
    const key = creditKey(row.song.primaryArtist);
    if (!key) continue;
    const prior = picks.get(key);
    if (!prior || (row.displayRank === prior.displayRank && !prior.song.artUrl && row.song.artUrl)) {
      picks.set(key, row);
    }
  }
  return [...picks.values()];
}

function mostCommon(labels: string[]) {
  const groups = new Map<string, { name: string; count: number }>();
  for (const name of labels) {
    const key = creditKey(name);
    if (!key) continue;
    const entry = groups.get(key) ?? { name, count: 0 };
    entry.count++;
    groups.set(key, entry);
  }
  const [leader] = [...groups.values()].sort((a, b) => b.count - a.count);
  return { leader, size: groups.size };
}

function fallback(top: Picked[], artist?: Artist) {
  const n = top.length;
  const first = top.filter(row => row.displayRank === 1);
  if (first.length > 1) {
    const credits = distinctArtists(first);
    if (!artist && credits.length === 2) {
      const [a, b] = credits.map(row => row.song.primaryArtist.trim());
      return { type: "Joint headliners", description: `You gave ${a} and ${b} equal billing at #1.` };
    }
    return { type: "Shared crown", description: `You gave ${first.length} songs the top spot on your list.` };
  }
  if (!artist) {
    const { leader, size } = mostCommon(top.map(row => row.song.primaryArtist.trim()));
    if (leader && leader.count > n / 2) {
      return { type: "Artist loyalist", description: `${leader.count} of your top ${n} songs are by ${leader.name}.` };
    }
    if (size === n) {
      return { type: "Mixtape maker", description: `A different artist takes each of your top ${n} spots. ${top[0].song.primaryArtist.trim()} opens the set.` };
    }
    if (size > 1 && top.every(row => row.song.primaryArtist.trim())) {
      return { type: "Playlist curator", description: `You split your top ${n} between ${size} artists, with ${top[0].song.primaryArtist.trim()} at #1.` };
    }
  } else {
    const records = top.map(row => recordingInfo(artist.deezerArtistId, row.song));
    const { leader, size } = mostCommon(records.map(row => row.album ?? ""));
    if (leader && leader.count > n / 2) {
      return { type: "Album loyalist", description: `You picked ${leader.count} songs from “${leader.name}” for your top ${n}.` };
    }
    const decades = new Set(records.flatMap(record => record.year ? [Math.floor(record.year / 10)] : []));
    if (decades.size >= 3 && records.every(record => record.year)) {
      return { type: "Era explorer", description: `Your top ${n} bring together recordings from ${decades.size} different decades.` };
    }
    if (size >= 3 && records.every(record => record.album)) {
      return { type: "Album explorer", description: `You pulled your top ${n} songs from ${size} different records.` };
    }
  }
  return { type: "Personal curator", description: `You put “${displayTitle(top[0].song.title)}” ahead of every other song on your list.` };
}

// Keep whole sentences from a longer fan result. Very long credits should
// never leave an unfinished name or quotation on the card.
function caption(text: string, top: Picked[]) {
  if (text.length <= 120) return text;
  const sentence = text.match(/^.{1,119}[.!?](?=\s|$)/u)?.[0];
  if (sentence && sentence.length <= 120 && !/[“][^”]*$/u.test(sentence)) return sentence;
  const shared = top.filter(row => row.displayRank === 1).length;
  return shared > 1
    ? `You gave ${shared} songs the top spot on your list.`
    : `Your highest-ranked song came out ahead of ${top.length - 1} other favorites in your top ${top.length}.`;
}

// Input is position-sorted with ties already resolved by withDisplayRanks.
// The artwork strip has five slots. Counts include the entire tie at fifth.
export function musicCard(
  rows: Picked[], artist?: Artist, fan?: Pick<FanType, "type" | "description" | "assisted"> | null,
): MusicCard | null {
  if (rows.length < minimumMusicPicks) return null;
  const top = rows.filter(row => row.displayRank <= 5);
  const selected = (artist ? rows : distinctArtists(rows)).slice(0, 5);
  if (!selected.length) return null;
  const result = artist && fan ? fan : fallback(top, artist);
  return {
    type: result.type,
    description: caption(result.description, top),
    assisted: Boolean(artist && fan?.assisted),
    total: rows.length,
    label: artist?.name ?? "Music",
    picks: selected.map(({ song }) => ({
      title: artist ? displayTitle(song.title) : song.primaryArtist.trim(),
      credit: artist ? song.primaryArtist.trim() : displayTitle(song.title),
      image: song.artUrl || null,
    })),
  };
}

export type ArtistPresentation = { result: Omit<FanType, "lens">; card: MusicCard | null };

// The list, detail view and exported image are one snapshot. A later
// catalog result replaces both the explanation and the card together.
export function artistPresentation(rows: Picked[], artist: Artist, fan: FanType | null): ArtistPresentation | null {
  const card = musicCard(rows, artist, fan);
  if (fan) return { result: fan, card };
  if (!card) return null;
  // Keep the five-pick preview available before the full analysis unlocks.
  const result: ArtistPresentation["result"] = {
    type: card.type, description: card.description, accent: "blue",
    examples: card.picks.slice(0, 3).map((pick, i) => ({
      title: rows[i].song.title, display: pick.title, label: rows[i].song.album,
      rank: rows[i].displayRank, art: pick.image,
    })),
  };
  return { result, card };
}
