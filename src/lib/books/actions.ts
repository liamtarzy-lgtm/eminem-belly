"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOrCreateViewerId, getViewer } from "@/lib/session";
import { goodreadsCoverKey, maxImportBooks, type RatedBook } from "./goodreads";
import { readGoodreadsProfile } from "./goodreads-profile";
import { saveGoodreads } from "./import";

const field = (length: number) => z.string().trim().min(1).max(length).regex(/^[^\p{Cc}]+$/u);
const library = z.array(z.object({
  title: field(500),
  author: field(200),
  rating: z.int().min(1).max(5),
  isbn: z.string().regex(/^(?:\d{9}[\dX]|\d{13})$/).nullable(),
  coverKey: z.string().regex(goodreadsCoverKey).optional(),
  year: z.int().min(1).max(9999).nullable(),
})).min(1).max(maxImportBooks);

// Preview is read-only and available to guests. The save below checks the
// viewer and validates all fields again before changing their own list.
export async function previewGoodreadsProfile(link: string) {
  return readGoodreadsProfile(link);
}

export async function importGoodreads(accountId: string | null, books: RatedBook[]) {
  const viewer = await getViewer();
  if ((viewer && !viewer.isGuest ? viewer.userId : null) !== accountId) {
    return { error: "Your account changed. Refresh before importing." };
  }
  const parsed = library.safeParse(books);
  if (!parsed.success) return { error: "Check your Goodreads ratings and try again." };
  const saved = await saveGoodreads(await getOrCreateViewerId(), parsed.data);
  revalidatePath("/books");
  if (!saved) return { error: "Your list changed. Finish any reranking before importing again." };
  return saved;
}
