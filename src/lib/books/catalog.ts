import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { TitlePage } from "@/lib/screen/paging";
import type { ScreenTitle } from "@/lib/screen/types";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { bookKey, bookWords, isCatalogBookId } from "./identity";

function book(id: string, title: string, author: string, year: number | null, cover: number | null): ScreenTitle {
  const poster = cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg?default=false` : null;
  return { id, title, author, year, poster, genres: [] };
}

// Verified Open Library work and cover IDs. The initial picker and comparisons
// for these suggestions don't depend on the availability of live search.
const picks = [
  book("OL21745884W", "Project Hail Mary", "Andy Weir", 2021, 11200092),
  book("OL66554W", "Pride and Prejudice", "Jane Austen", 1813, 14348537),
  book("OL5735363W", "The Hunger Games", "Suzanne Collins", 2008, 12646537),
  book("OL17930368W", "Atomic Habits", "James Clear", 2018, 12539702),
  book("OL893414W", "Dune", "Frank Herbert", 1965, 11481354),
  book("OL29226517W", "Fourth Wing", "Rebecca Yarros", 2023, 14407898),
  book("OL1168083W", "1984", "George Orwell", 1949, 9267242),
  book("OL18139176W", "Educated", "Tara Westover", 2018, 8314077),
  book("OL16239762W", "Gone Girl", "Gillian Flynn", 2012, 8368314),
  book("OL27482W", "The Hobbit", "J.R.R. Tolkien", 1937, 14627509),
  book("OL3140822W", "To Kill a Mockingbird", "Harper Lee", 1960, 14351077),
  book("OL17352669W", "A Court of Thorns and Roses", "Sarah J. Maas", 2015, 15254465),
  book("OL468431W", "The Great Gatsby", "F. Scott Fitzgerald", 1925, 10590366),
  book("OL17930367W", "Becoming", "Michelle Obama", 2018, 8824664),
  book("OL20965973W", "The Midnight Library", "Matt Haig", 2020, 10313767),
  book("OL82563W", "Harry Potter and the Philosopher’s Stone", "J.K. Rowling", 1997, 15155833),
  book("OL50548W", "Beloved", "Toni Morrison", 1987, 8261367),
  book("OL19096402W", "The Silent Patient", "Alex Michaelides", 2019, 9407338),
  book("OL17231441W", "Just Mercy", "Bryan Stevenson", 2014, 12001726),
  book("OL796465W", "The Alchemist", "Paulo Coelho", 1988, 7414780),
  book("OL20090688W", "Red, White & Royal Blue", "Casey McQuiston", 2019, 9171544),
  book("OL27448W", "The Lord of the Rings", "J.R.R. Tolkien", 1954, 14625765),
  book("OL274505W", "One Hundred Years of Solitude", "Gabriel García Márquez", 1967, 12627383),
  book("OL3335245W", "The Catcher in the Rye", "J.D. Salinger", 1951, 9273490),
  book("OL17295077W", "Everything I Never Told You", "Celeste Ng", 2014, 7383473),
  book("OL76837W", "The Da Vinci Code", "Dan Brown", 2003, 9255229),
  book("OL18766691W", "Where the Crawdads Sing", "Delia Owens", 2018, 8362947),
  book("OL17842319W", "Turtles All the Way Down", "John Green", 2017, 8283871),
  book("OL17091839W", "The Martian", "Andy Weir", 2011, 11447888),
  book("OL18147687W", "The Body Keeps the Score", "Bessel van der Kolk", 2014, 8315367),
];
const byId = new Map(picks.map((item) => [item.id, item]));
const byWork = new Map(picks.map((item) => [bookKey(item), item]));

export function starterBook(item: Pick<ScreenTitle, "title" | "author">) {
  return byWork.get(bookKey(item));
}

// Goodreads doesn't supply Open Library work IDs. Give the same work the
// same list ID regardless of which way two readers added it. Known works
// retain their verified IDs. Search hits keep their lookup ID until placement.
export function storedBookId(item: Pick<ScreenTitle, "title" | "author">) {
  return starterBook(item)?.id ??
    "book:" + createHash("sha256").update(bookKey(item)).digest("hex").slice(0, 32);
}

const work = z.object({
  key: z.string().transform((key) => key.replace(/^\/works\//, "")).refine(isCatalogBookId),
  title: z.string().trim().min(1).max(500),
  author_name: z.array(z.string().trim().min(1).max(200)).min(1),
  first_publish_year: z.int().min(1).max(9999).nullable().catch(null),
  cover_i: z.int().positive().nullable().catch(null),
});

let nextRequest = 0;
const pageSize = 20;

async function search(q: string, offset: number, limit: number) {
  // Pace requests per server instance. Identified clients get 3 requests/s.
  // https://openlibrary.org/developers/api
  const contact = process.env.OPEN_LIBRARY_CONTACT?.trim();
  const now = Date.now();
  const wait = Math.max(nextRequest - now, 0);
  if (wait > 3000) throw new Error("Book search busy");
  nextRequest = now + wait + (contact ? 350 : 1000);
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  const params = new URLSearchParams({
    q, fields: "key,title,first_publish_year,author_name,cover_i",
    limit: String(limit), offset: String(offset), lang: "en",
  });
  const response = await fetch(`https://openlibrary.org/search.json?${params}`, {
    headers: { "User-Agent": `${SITE_NAME} (${contact || SITE_URL})` },
    next: { revalidate: 86_400 },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error("Book catalog unavailable");
  const { docs, numFound, num_found } = await response.json();
  if (!Array.isArray(docs)) throw new Error("Book catalog unavailable");
  const items = docs.flatMap((doc) => {
    const result = work.safeParse(doc);
    if (!result.success) return [];
    const { key, title, author_name, first_publish_year, cover_i } = result.data;
    return [byId.get(key) ?? book(key, title, author_name[0], first_publish_year, cover_i)];
  });
  const end = offset + docs.length;
  const total = numFound ?? num_found;
  const more = docs.length && (typeof total === "number" ? end < total : docs.length === limit);
  return { items, nextOffset: more ? end : null };
}

export async function bookPicks(query: string, offset = 0): Promise<TitlePage> {
  const empty = { items: [], nextOffset: null };
  if (!Number.isSafeInteger(offset) || offset < 0 || query.length > 100) return empty;
  if (!query.trim()) return offset ? empty : { items: picks, nextOffset: null };
  const term = bookWords(query);
  if (!term) return empty;
  const matches = offset ? [] : picks.filter((item) =>
    bookWords(`${item.title} ${item.author}`).includes(term),
  );
  try {
    const page = await search(term, offset, pageSize);
    const ids = new Set<string>();
    const items = new Map<string, ScreenTitle>();
    for (const result of [...page.items, ...matches]) {
      const key = bookKey(result);
      const item = byWork.get(key) ?? result;
      if (ids.has(item.id) || items.has(key)) continue;
      ids.add(item.id);
      items.set(key, { ...item, rankingId: storedBookId(item) });
    }
    return { items: [...items.values()], nextOffset: page.nextOffset };
  } catch (error) {
    if (matches.length) return { items: matches, nextOffset: null };
    throw error;
  }
}

export async function lookupBook(id: string): Promise<ScreenTitle | null> {
  if (!isCatalogBookId(id)) return null;
  const known = byId.get(id);
  if (known) return known;
  const result = await search(`key:"/works/${id}"`, 0, 1).catch(() => null);
  return result?.items.find((item) => item.id === id) ?? null;
}
