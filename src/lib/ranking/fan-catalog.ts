import "server-only";
import { z } from "zod";
import { example, type Insight, type Pick as SongPick } from "./fan-taste";

// Version 2 validates groups individually. Previously completed catalogs
// use the same storage format and remain usable without another call.
export const fanCatalogVersion = 2;
export const maxTracks = 100;

// Only a small amount of display copy is model-authored. Stats, actual
// track names, credits, examples and their positions always come from us.
const copy = (max: number) => z.string().trim().min(3).max(max)
  .refine(s => !/[<>{}\[\]#@|\p{Cc}\p{Cf}]/u.test(s) &&
    !/https?:|www\.|\w+\.(com|net|org|io|dev)\b|ignore previous|system prompt|\b(?:top \d+|your ranking|balanced fan)\b/i.test(s));

const group = z.strictObject({
  type: copy(36),
  trait: copy(65),
  detail: copy(230),
  songs: z.array(z.number().int().positive().max(maxTracks)).min(2).max(maxTracks),
});
const recording = z.strictObject({
  id: z.number().int().positive(),
  title: z.string().min(1).max(300),
  credit: z.string().min(1).max(200),
});
const catalog = z.strictObject({
  model: z.string().max(60),
  tracks: z.array(recording).min(4).max(maxTracks),
  groups: z.array(group).max(9),
}).refine(data => {
  if (new Set(data.tracks.map(t => t.id)).size !== data.tracks.length) return false;
  const names = new Set<string>();
  const traits = new Set<string>();
  for (const g of data.groups) {
    const name = g.type.toLowerCase();
    const tag = g.trait.toLowerCase();
    if (names.has(name) || traits.has(tag) || g.songs.some(i => i > data.tracks.length)) return false;
    names.add(name);
    traits.add(tag);
  }
  return true;
});
export type FanCatalog = z.infer<typeof catalog>;

export function parseFanCatalog(input: unknown): FanCatalog | null {
  const parsed = catalog.safeParse(input);
  if (!parsed.success) return null;
  for (const g of parsed.data.groups) {
    g.songs = [...new Set(g.songs)];
    if (g.songs.length < 2) return null;
  }
  return parsed.data;
}

// One malformed or undersized group shouldn't waste the entire request.
// Validate each group against the immutable batch before storing any of it.
export function validateGroups(model: string, tracks: FanCatalog["tracks"], groups: unknown) {
  if (!Array.isArray(groups) || groups.length > 12) return null;
  let result = parseFanCatalog({ model, tracks, groups: [] });
  if (!result) return null;
  for (const candidate of groups) {
    const next: FanCatalog | null = parseFanCatalog({ model, tracks, groups: [...result.groups, candidate] });
    if (next) result = next;
  }
  return !groups.length || result.groups.length ? result : null;
}

// A fresh release can have a different ID. Match only an unambiguous title
// AND primary credit. Keep non-Latin text, subtitles and distinct versions.
function recordingKey(title: string, credit: string) {
  const fold = (s: string) => s.normalize("NFKC").toLowerCase()
    .replace(/[’']/g, "").replace(/\s+/g, " ").trim();
  const name = title.replace(/\s*[([](?:feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]/gi, "")
    .replace(/\s*(?:[-–—]\s*|\(|\[)(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?[)\]]?$/i, "");
  return JSON.stringify([fold(credit), fold(name)]);
}

type Comparison = { heading: string; text: string };
export function catalogInsight(catalog: FanCatalog, rows: SongPick[], top: SongPick[]): Insight | Comparison | null {
  const ids = new Map<number, number>();
  const titles = new Map<string, number | null>();
  catalog.tracks.forEach((t, i) => {
    ids.set(t.id, i + 1);
    const key = recordingKey(t.title, t.credit);
    titles.set(key, titles.has(key) ? null : i + 1);
  });
  const tagged = new Set(catalog.groups.flatMap(g => g.songs));
  const seen = new Set<number>();
  const known = rows.flatMap((pick, index) => {
    const song = pick.song;
    const n = ids.get(song.deezerTrackId ?? -1) ?? titles.get(recordingKey(song.title, song.primaryArtist));
    if (!n || !tagged.has(n) || seen.has(n)) return [];
    seen.add(n);
    return [{ pick, n, high: index < top.length }];
  });
  // Missing tracks are unknown, never evidence against a preference.
  const high = known.filter(x => x.high);
  const low = known.length - high.length;
  if (high.length < Math.max(2, Math.ceil(top.length * 0.5))) return null;
  const enough = low >= Math.min(5, Math.max(2, Math.ceil((rows.length - top.length) / 3)));

  const matches = !enough ? [] : catalog.groups.flatMap(g => {
    const members = new Set(g.songs);
    const hits = high.filter(x => members.has(x.n)).map(x => x.pick);
    if (hits.length < (top.length >= 7 ? 3 : 2) || hits[0].displayRank > 3) return [];
    const baseline = known.filter(x => !x.high && members.has(x.n)).length / low;
    if (hits.length / high.length < baseline + 0.15) return [];
    const points = hits.reduce((sum, x) => sum + 2 - x.displayRank / top.length, 0);
    return [{ g, hits, score: points * (1 - baseline) }];
  }).sort((a, b) => b.score - a.score);
  const first = matches[0];
  if (!first) {
    // With no clear skew, keep the existing type. Use the note to explain
    // two actual picks with different traits instead of claiming a bias.
    const a = high[0];
    for (const b of high.slice(1)) {
      const left = catalog.groups.find(g => g.songs.includes(a.n) && !g.songs.includes(b.n));
      const right = catalog.groups.find(g => g.songs.includes(b.n) && !g.songs.includes(a.n));
      if (left && right) return {
        heading: "Two sides of your top " + top.length,
        text: `“${a.pick.title}” brings ${left.trait}. “${b.pick.title}” leans into ${right.trait}.`,
      };
    }
    return null;
  }
  // Look for a second, distinct preference without double-counting songs.
  const second = matches.slice(1).find(m =>
    m.score >= first.score * 0.8 && m.hits.filter(p => !first.hits.includes(p)).length >= 2);
  const { g, hits } = first;
  if (second) {
    const a = hits[0];
    const b = second.hits.find(p => !hits.includes(p))!;
    return {
      lens: "sound", type: g.type,
      description: `You go for ${g.trait} on “${a.title}” and ${second.g.trait} on “${b.title}”. Together those sounds show up in ${new Set([...hits, ...second.hits]).size} of your top ${top.length}.`,
      examples: [example(a, g.trait), example(b, second.g.trait)].sort((x, y) => x.rank - y.rank),
    };
  }
  return {
    lens: "sound", type: g.type,
    description: `${hits.length} of your top ${top.length} feature ${g.trait}. ${g.detail}`,
    examples: hits.slice(0, 3).map(p => example(p, p.feature ? p.song.primaryArtist : p.album)),
  };
}
