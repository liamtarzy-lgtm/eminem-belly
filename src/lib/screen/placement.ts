import type { ScreenChoice, ScreenTitle } from "./types";

export function inGenre(title: ScreenTitle, genre: string | null) {
  return !genre || title.genres.includes(genre);
}

// The physical positions are unique. A run of tied titles takes one spot in
// the comparison tree but still counts toward the next display rank (1, 1, 3).
function groups(items: ScreenTitle[]) {
  const result: { start: number; end: number }[] = [];
  for (let start = 0; start < items.length; ) {
    const group = items[start].tieGroup;
    let end = start + 1;
    while (group && group === items[end]?.tieGroup) end++;
    result.push({ start, end });
    start = end;
  }
  return result;
}

// Apply this to the visible titles so a tie with no visible partner appears solo.
export function withScreenRanks(items: ScreenTitle[]) {
  return groups(items).flatMap(({ start, end }) =>
    items.slice(start, end).map((item) => ({ ...item, rank: start + 1, tied: end - start > 1 })),
  );
}

export function placement(
  ranking: ScreenTitle[],
  genre: string | null,
  target: string,
  choices: ScreenChoice[],
) {
  const others = ranking.filter((item) => item.id !== target);
  // Compare with a visible member, but insert outside the whole group,
  // including peers hidden by the current genre.
  let count = 0;
  const peers = groups(others).flatMap(({ start, end }) => {
    const visible = others.slice(start, end).filter((item) => inGenre(item, genre));
    if (!visible.length) return [];
    const rank = count + 1;
    count += visible.length;
    return [{ start, end, rank, opponent: visible[0] }];
  });

  let lo = 0;
  let hi = peers.length;
  const old = ranking.findIndex((item) => item.id === target);
  for (const [i, choice] of choices.entries()) {
    if (lo === hi) throw new Error("Comparison already finished");
    const middle = Math.floor((lo + hi) / 2);
    if (choice === "tie") {
      if (i !== choices.length - 1) throw new Error("Comparison already finished");
      const { start, end, rank, opponent } = peers[middle];
      const index = old >= start && old <= end ? old : end;
      return { index, rank, tiedWith: opponent.id };
    }
    if (choice) hi = middle;
    else lo = middle + 1;
  }

  if (lo < hi) {
    return {
      opponent: peers[Math.floor((lo + hi) / 2)].opponent,
      comparisons: Math.ceil(Math.log2(peers.length + 1)),
    };
  }

  const first = lo ? peers[lo - 1].end : 0;
  const last = peers[lo]?.start ?? others.length;
  let index = old < 0 ? last : Math.min(last, Math.max(first, old));
  // Re-ranking a member whose old partners are all hidden can leave its old
  // slot inside their group. A decided win/loss must never split that group.
  const left = others[index - 1]?.tieGroup;
  while (left && others[index]?.tieGroup === left) index++;
  return { index, rank: peers[lo]?.rank ?? count + 1 };
}
