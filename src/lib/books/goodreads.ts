import { bookMatchKey } from "./identity";

export type RatedBook = {
  title: string;
  author: string;
  rating: number;
  year: number | null;
  isbn: string | null;
  // A Goodreads book cover key, never an arbitrary remote image URL.
  coverKey?: string;
};

export const goodreadsCoverKey = /^\d{1,14}l\/\d{1,12}$/;
export const maxImportBooks = 5000;
const largeLibrary = "Choose a smaller export with up to 5,000 rated books at a time.";

export function uniqueRatings(rows: RatedBook[], match = bookMatchKey(rows)) {
  // Keep the first rated edition in the export, even if another ISBN
  // appears later. The stable sort preserves export order within each tie.
  const works = new Map<string, RatedBook>();
  for (const row of rows) {
    const key = match(row);
    if (!works.has(key)) works.set(key, row);
  }
  return Array.from(works.values()).sort((a, b) => b.rating - a.rating);
}

export function previewRatings(rows: RatedBook[], total: number) {
  const books = uniqueRatings(rows);
  if (!books.length) throw new Error("No books with a personal rating of 1 to 5 stars were found.");
  // Leave room for the action envelope under Next's default request limit.
  if (books.length > maxImportBooks || new Blob([JSON.stringify(books)]).size > 900_000) {
    throw new Error(largeLibrary);
  }
  return { books, skipped: total - books.length };
}

function isbn(value: string) {
  // Excel-compatible Goodreads exports wrap ISBNs in ="...".
  const digits = value.replace(/^="(.*)"$/, "$1").replace(/[- ]/g, "").toUpperCase();
  return /^(?:\d{9}[\dX]|\d{13})$/.test(digits) ? digits : null;
}

// Parse on the reader's device. Reviews, notes, shelves and the original
// file never reach the server. Only "My Rating" can supply a star count.
export async function parseGoodreads(text: string) {
  const { parse } = await import("csv-parse/browser/esm/sync");
  let data: string[][];
  try {
    data = parse(text, { bom: true, skip_empty_lines: true, relax_quotes: true, max_record_size: 1024 * 1024 });
  } catch {
    throw new Error("Couldn’t read that CSV. Try an unedited Goodreads library export.");
  }
  const headers = (data.shift() ?? []).map((field) => field.trim().toLowerCase());
  if (!["title", "author", "my rating"].every((field) => headers.includes(field))) {
    throw new Error("Choose a Goodreads CSV with Title, Author and My Rating columns.");
  }
  const rows: RatedBook[] = [];
  for (const row of data) {
    const get = (name: string) => row[headers.indexOf(name)]?.trim() ?? "";
    const rating = get("my rating");
    const title = get("title").replace(/\s+/g, " ");
    const author = get("author").replace(/\s+/g, " ");
    if (!/^[1-5]$/.test(rating) || !title || !author || title.length > 500 || author.length > 200) continue;
    const year = get("original publication year") || get("year published");
    rows.push({
      title, author, rating: Number(rating),
      year: /^\d{1,4}$/.test(year) && Number(year) > 0 ? Number(year) : null,
      isbn: isbn(get("isbn13")) ?? isbn(get("isbn")),
    });
  }
  return previewRatings(rows, data.length);
}
