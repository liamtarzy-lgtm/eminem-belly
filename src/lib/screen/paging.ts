import type { ScreenTitle } from "./types";

export type TitlePage = {
  items: ScreenTitle[];
  nextOffset: number | null;
};

// Allow drops below a tie at the page boundary when possible. Imported libraries
// can have thousands of books in one group, so bound the number of extra rows.
export function rankedTitlePage<T extends { rank: number }>(rows: T[], limit: number, extra: number) {
  let end = Math.min(limit, rows.length);
  const cap = Math.min(limit + extra, rows.length);
  while (end > 0 && end < cap && rows[end].rank === rows[end - 1].rank) end++;
  return {
    visible: end === rows.length ? rows : rows.slice(0, end),
    partialTie: end > 0 && rows[end]?.rank === rows[end - 1].rank,
  };
}

// The feed can shift between requests. Keep the order of the tiles already
// on screen, and stop if the provider repeats a page or ignores the offset.
export function appendTitlePage(current: TitlePage, page: TitlePage): TitlePage {
  const seen = new Set(current.items.map((item) => item.id));
  const items = [...current.items];
  for (const item of page.items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  // An empty batch may simply have no titles in the selected genre.
  const repeated = page.items.length > 0 && items.length === current.items.length;
  const advances = page.nextOffset !== null && page.nextOffset > (current.nextOffset ?? 0);
  return { items, nextOffset: advances && !repeated ? page.nextOffset : null };
}
