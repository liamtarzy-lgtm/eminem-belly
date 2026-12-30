import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentOrder, getScreenRanking } from "@/lib/screen/data";
import { starterBook, storedBookId } from "./catalog";
import { goodreadsCoverKey, uniqueRatings, type RatedBook } from "./goodreads";
import { bookMatchKey } from "./identity";

const { screenTitles: titles, screenRankings: ranks, screenQueue: queue } = schema;

function importedBook(book: RatedBook) {
  const { title, author, year, isbn, coverKey } = book;
  // Never let an uploaded file pick a global catalog ID or arbitrary image URL.
  const id = storedBookId(book);
  const poster = coverKey && goodreadsCoverKey.test(coverKey)
    ? `https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/${coverKey}._SY75_.jpg`
    : isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false` : null;
  return { id, title, author, year, poster };
}

export async function saveGoodreads(userId: string, books: RatedBook[]) {
  const ranking = await getScreenRanking(userId, "books");
  const match = bookMatchKey([...ranking, ...books]);
  const existing = new Map(ranking.map((item, i) => [match(item), { item, position: i + 1 }]));
  const expected = JSON.stringify(ranking.map((item) => [item.id, item.tieGroup]));
  const ratings = uniqueRatings(books, match);
  const additions = ratings.filter((book) => !existing.has(match(book)));
  const groups = new Map<number, string>();
  for (let i = 1; i < additions.length; i++) {
    const stars = additions[i].rating;
    if (additions[i - 1].rating === stars && !groups.has(stars)) groups.set(stars, randomUUID());
  }

  // A refresh updates the private stars but preserves every manual decision.
  // Newly added works start below the existing list, tied within each rating.
  let position = ranking.length;
  const rows = ratings.map((book) => {
    const previous = existing.get(match(book));
    const { id, title, author, year, poster } = previous?.item ?? starterBook(book) ?? importedBook(book);
    return {
      id, title, author, year, poster, rating: book.rating,
      position: previous?.position ?? ++position,
      tie: previous ? previous.item.tieGroup : groups.get(book.rating) ?? null,
    };
  });
  if (!rows.length) return null;

  // Two set-based writes avoid a request per title and SQLite's argument
  // limit. Matching a stale list or an active rerank must change nothing.
  const catalog = JSON.stringify(rows.map(({ id, title, author, year, poster }) => [id, title, author, year, poster]));
  const placements = JSON.stringify(rows.map(({ id, rating, position, tie }) => [id, rating, position, tie]));
  const [, saved] = await db.batch([
    db.run(sql`
      INSERT INTO ${titles} (kind, id, title, author, year, poster, genres)
      SELECT 'books', value->>0, value->>1, value->>2, value->>3, value->>4, '[]'
      FROM json_each(${catalog})
      WHERE ${currentOrder(userId, "books")} = ${expected}
        AND NOT EXISTS (SELECT 1 FROM ${queue} WHERE kind = 'books' AND user_id = ${userId})
      ON CONFLICT (kind, id) DO UPDATE SET title = ${titles}.title
    `),
    db.run(sql`
      INSERT INTO ${ranks} (user_id, kind, title_id, goodreads_rating, position, tie_group)
      SELECT ${userId}, 'books', value->>0, value->>1, value->>2, value->>3
      FROM json_each(${placements}) WHERE changes() = ${rows.length}
      ON CONFLICT (user_id, kind, title_id) DO UPDATE SET goodreads_rating = excluded.goodreads_rating
    `),
  ]);
  return saved.rowsAffected === rows.length
    ? { added: additions.length, matched: rows.length - additions.length }
    : null;
}
