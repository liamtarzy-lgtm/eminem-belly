import "server-only";
import { lookupBook } from "@/lib/books/catalog";
import { bookKey, isBookId } from "@/lib/books/identity";
import { getSongById } from "@/lib/ranking/queries";
import { lookupTitle } from "@/lib/screen/catalog";
import { getSavedScreenTitle } from "@/lib/screen/data";
import { baseScreenId, isScreenId } from "@/lib/screen/seasons";
import { isScreenKind } from "@/lib/screen/types";
import type { MatchupKind, MatchupItem } from "./types";

function validId(kind: MatchupKind, id: string) {
  if (typeof id !== "string") return false;
  if (kind === "songs") return /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id));
  if (kind === "books") return isBookId(id);
  return isScreenKind(kind) && isScreenId(id) && (kind === "shows" || baseScreenId(id) === id);
}

async function resolveItem(kind: MatchupKind, id: string): Promise<MatchupItem | null> {
  if (kind === "songs") {
    const song = await getSongById(Number(id));
    if (!song) return null;
    return {
      id, title: song.title, subtitle: song.primaryArtist, image: song.artUrl,
      hasPreview: !!(song.previewUrl || song.deezerTrackId),
    };
  }

  // A new pick may still be in its first comparison, before it has a saved
  // catalog row. Verify its lookup ID just as we would when ranking it.
  const item = (await getSavedScreenTitle(kind, id)) ??
    (kind === "books" ? await lookupBook(id) : await lookupTitle(kind, id));
  if (!item || item.id !== id) return null;
  return {
    id, title: item.title, subtitle: kind === "books" ? item.author ?? null : item.year?.toString() ?? null,
    image: item.poster, hasPreview: kind !== "books",
  };
}

export async function resolveMatchupItems(
  kind: MatchupKind, leftId: string, rightId: string,
): Promise<[MatchupItem, MatchupItem] | null> {
  if (leftId === rightId || !validId(kind, leftId) || !validId(kind, rightId)) return null;
  const [left, right] = await Promise.all([resolveItem(kind, leftId), resolveItem(kind, rightId)]);
  if (!left || !right) return null;
  // An Open Library search hit and an imported copy can identify the same work.
  if (kind === "books") {
    const key = (item: MatchupItem) => bookKey({ title: item.title, author: item.subtitle });
    if (key(left) === key(right)) return null;
  }
  return [left, right];
}
