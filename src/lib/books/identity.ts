export function isCatalogBookId(id: string) {
  return typeof id === "string" && /^OL[1-9]\d{0,9}W$/.test(id);
}

export function isBookId(id: string) {
  return isCatalogBookId(id) || (typeof id === "string" && /^book:[0-9a-f]{32}$/.test(id));
}

export function bookWords(text: string) {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f.'’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Goodreads often appends a series name and volume number. Keep other
// parentheticals and subtitles so distinct books in a series stay separate.
export function bookKey({ title, author }: { title: string; author?: string | null }) {
  const work = title.replace(/\s*\([^()]*#\d[^()]*\)\s*$/, "");
  const name = bookWords(author ?? "").replaceAll(" ", "");
  return `${bookWords(work) || title.trim()}|${name}`;
}

type Work = { title: string; author?: string | null };

// Match across catalogs without changing stored IDs. A short title may stand
// for one longer title by this author, never two different subtitles.
export function bookMatchKey(works: readonly Work[]) {
  const aliases = new Map<string, string | null>();
  const key = ({ title, author }: Work) => bookKey({
    title,
    author: author?.replace(/^([^,]+),\s+([^,]+)$/, "$2 $1"),
  });
  for (const work of works) {
    const parts = work.title.match(/^([^:]+?)(?::\s+|\s+[–—-]\s+)(.+)$/u);
    if (!parts || !bookWords(parts[1]) || !bookWords(work.author ?? "")) continue;
    const full = key(work);
    const short = key({ title: parts[1], author: work.author });
    // A volume or companion label is evidence of a different book.
    const distinct = /(?:#\d|^(?:\d+\b|(?:book|part|vol(?:ume)?|episode)\b)|\b(?:workbook|study guide|box set|bundle|graphic novel)\b)/i.test(parts[2]);
    if (distinct || (aliases.has(short) && aliases.get(short) !== full)) aliases.set(short, null);
    else aliases.set(short, full);
  }
  return (work: Work) => {
    const exact = key(work);
    return aliases.get(exact) ?? exact;
  };
}
