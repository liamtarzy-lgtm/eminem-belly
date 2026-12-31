import { bookKey, bookWords } from "@/lib/books/identity";
import { localTasteTags } from "./taste-local";
import { seasonOptions } from "./seasons";
import type { ScreenKind, ScreenTitle } from "./types";

export const tones = [
  "puzzle", "wonder", "adventure", "dread", "romance", "wit", "discovery", "drama", "comfort", "suspense",
] as const;
export type Tone = typeof tones[number];
export type TasteTags = Map<string, Tone[]>;

// Only these editorial lines can reach the card. A model can tag a work,
// but can't write copy, diagnose someone, or make claims about their life.
const cards: Record<Tone, [string, string]> = {
  puzzle: ["The Clue Collector", "You love a throwaway detail that turns out to be the key to the whole mystery."],
  wonder: ["World Hopper", "You want a map of the place, a guide to its strange rules and a whole afternoon to get lost in it."],
  adventure: ["The Stunt Coordinator", "You like a plan with an impossible deadline and an escape route nobody has tried before."],
  dread: ["Midnight Regular", "You like the stretch of silence right before someone opens the one door they were told to leave alone."],
  romance: ["Slow Burn Romantic", "You’ll wait through a dozen near misses for one glance that finally gives the whole game away."],
  wit: ["The Punchline Scout", "You love a perfectly timed comeback, especially when it makes an awkward moment even worse."],
  discovery: ["The Rabbit Hole", "You start with one true story and finish with six new things you want to look up."],
  drama: ["Character Witness", "You want a front row seat when a character has to choose between two people they love."],
  comfort: ["The Familiar Face", "You come back for the inside jokes and the feeling that someone saved you a seat at the table."],
  suspense: ["Cliffhanger Chaser", "You love watching a carefully laid plan unravel just as the clock starts running out."],
};

const mixed: Partial<Record<string, [string, string]>> = {
  "suspense+wit": ["Deadpan Daredevil", "You like the kind of tension where one terrible decision can make you laugh and gasp in the same breath."],
  "puzzle+wit": ["Comedy Sleuth", "You keep track of the clues, even when the best witness is busy delivering a punchline."],
  "drama+wit": ["Bittersweet Regular", "You like a sharp joke that catches you off guard, then breaks your heart on the way out."],
  "dread+wit": ["Gallows Humor", "You like a laugh at the worst possible moment, preferably just before the lights go out."],
  "puzzle+wonder": ["Cosmic Detective", "You love a good mystery even more when the laws of physics are among the suspects."],
  "romance+wit": ["The Banter Fan", "You’re rooting for the two people who can’t stop arguing long enough to admit they’re in love."],
  "drama+suspense": ["Pressure Cooker", "You like a secret so big that even a quiet family dinner starts to feel like a thriller."],
  "adventure+wonder": ["Portal Seeker", "You want a door to another world and a hero reckless enough to step straight through it."],
  "comfort+wit": ["The Extra Roommate", "You’d happily move in with the characters for the running jokes alone."],
};

const genres = new Map<string, Tone>([
  ["action", "adventure"], ["adventure", "adventure"], ["fantasy", "wonder"], ["sci fi", "wonder"],
  ["horror", "dread"], ["mystery", "puzzle"], ["crime", "puzzle"], ["thriller", "suspense"],
  ["comedy", "wit"], ["romance", "romance"], ["documentary", "discovery"], ["biography", "discovery"],
  ["family", "comfort"], ["animation", "comfort"], ["drama", "drama"],
]);

// The starter books and many imported titles have no catalog genres.
const clues: [Tone, RegExp][] = [
  ["puzzle", /\b(mystery|detective|sherlock|murder|gone girl|silent patient|da vinci code|agatha christie)\b/],
  ["wonder", /\b(fantasy|dragon|wizard|dune|hobbit|martian|fourth wing|harry potter|lord of the rings|project hail mary|narnia|tolkien|asimov|court of thorns)\b/],
  ["romance", /\b(romance|love|pride and prejudice|jane austen|emily henry|red white and royal blue)\b/],
  ["adventure", /\b(adventure|hunger games|quest|pirates?|treasure|expedition)\b/],
  ["dread", /\b(horror|haunted|dracula|frankenstein|stephen king|ghosts?)\b/],
  ["discovery", /\b(memoir|biography|history|true story|science|atomic habits|educated|just mercy|becoming|body keeps the score)\b/],
  ["wit", /\b(comedy|humor|funny|satire|terry pratchett|david sedaris)\b/],
  ["drama", /\b(beloved|great gatsby|mockingbird|catcher in the rye|everything i never told you|little women)\b/],
  ["suspense", /\b(thriller|1984|spy|ticking|stranger things)\b/],
];

export function localTags(item: ScreenTitle): Tone[] {
  const tags = new Set<Tone>();
  for (const genre of item.genres) {
    const tag = genres.get(bookWords(genre));
    if (tag) tags.add(tag);
  }
  if (!tags.size) {
    const words = bookWords(item.title + " " + (item.author ?? ""));
    for (const [tag, pattern] of clues) if (pattern.test(words)) tags.add(tag);
  }
  return [...tags];
}

// Divide the available top-five points evenly across each tie, including
// every peer in a tie that straddles fifth place.
export function favorites(ranking: ScreenTitle[]) {
  const result: { item: ScreenTitle; weight: number }[] = [];
  for (let i = 0; i < Math.min(5, ranking.length);) {
    const tie = ranking[i].tieGroup;
    let end = i + 1;
    while (tie && ranking[end]?.tieGroup === tie) end++;
    let points = 0;
    for (let j = i; j < Math.min(5, end); j++) points += 5 - j;
    const weight = points / (end - i);
    for (const item of ranking.slice(i, end)) result.push({ item, weight });
    i = end;
  }
  return result;
}

function fallback(kind: ScreenKind, items: ScreenTitle[]) {
  const authors = items.map(i => bookWords(i.author ?? "")).filter(Boolean);
  if (kind === "books" && new Set(authors).size < authors.length) {
    return ["Author Loyalist", "You find a voice you love and go straight back for another book with the same name on the spine."];
  }
  if (items.filter(item => item.year && item.year < 1980).length >= 3) {
    return ["The Time Traveler", "You keep a place at the top for stories that have already won over generations of fans."];
  }
  if (kind === "books") {
    const years = items.flatMap(item => item.year ? [item.year] : []);
    if (years.length >= 3 && Math.max(...years) - Math.min(...years) >= 40) {
      return ["Literary Time Traveler", "You can jump decades between chapters of your reading life and still find a new favorite."];
    }
    if (authors.length >= 5) {
      return ["The Book Club Host", "You’ve got five different writers at the table. Imagine the conversation over dessert."];
    }
    return ["The Wandering Reader", "You walk into a bookstore for one title and leave with a stack from three different shelves."];
  }
  if (kind === "shows") return ["The Channel Surfer", "You keep a spare slot in the watch queue for a pilot that’s nothing like your last favorite."];
  return ["Double Feature Curator", "You’d pair two wildly different films and stay for the debate after the credits."];
}

export function tasteCard(kind: ScreenKind, ranking: ScreenTitle[], tags: TasteTags) {
  if (ranking.length < 5) return null;
  const top = favorites(ranking);
  const scores = new Map<Tone, { points: number; books: Set<string>; assisted: boolean; matched: boolean }>();
  for (const { item, weight } of top) {
    const known = tags.get(item.id);
    const predicted = known?.length ? known : localTasteTags(item);
    const labels = predicted.length ? predicted : localTags(item);
    for (const tag of labels) {
      const score = scores.get(tag) ?? { points: 0, books: new Set<string>(), assisted: false, matched: false };
      score.points += weight / labels.length;
      if (kind === "books") score.books.add(bookKey(item));
      if (known?.length) score.assisted = true;
      else if (predicted.length) score.matched = true;
      scores.set(tag, score);
    }
  }
  // A book tone needs two distinct works and a fifth of the 15 available
  // points. Several books sharing the fifth slot still share just one point.
  const supported = [...scores].filter(([, score]) =>
    kind !== "books" || (score.books.size >= 2 && score.points >= 3 - 1e-8));
  // Stable secondary ordering makes tied rankings independent of storage order.
  const [first, second] = supported.sort(([a, x], [b, y]) =>
    Math.abs(y.points - x.points) > 1e-8 ? y.points - x.points : tones.indexOf(a) - tones.indexOf(b));
  const pair = first && second && second[1].points >= first[1].points * 0.65
    ? mixed[[first[0], second[0]].sort().join("+")] : null;
  const assisted = Boolean(first?.[1].assisted || (pair && second[1].assisted));
  const matched = Boolean(first?.[1].matched || (pair && second[1].matched));
  const [type, description] = pair ?? (first ? cards[first[0]] : fallback(kind, top.map(row => row.item)));
  const picks = ranking.slice(0, 5).map(item => ({
    title: kind === "shows" && item.id.includes(":s")
      ? seasonOptions(item).find(option => option.id === item.id)?.title ?? item.title
      : item.title,
    credit: kind === "books" ? item.author ?? "" : String(item.year ?? ""),
    image: item.poster,
  }));
  return { type, description, assisted, matched, total: ranking.length, picks };
}
