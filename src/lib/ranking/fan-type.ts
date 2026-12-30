import "server-only";
import { songKey, type CatalogTrack } from "@/lib/deezer";
import { fanStyles } from "./fan-styles";

type Artist = { name: string; deezerArtistId: number };
type Track = Pick<CatalogTrack, "deezerId" | "title" | "primaryArtist" | "popularity">;
type Picked = {
  displayRank: number;
  song: {
    title: string;
    primaryArtist: string;
    deezerTrackId: number | null;
    album: string | null;
    releaseDate: string | null;
  };
};
type Example = { title: string; rank: number; label: string | null };
export type FanType = {
  type: string;
  description: string;
  examples: Example[];
  popularity?: string;
};

// Keep small catalogs attainable. Empty samples can mean an outage.
export function fanTarget(sampleSize: number) {
  return sampleSize > 0 ? Math.max(2, Math.min(20, sampleSize)) : 20;
}

function example(pick: Picked, label = pick.song.album): Example {
  return { title: pick.song.title, rank: pick.displayRank, label };
}

function styleType(artist: Artist, favorites: Picked[], cutoff: number): FanType | null {
  const styles = fanStyles(artist.deezerArtistId);
  if (!styles.size) return null;
  const groups = new Map<string, FanType & { weight: number }>();
  for (const pick of favorites) {
    if (pick.song.primaryArtist.toLowerCase() !== artist.name.toLowerCase()) continue;
    const style = styles.get(songKey(pick.song.title));
    if (!style) continue;
    const { type, description, label } = style;
    const group = groups.get(type) ?? { type, description, weight: 0, examples: [] as Example[] };
    group.weight += cutoff + 1 - pick.displayRank;
    group.examples.push(example(pick, label));
    groups.set(type, group);
  }
  const ranked = [...groups.values()].sort((a, b) => b.weight - a.weight);
  const [first, second] = ranked;
  if (!first) return null;

  // Don't assign a sound from a single song. Close scores across multiple
  // styles are meaningful too, even when the top two songs are tied.
  const distinctLead = !second || first.weight >= 1.4 * second.weight;
  if (distinctLead && first.examples.length >= 2 && first.examples[0].rank <= 3) {
    return {
      type: first.type,
      description: first.description,
      examples: first.examples.slice(0, 3).map((e) => ({ ...e, label: null })),
    };
  }
  if (!distinctLead && first.examples[0].rank <= 3 && ranked.reduce((n, g) => n + g.examples.length, 0) >= 3) {
    return {
      type: "Balanced fan",
      description: "Your favorites span different sides of " + artist.name + ". These sounds finished neck and neck.",
      examples: ranked.slice(0, 3).map((g) => g.examples[0]).sort((a, b) => a.rank - b.rank),
    };
  }
  return null;
}

// Deezer rank is a relative popularity signal. Only compare songs we can
// identify in the same artist sample. A missing ID tells us nothing.
function popularityContext(rows: Picked[], sample: Track[], cutoff: number) {
  const tracks = sample.filter((s) => s.popularity > 0).sort((a, b) => b.popularity - a.popularity);
  if (tracks.length < 10 || tracks[0].popularity === tracks[tracks.length - 1].popularity) return null;
  const byId = new Map<number, number>();
  const byTitle = new Map<string, number>();
  const key = (song: { title: string; primaryArtist: string }) =>
    song.primaryArtist.toLowerCase() + "|" + songKey(song.title);
  let rank = 0;
  tracks.forEach((track, index) => {
    if (index === 0 || tracks[index - 1].popularity !== track.popularity) rank = index + 1;
    byId.set(track.deezerId, rank);
    if (songKey(track.title)) byTitle.set(key(track), rank);
  });
  const matches = rows.flatMap((pick) => {
    const source = byId.get(pick.song.deezerTrackId ?? -1) ?? byTitle.get(key(pick.song));
    return source ? [{ pick, source }] : [];
  });
  const top = Math.min(5, Math.ceil(tracks.length / 5));
  const deep = matches.find(({ pick, source }) => pick.displayRank <= 3 && source > tracks.length / 2);
  const hits = matches.filter((m) => m.source <= top).sort((a, b) => a.source - b.source);
  const hit = hits.find((m) => deep && m.pick.displayRank > deep.pick.displayRank);
  const context = "Deezer’s " + tracks.length + "-song sample";
  if (deep && hit) {
    return {
      type: "Deep-cut hunter",
      detail: `You put “${deep.pick.song.title}” (#${deep.pick.displayRank}) ahead of “${hit.pick.song.title}” (#${hit.pick.displayRank}). In ${context}, they rank #${deep.source} and #${hit.source} by popularity.`,
      examples: [example(deep.pick), example(hit.pick)],
    };
  }
  const shared = hits.filter((m) => m.pick.displayRank <= cutoff)
    .sort((a, b) => a.pick.displayRank - b.pick.displayRank);
  const favorites = rows.filter((p) => p.displayRank <= cutoff).length;
  if (shared.length >= 2 && favorites < rows.length) {
    return {
      type: "Hit seeker",
      detail: `${shared.length} of your ${favorites} highest picks also rank in the top ${top} by popularity in ${context}.`,
      examples: shared.slice(0, 3).map(({ pick }) => example(pick)),
    };
  }
  return null;
}

function listType(rows: Picked[], favorites: Picked[]): FanType {
  const albums = new Map<string, Picked[]>();
  for (const pick of favorites) {
    const title = pick.song.album;
    if (title) albums.set(title, [...(albums.get(title) ?? []), pick]);
  }
  const dominant = [...albums.values()].find((picks) => picks.length > favorites.length / 2);
  if (dominant) {
    return {
      type: "Album loyalist",
      description: `${dominant.length} of your ${favorites.length} highest picks come from ${dominant[0].song.album}. That record has your heart.`,
      examples: dominant.slice(0, 3).map((p) => example(p)),
    };
  }

  const years = rows.flatMap((p) => {
    const year = Number(p.song.releaseDate?.slice(0, 4));
    return year >= 1900 ? [year] : [];
  });
  if (years.length >= 6 && Math.max(...years) - Math.min(...years) >= 6) {
    const middle = (Math.max(...years) + Math.min(...years)) / 2;
    for (const early of [true, false]) {
      const inEra = (year: number) => early ? year <= middle : year > middle;
      const picks = favorites.filter((p) => {
        const year = Number(p.song.releaseDate?.slice(0, 4));
        return year >= 1900 && inEra(year);
      });
      // If the whole ranking is from one era, that era has no special pull.
      if (picks.length <= favorites.length / 2 ||
        picks.length / favorites.length < years.filter(inEra).length / years.length + 0.2) continue;
      return {
        type: early ? "Old soul" : "New era fan",
        description: `Your top picks lean toward the ${early ? "earlier" : "later"} releases on your list, which spans ${Math.min(...years)} to ${Math.max(...years)}.`,
        examples: picks.slice(0, 3).map((p) => example(p, p.song.releaseDate?.slice(0, 4))),
      };
    }
  }
  if (albums.size >= 3) {
    return {
      type: "Album explorer",
      description: `Your ${favorites.length} highest picks span ${albums.size} albums. You like to jump between records.`,
      examples: [...albums.values()].slice(0, 3).map((picks) => example(picks[0])),
    };
  }
  return {
    type: "Personal curator",
    description: "These are your standouts so far. Rank more songs to see if a favorite sound or era emerges.",
    examples: favorites.slice(0, 3).map((p) => example(p)),
  };
}

// Input is the owner's ordered list with ties resolved by withDisplayRanks.
// Tie groups at a cutoff are included in full and get the same weight.
export function fanType(artist: Artist, rows: Picked[], sample: Track[]): FanType | null {
  if (rows.length < fanTarget(sample.length)) return null;
  const cutoff = Math.min(10, Math.max(2, Math.ceil(rows.length / 3)));
  const favorites = rows.filter((pick) => pick.displayRank <= cutoff);
  const style = styleType(artist, favorites, cutoff);
  const popularity = popularityContext(rows, sample, cutoff);
  if (style) return { ...style, popularity: popularity?.detail };
  if (popularity && (popularity.type === "Deep-cut hunter" || popularity.examples.length >= 3)) {
    return { type: popularity.type, description: popularity.detail, examples: popularity.examples };
  }
  return { ...listType(rows, favorites), popularity: popularity?.detail };
}
