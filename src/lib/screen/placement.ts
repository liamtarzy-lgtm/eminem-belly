import type { ScreenTitle } from "./types";

export function inGenre(title: ScreenTitle, genre: string | null) {
  return !genre || title.genres.includes(genre);
}

// A genre is a view of the same ordered list. Ask only about visible peers,
// then translate the answer back to the full list without reordering the rest.
export function placement(
  ranking: ScreenTitle[],
  genre: string | null,
  target: string,
  choices: boolean[],
) {
  const others = ranking.filter((item) => item.id !== target);
  const peers = others.flatMap((item, index) => (inGenre(item, genre) ? [index] : []));
  let lo = 0;
  let hi = peers.length;
  for (const won of choices) {
    if (lo === hi) throw new Error("Comparison already finished");
    const middle = Math.floor((lo + hi) / 2);
    if (won) hi = middle;
    else lo = middle + 1;
  }
  if (lo < hi) {
    return {
      opponent: others[peers[Math.floor((lo + hi) / 2)]],
      comparisons: Math.ceil(Math.log2(peers.length + 1)),
    };
  }
  const old = ranking.findIndex((item) => item.id === target);
  const first = lo ? peers[lo - 1] + 1 : 0;
  const last = peers[lo] ?? others.length;
  const index = old < 0 ? last : Math.min(last, Math.max(first, old));
  return { index, rank: lo + 1 };
}
