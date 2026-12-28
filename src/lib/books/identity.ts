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
