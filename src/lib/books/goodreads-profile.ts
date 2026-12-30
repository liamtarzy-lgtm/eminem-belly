import "server-only";
import { parse, type HTMLElement } from "node-html-parser";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { maxImportBooks, previewRatings, type RatedBook } from "./goodreads";

const origin = "https://www.goodreads.com";
const pageSize = 100;
const invalidLink = "Paste a public Goodreads profile or My Books link, like goodreads.com/user/show/12345.";
const unavailable = "Goodreads didn’t share these ratings. Check that your shelf is public or use your library CSV.";

function profilePath(value: string) {
  if (typeof value !== "string" || value.length > 2048 || /[\s\\]/.test(value.trim())) return null;
  const input = value.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : "https://" + input);
    if (!/^(?:(?:www|m)\.)?goodreads\.com$/.test(url.hostname) || url.port || url.username || url.password) return null;
    // Never forward a pasted query string, including keys on older feed URLs.
    return url.pathname;
  } catch {
    return null;
  }
}

function profileId(path: string | null) {
  return path?.match(/^\/(?:user\/show|review\/list(?:_rss)?)\/([1-9]\d{0,11})(?:[-.][^/]*)?\/?$/)?.[1];
}

async function readPage(response: Response) {
  const reader = response.body?.getReader();
  if (!reader || response.status !== 200) {
    await reader?.cancel();
    return null;
  }
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > 3_000_000) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

type Entry = { id: string; book: RatedBook | null };
type RequestPage = (path: string) => Promise<Response>;

function book(title: string, author: string, rating: number, cover?: string): RatedBook | null {
  title = title.replace(/\s+/g, " ").trim();
  author = author.replace(/\s+/g, " ").trim();
  if (!title || title.length > 500 || !author || author.length > 200 ||
      /\p{Cc}/u.test(title + author) || rating < 1 || rating > 5) return null;
  const coverKey = cover?.match(/^https:\/\/i\.gr-assets\.com\/images\/S\/compressed\.photo\.goodreads\.com\/books\/(\d{1,14}l\/\d{1,12})\.(?:_S[XY]\d+_\.)?jpg$/)?.[1];
  return { title, author, rating, year: null, isbn: null, ...(coverKey && { coverKey }) };
}

function personalStars(cell: HTMLElement | null) {
  if (!cell) return 0;
  const images = cell.querySelectorAll('img[src$="/gr_flat_red_star_active.png"]');
  return images.length || cell.querySelectorAll(".staticStar.p10").length;
}

// Read the public table when available. Restrict stars to the member's
// rating column. Always construct the next page here, ignoring hrefs.
async function publicShelf(request: RequestPage, id: string) {
  const entries = new Map<string, RatedBook | null>();
  for (let page = 1; page <= maxImportBooks / pageSize; page++) {
    const response = await request(
      `/review/list/${id}?sort=rating&order=d&per_page=${pageSize}&page=${page}`,
    );
    // Respect explicit access denials, login redirects and throttling.
    if (response.status >= 300 && response.status < 500) {
      await response.body?.cancel();
      return { entries: new Map<string, RatedBook | null>(), partial: false };
    }
    const text = await readPage(response);
    const table = text && parse(text);
    if (!table) break;
    const rows = table.querySelectorAll("#books tr.review");
    const previous = entries.size;
    for (const row of rows) {
      const title = row.querySelector("td.field.title a");
      const key = row.getAttribute("id") || title?.getAttribute("href");
      if (!key) continue;
      entries.set(key, book(
        title?.getAttribute("title") || title?.text || "",
        row.querySelector("td.field.author a")?.text || "",
        personalStars(row.querySelector("td.field.rating .staticStars")),
        row.querySelector("td.field.cover img")?.getAttribute("src"),
      ));
    }
    if (entries.size === previous || ![...entries.values()].some(Boolean)) break;
    if (!table.querySelector("a.next_page, a[rel=next]")) {
      return { entries, partial: Boolean(rows.length >= pageSize && !table.querySelector(".next_page.disabled")) };
    }
  }
  return entries.size && [...entries.values()].some(Boolean) ? { entries, partial: true } : null;
}

// Public Goodreads embeds return a JavaScript string containing shelf markup.
// Parse only that inert value. Never load the script or evaluate its contents.
function widgetRows(source: string, id: string): Entry[] | null {
  const literal = source.match(/^\s*var\s+widget_code\s*=\s*'([^\r\n]*)'\s*;?\s*$/m)?.[1];
  if (!literal) return null;
  const html = literal.replace(/\\([nrt\\"'/])/g, (_, char: string) => /[nrt]/.test(char) ? " " : char);
  const widget = parse(html);
  const link = widget.querySelector('[class^="gr_custom_header_"] a')?.getAttribute("href");
  if (!link || profileId(profilePath(link)) !== id) return null;
  return widget.querySelectorAll('[class^="gr_custom_each_container_"]').map((row) => {
    const title = row.querySelector('[class^="gr_custom_title_"] a');
    const image = row.querySelector('[class^="gr_custom_book_container_"] img');
    const key = title?.getAttribute("href")?.match(/\/review\/show\/(\d+)/)?.[1];
    if (!key) throw new Error("Unexpected Goodreads row");
    return {
      id: key,
      book: book(
        image?.getAttribute("alt") || title?.text || "",
        row.querySelector('[class^="gr_custom_author_"] a')?.text || "",
        personalStars(row.querySelector('[class^="gr_custom_rating_"] .staticStars')),
        image?.getAttribute("src"),
      ),
    };
  });
}

// The official widget exposes at most 100 rows and ignores page numbers.
// Combine distinct views, keyed by review ID. A large shelf can still have
// missing books, so the reader must see a partial-import warning.
async function publicWidget(request: RequestPage, id: string) {
  const entries = new Map<string, RatedBook | null>();
  const views = ["date_added", "rating", "title", "author"].flatMap((sort) => [sort + "&order=d", sort + "&order=a"]);
  for (const [i, view] of views.entries()) {
    // Goodreads caches each widget ID with its original sort and fields.
    const path = `/review/custom_widget/${id}.SongRanker?num_books=${pageSize}&shelf=read` +
      `&show_author=1&show_cover=1&show_rating=1&show_review=0&show_title=1&sort=${view}&widget_id=${id}184${i}`;
    const text = await request(path).then(readPage).catch(() => null);
    const rows = text ? widgetRows(text, id) : null;
    if (!rows) return entries.size ? { entries, partial: true } : null;
    for (const entry of rows) {
      if (!entries.has(entry.id)) entries.set(entry.id, entry.book);
    }
    if (rows.length < pageSize) return { entries, partial: i > 0 };
    if (i === 1 && entries.size < 2 * pageSize) break;
  }
  return { entries, partial: true };
}

export async function readGoodreadsProfile(value: string, fetchPage = fetch) {
  const path = profilePath(value);
  if (!path) return { error: invalidLink };
  const signal = AbortSignal.timeout(20_000);
  const request: RequestPage = (pathname) => fetchPage(origin + pathname, {
    headers: { "User-Agent": `${SITE_NAME} (${SITE_URL})` },
    cache: "no-store", credentials: "omit", redirect: "manual", signal,
  });

  try {
    let id = profileId(path);
    // Short profile URLs redirect to /user/show/<id>-<name>. Extract the ID
    // from a Goodreads redirect without following any supplied destination.
    if (!id && /^\/[a-zA-Z0-9_-]{1,64}\/?$/.test(path)) {
      const response = await request(path);
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (location && response.status >= 300 && response.status < 400) {
        id = profileId(profilePath(new URL(location, origin).href));
      }
      if (!id) return { error: "Copy the full goodreads.com/user/show/… link from your profile or use a CSV." };
    }
    if (!id) return { error: invalidLink };
    const result = await publicShelf(request, id) ?? await publicWidget(request, id);
    if (!result) return { error: unavailable };
    const rows = [...result.entries.values()].filter((entry): entry is RatedBook => entry !== null);
    if (!rows.length) return { error: "No public ratings found. Check your Read shelf or choose a library CSV." };
    try {
      return { ...previewRatings(rows, result.entries.size), partial: result.partial };
    } catch {
      return { error: "Your library is too large for one import. Use smaller CSV files to import it in parts." };
    }
  } catch {
    return { error: "Couldn’t load your Goodreads ratings. Try again or choose a library CSV." };
  }
}
