import "server-only";
import { songKey, type CatalogTrack } from "@/lib/deezer";
import { catalogInsight, type FanCatalog } from "./fan-catalog";
import {
  analyzeSongs, example, patterns, soundInsight,
  type Artist, type Insight, type Pick as SongPick, type Picked,
} from "./fan-taste";

type Track = Pick<CatalogTrack, "deezerId" | "title" | "primaryArtist" | "popularity">;
export type FanType = Insight & {
  assisted?: true;
  popularity?: string;
  note?: { heading: string; text: string };
  // The small label on the sleeve reflects the evidence in this result.
  accent: "coral" | "gold" | "violet" | "blue";
};

export function fanTarget(sampleSize: number) {
  return sampleSize > 0 ? Math.max(2, Math.min(20, sampleSize)) : 20;
}

// Deezer's top tracks are a sample, not stream counts. Keep popularity ties
// and avoid inferring a low rank from an absent track or ambiguous title.
function popularityContext(rows: SongPick[], favorites: SongPick[], sample: Track[]): Insight | null {
  const tracks = sample.filter(s => s.popularity > 0).sort((a, b) => b.popularity - a.popularity);
  if (tracks.length < 10 || tracks[0].popularity === tracks[tracks.length - 1].popularity) return null;
  const byId = new Map<number, number>();
  const byTitle = new Map<string, number | null>();
  const key = (song: { title: string; primaryArtist: string }) =>
    song.primaryArtist.toLowerCase() + "|" + songKey(song.title);
  let rank = 0;
  tracks.forEach((track, index) => {
    if (!index || tracks[index - 1].popularity !== track.popularity) rank = index + 1;
    byId.set(track.deezerId, rank);
    if (songKey(track.title)) byTitle.set(key(track), byTitle.has(key(track)) ? null : rank);
  });
  const matches = rows.flatMap(pick => {
    const source = byId.get(pick.song.deezerTrackId ?? -1) ?? byTitle.get(key(pick.song));
    return source ? [{ pick, source }] : [];
  });
  const top = Math.min(5, Math.ceil(tracks.length / 5));
  const deep = matches.find(({ pick, source }) => pick.displayRank <= 3 && source > tracks.length / 2);
  const hits = matches.filter(m => m.source <= top).sort((a, b) => a.source - b.source);
  const hit = hits.find(m => deep && m.pick.displayRank > deep.pick.displayRank);
  const context = `Deezer’s ${tracks.length}-song sample`;
  if (deep && hit) {
    return {
      lens: "popularity", type: "Deep-cut hunter",
      description: `You ranked “${deep.pick.title}” #${deep.pick.displayRank} and “${hit.pick.title}” #${hit.pick.displayRank}. In ${context}, they’re #${deep.source} and #${hit.source} by popularity.`,
      examples: [example(deep.pick), example(hit.pick)],
    };
  }
  const shared = hits.filter(m => m.pick.displayRank <= favorites.length)
    .sort((a, b) => a.pick.displayRank - b.pick.displayRank);
  if (shared.length >= 3 && shared.length / favorites.length > hits.length / rows.length) {
    return {
      lens: "popularity", type: "Hit seeker",
      description: `${shared.length} of your top ${favorites.length} also make the top ${top} by popularity in ${context}.`,
      examples: shared.slice(0, 3).map(({ pick }) => example(pick)),
    };
  }
  return null;
}

function eraInsight(rows: SongPick[], top: SongPick[]): Insight | null {
  const dated = rows.filter(p => p.year !== null);
  const favorites = top.filter(p => p.year !== null);
  if (dated.length < 8 || favorites.length < Math.max(3, top.length * 0.6)) return null;
  const years = dated.map(p => p.year!).sort((a, b) => a - b);
  if (years[years.length - 1] - years[0] < 6) return null;

  // Compare around the median release year, so a single outlier or a new
  // single doesn't set the boundary for an entire back catalog.
  const middle = years[Math.floor(years.length / 2)];
  for (const early of [false, true]) {
    const inEra = (p: SongPick) => early ? p.year! < middle : p.year! >= middle;
    const picks = favorites.filter(inEra);
    const total = dated.filter(inEra).length;
    if (picks.length <= top.length / 2 || picks.length / favorites.length < total / dated.length + 0.16) continue;
    const period = early ? `before ${middle}` : `from ${middle} onward`;
    const count = favorites.length === top.length ? `your top ${top.length}` : `the ${favorites.length} dated songs in your top ${top.length}`;
    return {
      type: early ? "Old soul" : "New era fan", lens: "era",
      description: `${picks.length} of ${count} came out ${period}. That era accounts for ${Math.round(total / dated.length * 100)}% of the dated songs on your list.`,
      examples: picks.slice(0, 3).map(p => example(p, String(p.year))),
    };
  }
  return null;
}

function recordInsight(rows: SongPick[], top: SongPick[]): Insight | null {
  const [record] = patterns(rows, top, p => p.album ? [p.album] : []);
  if (!record || record.favorites.length < Math.max(2, top.length * 0.3) ||
      record.favorites.length / top.length < record.lowerShare + 0.15) {
    // The wider top third can hide a sweep at the very top. Include the
    // whole tie at third place, and check that there were real alternatives.
    const first = top.filter(p => p.displayRank <= 3);
    const album = first[0]?.album;
    if (!album || first.length < 3 || first.some(p => p.album !== album)) return null;
    const known = rows.filter(p => p.album);
    const fromAlbum = known.filter(p => p.album === album).length;
    if (fromAlbum * 2 > known.length) return null;
    return {
      lens: "album", type: "Album loyalist",
      description: `Your top ${first.length} all come from ${album}. You put every one of them ahead of ${known.length - fromAlbum} songs from other records.`,
      examples: first.slice(0, 3).map(p => example(p)),
    };
  }
  const first = record.favorites[0];
  const year = first.year && record.favorites.every(p => p.year === first.year) ? first.year : null;
  const origin = year ? `${record.label} (${year})` : record.label;
  const consecutive = record.favorites[1].displayRank === 2 && first.displayRank === 1;
  const share = Math.round(record.total * 100 / rows.length);
  const context = record.total === record.favorites.length
    ? "Every song you ranked from that record made the cut."
    : `It makes up just ${Math.max(1, share)}% of your full ranking.`;
  return {
    lens: "album", type: "Album loyalist",
    description: `${record.favorites.length} of your top ${top.length} come from ${origin}${consecutive ? ", including your #1 and #2" : ""}. ${context}`,
    examples: record.favorites.slice(0, 3).map(p => example(p)),
  };
}

function otherInsight(rows: SongPick[], top: SongPick[]): Insight | null {
  const features = top.filter(p => p.feature);
  if (features.length >= 3 && features.length / top.length >= rows.filter(p => p.feature).length / rows.length + 0.15) {
    return {
      lens: "sound", type: "Guest verse hunter",
      description: `You make room for the guest spots. ${features.length} of your top ${top.length} are appearances on another artist’s track, including “${features[0].title}” with ${features[0].song.primaryArtist}.`,
      examples: features.slice(0, 3).map(p => example(p, p.song.primaryArtist)),
    };
  }
  const lengths = (picks: SongPick[]) => picks.map(p => p.song.durationMs ?? 0).filter(n => n > 0).sort((a, b) => a - b);
  const winners = lengths(top);
  const rest = lengths(rows.slice(top.length));
  if (winners.length >= Math.max(4, top.length * 0.7) && rest.length >= 6) {
    const median = (xs: number[]) => Math.round((xs[Math.floor(xs.length / 2)] + xs[Math.floor((xs.length - 1) / 2)]) / 2000);
    const gap = median(winners) - median(rest);
    const long = gap > 0;
    const examples = top.filter(p => p.song.durationMs && (p.song.durationMs / 1000 - median(rest)) * Math.sign(gap) > 0);
    if (Math.abs(gap) >= 40 && examples.length >= 3) {
      return {
        lens: "range", type: long ? "Long-form listener" : "Short and sweet",
        description: `You lean toward ${long ? "songs that take their time" : "songs that get straight to the point"}. The median track in your top ${top.length} runs ${Math.abs(gap)} seconds ${long ? "longer" : "shorter"} than in the rest of your ranking.`,
        examples: examples.slice(0, 3).map(p => example(p)),
      };
    }
  }
  return null;
}

function spread(rows: SongPick[], top: SongPick[]): Insight {
  const albums = new Map<string, SongPick>();
  for (const p of top) if (p.album && !albums.has(p.album)) albums.set(p.album, p);
  const picks = [...albums.values()];
  if (picks.length >= 3 && top.length < rows.length) {
    return {
      type: "Album explorer", lens: "range",
      description: `Your top ${top.length} span ${picks.length} records. “${picks[0].title}” and “${picks[1].title}” are your highest picks from ${picks[0].album} and ${picks[1].album}.`,
      examples: picks.slice(0, 3).map(p => example(p)),
    };
  }
  const first = rows.filter(p => p.displayRank === 1);
  const tied = first.length > 1;
  return {
    type: tied ? "Shared crown" : "Personal curator", lens: "range",
    description: tied
      ? `You gave ${first.length} songs the top spot together. “${first[0].title}” and “${first[1].title}” share #1.`
      : `You chose “${first[0].title}” over ${rows.length - 1} other songs. There’s still too little catalog detail to call a particular sound your favorite.`,
    examples: (tied ? first : top).slice(0, 3).map(p => example(p)),
  };
}

export function fanType(artist: Artist, ranked: Picked[], sample: Track[], catalog?: FanCatalog | null): FanType | null {
  if (ranked.length < fanTarget(sample.length)) return null;
  const rows = analyzeSongs(artist, ranked);
  const cutoff = Math.min(10, Math.max(2, Math.ceil(rows.length / 3)));
  const top = rows.filter(p => p.displayRank <= cutoff);
  const split = top.length < rows.length;
  const learned = split && catalog && catalogInsight(catalog, rows, top);
  const sound = learned && "type" in learned ? learned : split && soundInsight(rows, top);
  const record = split && recordInsight(rows, top);
  const era = split && eraInsight(rows, top);
  const popularity = split ? popularityContext(rows, top, sample) : null;
  const alternative = split && otherInsight(rows, top);
  const deep = popularity?.type === "Deep-cut hunter" && popularity;
  const lead = sound || deep || record || era || alternative || popularity || spread(rows, top);
  const second = [record, deep, era, alternative, popularity].find(
    (item): item is Insight => !!item && item !== lead && item.lens !== lead.lens,
  );
  const heading = { album: "Your standout record", popularity: "Your picks vs. Deezer", era: "Your era", sound: "Guest spots", range: "Song length" };
  return {
    ...lead,
    ...(learned && { assisted: true as const }),
    accent: artist.deezerArtistId === 1 ? "gold" : artist.deezerArtistId === 13864157 ? "violet"
      : ({ sound: "coral", album: "gold", era: "gold", popularity: "violet", range: "blue" } as const)[lead.lens],
    ...(learned && "heading" in learned ? { note: learned } :
      second && { note: { heading: heading[second.lens], text: second.description } }),
    ...(popularity && lead !== popularity && { popularity: popularity.description }),
  };
}
