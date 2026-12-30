import "server-only";
import { songKey } from "@/lib/deezer";
import { isBandCredit } from "@/lib/artist-catalog";
import { fanStyles, fanTraits } from "./fan-styles";
import { displayTitle, recordingInfo } from "./fan-records";

export type Artist = { name: string; deezerArtistId: number };
export type Picked = {
  displayRank: number;
  song: {
    title: string;
    primaryArtist: string;
    deezerTrackId: number | null;
    album: string | null;
    releaseDate: string | null;
    artUrl?: string | null;
    durationMs?: number | null;
    featuredArtists?: string[];
    eminemRole?: "primary" | "feature";
    catalogArtistId?: number | null;
  };
};

export function analyzeSongs(artist: Artist, rows: Picked[]) {
  const id = artist.deezerArtistId;
  const styles = fanStyles(id);
  const traits = fanTraits(id);
  const artistName = artist.name.trim().toLowerCase();
  return rows.map(({ song, displayRank }) => {
    const primary = song.primaryArtist.trim().toLowerCase();
    const group = isBandCredit(id, primary) || (id === 13 && ["bad meets evil", "d12"].includes(primary));
    const feature = !group && primary !== artistName && Boolean(
      song.featuredArtists?.some(name => name.toLowerCase() === artistName) ||
      (id === 13 && song.eminemRole === "feature" && song.catalogArtistId)
    );
    const credited = primary === artistName || group || feature;
    const key = credited ? songKey(song.title) : "";
    const { year, album } = recordingInfo(credited ? id : 0, song);
    return {
      song, displayRank, year, album, feature, title: displayTitle(song.title),
      style: key ? styles.get(key) : undefined, traits: traits.get(key) ?? [],
    };
  });
}
export type Pick = ReturnType<typeof analyzeSongs>[number];

export function example(pick: Pick, label = pick.album) {
  return {
    title: pick.song.title, display: pick.title, rank: pick.displayRank,
    label, art: pick.song.artUrl ?? null,
  };
}

export type Insight = {
  type: string;
  description: string;
  examples: ReturnType<typeof example>[];
  lens: "sound" | "album" | "era" | "popularity" | "range";
};

const traitNames: Record<string, string> = {
  "intricate wordplay": "Wordplay devotee",
  "multisyllabic rhymes": "Rhyme technician",
  "rapid-fire verses": "Speed demon",
  "beat switches": "Beat switch chaser",
  "competitive guest verses": "Guest verse connoisseur",
  "stories with a twist": "Plot twist seeker",
  "dark humor": "Dark comedy fan",
  "confessional writing": "Confidant",
  "comeback anthems": "Comeback kid",
  "dramatic arrangements": "The dramatist",
  "strings and brass": "Orchestral pop fan",
  "story songs": "Story collector",
  "stacked harmonies": "Harmony lover",
  "studio experiments": "Studio adventurer",
  "bluesy guitar riffs": "Blues devotee",
  "intimate ballads": "Ballad romantic",
  "bittersweet melodies": "Bittersweet romantic",
  "guitar-led hooks": "Guitar pop devotee",
  "stripped-back vocals": "Acoustic at heart",
  "songs about complicated relationships": "Hopeless romantic",
  "vocal effects": "Studio experimenter",
  "laid-back grooves": "Easygoing listener",
  "switches between singing and rapping": "Genre hopper",
  "guest appearances": "Collab collector",
};

const traitLines: Record<string, string> = {
  "intricate wordplay": "You like a line that lands twice. The rhyme catches your ear first, then the double meaning clicks on the replay.",
  "multisyllabic rhymes": "You listen for the rhyme inside the line. Your favorites keep several syllables in play across an entire verse.",
  "competitive guest verses": "You like a little competition. Give another rapper the first verse and you’re listening for how Eminem answers.",
  "dramatic arrangements": "You like the Beatles at their most theatrical. A small scene can grow into an orchestra or a guitar part that takes over the whole song.",
  "strings and brass": "Your picks make a case for a bigger band. Listen to how the strings or horns carry the emotion even when the vocal stays quiet.",
  "story songs": "You like a song with a cast of characters. A few details about an ordinary day are enough to pull you into someone else’s life.",
  "bittersweet melodies": "You have an ear for the ache under a bright melody. Those are the hooks that seem to stay with you.",
  "guitar-led hooks": "You like a guitar part you can hum as easily as the chorus. Listen for how often it answers the vocal in your favorites.",
};

// Compare the most highly placed songs with the rest of this listener's
// ranking. Sharing a trait is less revealing when almost every song has it.
export function patterns(rows: Pick[], top: Pick[], labels: (pick: Pick) => string[]) {
  const groups = new Map<string, { label: string; favorites: Pick[]; total: number; points: number }>();
  for (const [i, pick] of rows.entries()) {
    for (const label of labels(pick)) {
      const group = groups.get(label) ?? { label, favorites: [], total: 0, points: 0 };
      group.total++;
      if (i < top.length) {
        group.favorites.push(pick);
        group.points += 1 + (top.length - pick.displayRank) / top.length;
      }
      groups.set(label, group);
    }
  }
  return [...groups.values()].map(group => {
    const lowerShare = (group.total - group.favorites.length) / Math.max(1, rows.length - top.length);
    return { ...group, score: group.points * (1 - lowerShare), lowerShare };
  }).filter(g => g.favorites.length >= 2 && g.favorites.length / top.length > g.lowerShare)
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
}

export function soundInsight(rows: Pick[], top: Pick[]): Insight | null {
  const [style, next] = patterns(rows, top, p => p.style ? [p.style.type] : []);
  const traits = patterns(rows, top, p => p.traits).filter(t =>
    t.favorites[0].displayRank <= 3 && (t.favorites.length >= 3 || t.favorites[1].displayRank <= 2));
  const [trait] = traits;
  const clearStyle = style && style.favorites[0].displayRank <= 3 && (!next || style.score >= 1.3 * next.score);
  const united = clearStyle && style.favorites.length >= 3 && top.filter(p => p.displayRank <= 3)
    .every(p => p.style?.type === style.label);

  // A shared detail can cut across broad styles. When two techniques
  // coincide, name both and show the recordings that actually combine them.
  const wordplay = traits.find(t => t.label === "intricate wordplay");
  const rhymes = wordplay?.favorites.filter(p => p.traits.includes("multisyllabic rhymes"));
  if (rhymes && rhymes.length >= 3 && rhymes[0].displayRank <= 2) {
    return {
      lens: "sound", type: "Rhyme technician",
      description: `You like a line that lands twice. ${rhymes.length} of your top ${top.length} pair intricate wordplay with multisyllabic rhymes. You hear the pattern first and catch the second meaning on the replay.`,
      examples: rhymes.slice(0, 3).map(p => example(p, p.feature ? `Guest verse with ${p.song.primaryArtist}` : p.album)),
    };
  }
  if (trait && (!united || trait.favorites.length > 3) && (!clearStyle || trait.score >= style.score * 0.75)) {
    const [a, b] = trait.favorites;
    const detail = traitLines[trait.label];
    const context = detail
      ? `${trait.favorites.length} of your top ${top.length} feature ${trait.label}. ${detail}`
      : `“${a.title}” and “${b.title}” give you two takes on ${trait.label}. That thread runs through ${trait.favorites.length} of your top ${top.length}.`;
    return {
      lens: "sound", type: traitNames[trait.label] ?? trait.label[0].toUpperCase() + trait.label.slice(1),
      description: context,
      examples: trait.favorites.slice(0, 3).map(p => example(p, p.album ?? p.style?.label)),
    };
  }
  if (clearStyle) {
    const { type, description } = style.favorites[0].style!;
    const [a, b] = style.favorites;
    return {
      lens: "sound", type,
      description: `“${a.title}” and “${b.title}” give you away. ${description}`,
      examples: style.favorites.slice(0, 3).map(p => example(p)),
    };
  }
  if (style && next && style.favorites[0].displayRank <= 3) {
    const [a, b] = [style.favorites[0], next.favorites[0]].sort((a, b) => a.displayRank - b.displayRank);
    const first = a.style!.label;
    const second = b.style!.label;
    return {
      lens: "sound", type: `${first} & ${second.toLowerCase()}`,
      description: `Your picks swing between “${a.title}” and “${b.title}”. Those two sides of the catalog account for ${style.favorites.length + next.favorites.length} of your top ${top.length}.`,
      examples: [a, b].map(p => example(p, p.style!.label)),
    };
  }
  return null;
}
