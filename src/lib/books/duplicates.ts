import type { ScreenTitle } from "@/lib/screen/types";
import { bookMatchKey } from "./identity";

// Earlier imports could append a rated edition below an existing manual pick.
// Leave ambiguous groups and independently rated editions alone.
export function duplicateBooks(ranking: ScreenTitle[]) {
  const match = bookMatchKey(ranking);
  const groups = new Map<string, ScreenTitle[]>();
  for (const book of ranking) {
    const key = match(book);
    const group = groups.get(key);
    if (group) group.push(book);
    else groups.set(key, [book]);
  }
  return [...groups.values()].flatMap(group => {
    const [keep, imported] = group;
    if (group.length !== 2 || keep.goodreadsRating || !imported.goodreadsRating) return [];
    return [{ keep, imported, stars: imported.goodreadsRating }];
  });
}
