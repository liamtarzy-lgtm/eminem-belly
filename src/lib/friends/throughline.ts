import type { Kind } from "@/lib/analytics/events";
import { signals, themes, type Signal, type Theme } from "./taste-themes";

export type TastePick = {
  kind: Kind;
  id: string;
  title: string;
  credit: string;
  image: string | null;
  rank: number;
  weight: number;
  genres: string[];
  year: number | null;
  artistId?: number;
  artistImage?: string | null;
  traits?: string[];
  assisted?: boolean;
};

const order: Kind[] = ["songs", "shows", "movies", "books"];
type Match = { pick: TastePick; signal: Signal; score: number };
type Example = Pick<TastePick, "kind" | "title" | "credit" | "image"> & { reason: string };
export type OverallTaste = {
  type: string;
  description: string;
  picks: Example[];
  total: number;
  assisted: boolean;
  matched?: boolean;
};

// Start with a stable order so the example chosen from a tie never changes
// with the storage order. A list's rank is never a rank across categories.
function compare(a: TastePick, b: TastePick) {
  return b.weight - a.weight || a.rank - b.rank || a.id.localeCompare(b.id);
}

function example(pick: TastePick, reason: string, artist = false): Example {
  const { kind, title, credit, image } = pick;
  return artist
    ? { kind, title: credit, credit: title, image: pick.artistImage || image, reason }
    : { kind, title, credit, image, reason };
}

// Each medium can contribute only one example and one bounded score per
// theme, even when someone has dozens of artist lists. Repetition supports
// a link but can't outweigh the best evidence in another medium.
function evidence(groups: TastePick[][]) {
  const candidates = new Map<Theme, Match[]>();
  for (const group of groups) {
    const best = new Map<Theme, Match>();
    const support = new Map<Theme, number>();
    const total = group.reduce((sum, p) => sum + p.weight, 0);
    for (const pick of group) {
      for (const signal of signals(pick)) {
        const { theme, strength } = signal;
        const score = strength * (0.6 * pick.weight / group[0].weight + 0.4 * (6 - pick.rank) / 5);
        if ((best.get(theme)?.score ?? 0) < score) best.set(theme, { pick, signal, score });
        support.set(theme, (support.get(theme) ?? 0) + strength * pick.weight / total);
      }
    }
    for (const [theme, match] of best) {
      if (match.score < 0.25) continue;
      match.score += 0.25 * support.get(theme)!;
      const matches = candidates.get(theme) ?? [];
      matches.push(match);
      candidates.set(theme, matches);
    }
  }
  return candidates;
}

function bestTheme(candidates: Map<Theme, Match[]>) {
  const score = (matches: Match[]) => matches.reduce((sum, match) => sum + match.score, 0);
  const winner = [...candidates].filter(([, matches]) =>
    matches.length >= 2 && matches.some(m => m.pick.rank <= 2) && score(matches) >= 1.1,
  ).sort(([a, x], [b, y]) => score(y) - score(x) || a.localeCompare(b)).at(0);
  if (!winner) return undefined;
  const [theme, matches] = winner;
  const [type, line] = themes[theme];
  const hooks = [...new Set(matches.flatMap(m => m.signal.hook ? [m.signal.hook] : []))];
  const names = new Intl.ListFormat("en").format(hooks);
  let description: string = line;
  if (hooks.length >= 2 && names.length < 76) {
    if (theme === "mask") description = `${names}. What happens when the person you invent starts calling the shots?`;
    if (theme === "layers") description = `${names[0].toUpperCase() + names.slice(1)}. The payoff comes on the second pass, when the clues suddenly seem obvious.`;
  }
  return { type, description, matches };
}

// Different ingredients can make a recognizable pairing. Use only the
// first two places, and never use the same medium for both halves.
const pairings: [Theme, Theme, string, string][] = [
  ["comfort", "escape", "There and Back", "One favorite feels like home. The other opens a door to a world with entirely different rules. There’s room for both on the same shelf."],
  ["wit", "dread", "Nervous Laughter", "A punchline and a jump scare have something in common. Both depend on getting the timing exactly right."],
  ["layers", "craft", "The Fine Print", "A clue in a mystery and a tiny flourish in a performance offer the same reward for paying close attention."],
  ["discovery", "escape", "What If?", "One pick follows the facts as far as they go. The other makes up new rules to see what happens next. Both start with curiosity."],
  ["heart", "wit", "Laugh Through It", "Some favorites put their feelings straight into words. Others save the most uncomfortable moments for a punchline."],
  ["ambition", "underdog", "After the Win", "The comeback is only half the story. These picks also ask what it costs to stay on top."],
  ["love", "suspense", "The Waiting Game", "A confession of love and a close call can both hinge on one perfectly timed pause."],
  ["discovery", "craft", "How It’s Done", "A real life and a polished performance offer two ways into the same question. How did someone learn to do that?"],
];

function pairing(candidates: Map<Theme, Match[]>) {
  return pairings.flatMap(([a, b, type, description]) =>
    (candidates.get(a) ?? []).flatMap(x => (candidates.get(b) ?? []).flatMap(y =>
      x.pick.kind !== y.pick.kind && x.pick.rank <= 2 && y.pick.rank <= 2 && x.score + y.score >= 1.2
        ? [{ type, description, matches: [x, y], score: x.score + y.score }] : [],
    )),
  ).sort((a, b) => b.score - a.score).at(0);
}

// A real overlap in release dates can be more useful than inventing a
// personality for works with sparse metadata. Use leading picks only.
function sameEra(groups: TastePick[][]) {
  const decades = new Map<number, TastePick[]>();
  for (const group of groups) {
    const used = new Set<number>();
    for (const pick of group) {
      if (!pick.year || pick.year < 1800 || pick.year > new Date().getFullYear() || pick.rank > 3) continue;
      const era = Math.floor(pick.year / 10) * 10;
      if (used.has(era)) continue;
      used.add(era);
      const matches = decades.get(era) ?? [];
      matches.push(pick);
      decades.set(era, matches);
    }
  }
  const score = (picks: TastePick[]) => picks.reduce((sum, pick) => sum + 4 - pick.rank, 0);
  return [...decades].filter(([, picks]) => picks.length >= 2 && picks.some(p => p.rank === 1))
    .sort(([a, x], [b, y]) => score(y) - score(x) || a - b).at(0);
}

export function throughline(inputs: TastePick[]): OverallTaste | null {
  const groups = order.map(kind => inputs.filter(p => p.kind === kind && p.weight > 0 && p.rank > 0 && p.rank <= 5)
    .sort(compare)).filter(group => group.length);
  if (groups.length < 2) return null;
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  const candidates = evidence(groups);
  const winner = bestTheme(candidates) ?? pairing(candidates);
  if (winner) {
    const { type, description, matches } = winner;
    return {
      type, description, total,
      assisted: matches.some(m => m.signal.assisted),
      matched: matches.some(m => m.signal.matched),
      picks: matches.map(({ pick, signal }) => example(pick, signal.reason, signal.artist)),
    };
  }
  const era = sameEra(groups);
  if (era) {
    const [decade, picks] = era;
    return {
      type: `The ${decade}s Connection`, total, assisted: false,
      description: `Different kinds of favorites, one decade. These picks from the ${decade}s each made the top three of a list.`,
      picks: picks.map(p => example(p, `From ${p.year}, ranked #${p.rank} on its list.`)),
    };
  }

  // No overlap. Present the distinct high points without fabricating a
  // common thread, or sharing information about lists outside this view.
  const leads = groups.map(group => group[0]);
  return {
    type: "In Good Company", total, assisted: false,
    description: "These favorites lead their own lists. There isn’t a clear theme across them yet.",
    picks: leads.map(p => example(p, `Ranked #${p.rank} on its list.`)),
  };
}
