import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getOwnScreenRanking } from "@/lib/screen/data";
import type { ScreenTitle } from "@/lib/screen/types";
import { duplicateBooks } from "./duplicates";

const { screenRankings: ranks, screenQueue: queue } = schema;
type Placement = Pick<ScreenTitle, "id" | "tieGroup" | "goodreadsRating">;
const snapshot = (books: Placement[]) => JSON.stringify(
  books.map(b => [b.id, b.tieGroup ?? null, b.goodreadsRating ?? null]),
);

type Change = {
  keep: string;
  imported: string;
  index: number;
  tie: string | null;
  partner: string | null;
};

export type UndoMerge = Change & { signature: string };

// Bind undo to this owner, the original placement and the unchanged merged list.
function sign(userId: string, books: ScreenTitle[], change: Change) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Configure AUTH_SECRET for book merges.");
  return createHmac("sha256", secret)
    .update(JSON.stringify(["book-merge-v1", userId, snapshot(books), change]))
    .digest("base64url");
}

// Stage positions to avoid unique-index collisions. The first write gates the
// whole batch on the original order, ties and ratings. Keep both catalog rows.
async function apply(userId: string, before: ScreenTitle[], after: Placement[], id: string) {
  const list = sql`user_id = ${userId} AND kind = 'books'`;
  const [staged] = await db.batch([
    db.run(sql`
      UPDATE ${ranks} SET position = -position
      WHERE ${list} AND NOT EXISTS (SELECT 1 FROM ${queue} WHERE ${list})
        AND (SELECT json_group_array(json_array(title_id, tie_group, goodreads_rating)) FROM (
          SELECT title_id, tie_group, goodreads_rating FROM ${ranks} WHERE ${list} ORDER BY position
        )) = ${snapshot(before)}
    `),
    before.length > after.length
      ? db.run(sql`DELETE FROM ${ranks} WHERE changes() = ${before.length} AND ${list} AND title_id = ${id}`)
      : db.run(sql`
          INSERT INTO ${ranks} (user_id, kind, title_id, position)
          SELECT ${userId}, 'books', ${id}, ${-after.length} WHERE changes() = ${before.length}
        `),
    db.run(sql`
      UPDATE ${ranks}
      SET position = entry.key + 1, tie_group = entry.value->>1, goodreads_rating = entry.value->>2
      FROM json_each(${snapshot(after)}) AS entry
      WHERE ${list} AND position < 0 AND title_id = entry.value->>0
    `),
  ]);
  return staged.rowsAffected === before.length;
}

export async function mergeBooks(userId: string, keepId: string, importedId: string, rating: number) {
  const before = await getOwnScreenRanking(userId, "books");
  const pair = duplicateBooks(before).find(({ keep, imported, stars }) =>
    keep.id === keepId && imported.id === importedId && stars === rating);
  if (!pair) return null;
  const tie = pair.imported.tieGroup ?? null;
  const others = before.filter(b => b !== pair.imported);
  const partners = tie ? others.filter(b => b.tieGroup === tie) : [];
  const partner = partners.length === 1 ? partners[0].id : null;
  const change = { keep: keepId, imported: importedId, index: before.indexOf(pair.imported), tie, partner };
  const after = others.map(b => ({
    ...b,
    tieGroup: b.id === partner ? null : b.tieGroup,
    goodreadsRating: b === pair.keep ? pair.stars : b.goodreadsRating,
  }));
  const signature = sign(userId, after, change);
  return await apply(userId, before, after, importedId) ? { ...change, signature } : null;
}

export async function undoBookMerge(userId: string, receipt: UndoMerge) {
  const { keep, imported, index, tie, partner, signature } = receipt;
  const before = await getOwnScreenRanking(userId, "books");
  const expected = sign(userId, before, { keep, imported, index, tie, partner });
  if (!/^[\w-]{43}$/.test(signature) || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  const book = before.find(b => b.id === keep);
  if (!book) return false;
  const after: Placement[] = before.map(b => ({
    id: b.id,
    tieGroup: b.id === partner ? tie : b.tieGroup,
    goodreadsRating: b === book ? null : b.goodreadsRating,
  }));
  after.splice(index, 0, { id: imported, tieGroup: tie, goodreadsRating: book.goodreadsRating });
  return apply(userId, before, after, imported);
}
