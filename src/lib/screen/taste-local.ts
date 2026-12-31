import { bookKey, bookWords, isBookId } from "@/lib/books/identity";
import type { Tone } from "./taste";
import type { ScreenTitle } from "./types";

// Editorial training examples. Genres are features, not output labels.
// Two works with the same features can have quite different storytelling.
type Example = [title: string, metadata: string, tone: Tone, second?: Tone];
const screen: Example[] = [
  ["The Wire", "Crime Drama", "suspense", "drama"],
  ["Breaking Bad", "Crime Drama Thriller", "suspense"],
  ["Better Call Saul", "Crime Drama", "suspense", "wit"],
  ["The Sopranos", "Crime Drama", "suspense", "drama"],
  ["Mindhunter", "Crime Drama Thriller", "suspense", "puzzle"],
  ["The Godfather", "Crime Drama", "suspense", "drama"],
  ["Ozark", "Crime Drama Thriller", "suspense"],
  ["True Detective", "Crime Drama Mystery", "puzzle", "dread"],
  ["Broadchurch", "Crime Mystery Drama", "puzzle", "drama"],
  ["Sherlock", "Crime Mystery Drama", "puzzle"],
  ["The Maltese Falcon", "Crime Mystery", "puzzle"],
  ["Knives Out", "Comedy Crime Mystery", "puzzle", "wit"],
  ["Only Murders in the Building", "Comedy Crime Mystery", "wit", "puzzle"],
  ["Brooklyn Nine-Nine", "Comedy Crime", "wit", "puzzle"],
  ["Psych", "Comedy Crime Mystery", "wit", "puzzle"],
  ["Monk", "Comedy Crime Drama", "puzzle", "wit"],
  ["Fargo", "Crime Drama Comedy Thriller", "wit", "suspense"],
  ["The Nice Guys", "Action Comedy Crime", "wit", "puzzle"],
  ["Hot Fuzz", "Action Comedy Crime", "wit", "puzzle"],
  ["The Office", "Comedy", "wit", "comfort"],
  ["Parks and Recreation", "Comedy", "wit", "comfort"],
  ["The Simpsons", "Animation Comedy", "wit"],
  ["Seinfeld", "Comedy", "wit"],
  ["Veep", "Comedy", "wit"],
  ["Fleabag", "Comedy Drama", "wit", "drama"],
  ["The Bear", "Comedy Drama", "drama", "wit"],
  ["Friends", "Comedy Romance", "wit", "comfort"],
  ["When Harry Met Sally", "Comedy Romance", "romance", "wit"],
  ["Notting Hill", "Comedy Romance", "romance", "wit"],
  ["Before Sunrise", "Romance Drama", "romance"],
  ["Titanic", "Drama Romance", "romance", "drama"],
  ["Normal People", "Drama Romance", "romance", "drama"],
  ["Marriage Story", "Drama", "drama"],
  ["Mad Men", "Drama", "drama"],
  ["The Shawshank Redemption", "Drama", "drama"],
  ["Toy Story", "Animation Adventure Comedy Family", "comfort", "adventure"],
  ["Paddington", "Family Comedy Adventure", "comfort", "wit"],
  ["Bluey", "Animation Comedy Family", "comfort", "wit"],
  ["My Neighbor Totoro", "Animation Family Fantasy", "comfort", "wonder"],
  ["Spirited Away", "Animation Adventure Fantasy", "wonder", "adventure"],
  ["Game of Thrones", "Action Adventure Drama Fantasy", "wonder", "suspense"],
  ["The Fellowship of the Ring", "Adventure Fantasy", "wonder", "adventure"],
  ["The Princess Bride", "Adventure Fantasy Romance", "adventure", "romance"],
  ["Dune", "Adventure Sci-Fi Drama", "wonder"],
  ["Arrival", "Drama Mystery Sci-Fi", "wonder", "puzzle"],
  ["Interstellar", "Adventure Drama Sci-Fi", "wonder"],
  ["Star Trek", "Adventure Sci-Fi", "wonder", "adventure"],
  ["The Matrix", "Action Sci-Fi", "wonder", "adventure"],
  ["Inception", "Action Adventure Sci-Fi Thriller", "puzzle", "wonder"],
  ["Severance", "Drama Mystery Sci-Fi Thriller", "puzzle", "suspense"],
  ["Dark", "Mystery Sci-Fi Thriller", "puzzle", "wonder"],
  ["Stranger Things", "Drama Fantasy Horror Mystery Sci-Fi", "dread", "wonder"],
  ["Alien", "Horror Sci-Fi", "dread", "suspense"],
  ["The Last of Us", "Action Adventure Drama Horror", "dread", "drama"],
  ["Get Out", "Horror Mystery Thriller", "dread", "suspense"],
  ["Hereditary", "Horror Drama", "dread"],
  ["The Conjuring", "Horror", "dread"],
  ["The Shining", "Horror Drama", "dread"],
  ["Shaun of the Dead", "Comedy Horror", "wit", "dread"],
  ["What We Do in the Shadows", "Comedy Fantasy Horror", "wit", "dread"],
  ["The Dark Knight", "Action Crime Drama Thriller", "suspense", "adventure"],
  ["Die Hard", "Action Thriller", "adventure", "suspense"],
  ["Speed", "Action Adventure Thriller", "suspense", "adventure"],
  ["Raiders of the Lost Ark", "Action Adventure", "adventure"],
  ["Mad Max Fury Road", "Action Adventure Sci-Fi", "adventure"],
  ["Rear Window", "Mystery Thriller", "puzzle", "suspense"],
  ["The Game", "Mystery Thriller", "puzzle", "suspense"],
  ["Panic Room", "Thriller", "suspense"],
  ["Planet Earth", "Documentary Family", "discovery"],
  ["Free Solo", "Documentary Adventure Sport", "discovery", "suspense"],
  ["The Last Dance", "Documentary Biography Sport", "discovery"],
  ["The Beatles Get Back", "Documentary Music", "discovery"],
  ["Cosmos", "Documentary", "discovery"],
];

const books: Example[] = [
  ["Project Hail Mary", "Andy Weir", "wonder", "puzzle"],
  ["The Martian", "Andy Weir", "wonder", "adventure"],
  ["Artemis", "Andy Weir", "wonder", "suspense"],
  ["Pride and Prejudice", "Jane Austen", "romance", "wit"],
  ["Persuasion", "Jane Austen", "romance", "drama"],
  ["Sense and Sensibility", "Jane Austen", "romance", "drama"],
  ["The Hunger Games", "Suzanne Collins", "adventure", "suspense"],
  ["Atomic Habits", "James Clear", "discovery"],
  ["Dune", "Frank Herbert", "wonder", "adventure"],
  ["Fourth Wing", "Rebecca Yarros", "romance", "wonder"],
  ["1984", "George Orwell", "suspense", "dread"],
  ["Educated", "Tara Westover", "discovery", "drama"],
  ["Gone Girl", "Gillian Flynn", "puzzle", "suspense"],
  ["Sharp Objects", "Gillian Flynn", "puzzle", "dread"],
  ["The Hobbit", "J.R.R. Tolkien", "wonder", "adventure"],
  ["The Lord of the Rings", "J.R.R. Tolkien", "wonder", "adventure"],
  ["The Silmarillion", "J.R.R. Tolkien", "wonder"],
  ["To Kill a Mockingbird", "Harper Lee", "drama"],
  ["A Court of Thorns and Roses", "Sarah J. Maas", "wonder", "romance"],
  ["The Great Gatsby", "F. Scott Fitzgerald", "drama", "romance"],
  ["Becoming", "Michelle Obama", "discovery"],
  ["The Midnight Library", "Matt Haig", "wonder", "drama"],
  ["Harry Potter and the Philosopher's Stone", "J.K. Rowling", "wonder", "adventure"],
  ["Beloved", "Toni Morrison", "drama", "dread"],
  ["The Silent Patient", "Alex Michaelides", "puzzle", "suspense"],
  ["Just Mercy", "Bryan Stevenson", "discovery", "drama"],
  ["The Alchemist", "Paulo Coelho", "adventure", "wonder"],
  ["Red, White & Royal Blue", "Casey McQuiston", "romance", "wit"],
  ["One Hundred Years of Solitude", "Gabriel García Márquez", "wonder", "drama"],
  ["The Catcher in the Rye", "J.D. Salinger", "drama"],
  ["Everything I Never Told You", "Celeste Ng", "drama", "puzzle"],
  ["The Da Vinci Code", "Dan Brown", "puzzle", "adventure"],
  ["Where the Crawdads Sing", "Delia Owens", "puzzle", "romance"],
  ["Turtles All the Way Down", "John Green", "drama", "romance"],
  ["The Body Keeps the Score", "Bessel van der Kolk", "discovery"],
  ["Murder on the Orient Express", "Agatha Christie", "puzzle"],
  ["The Murder of Roger Ackroyd", "Agatha Christie", "puzzle"],
  ["And Then There Were None", "Agatha Christie", "puzzle", "suspense"],
  ["It", "Stephen King", "dread"],
  ["The Shining", "Stephen King", "dread", "suspense"],
  ["Carrie", "Stephen King", "dread"],
  ["The Green Mile", "Stephen King", "drama"],
];

function genreKey(value: string) {
  return bookWords(value).replace(/^(sci fi|science fiction)$/, "scifi");
}

// Fit inverse document frequencies once. A shared unusual genre like
// documentary carries more information than a common one like drama.
const training = screen.map(([title, genres, ...labels]) => ({
  title: bookWords(title), genres: genres.split(" ").map(genreKey), labels,
}));
const frequencies = new Map<string, number>();
for (const row of training) {
  for (const genre of row.genres) frequencies.set(genre, (frequencies.get(genre) ?? 0) + 1);
}
const weights = new Map([...frequencies].map(([genre, count]) =>
  [genre, Math.log((training.length + 1) / (count + 1))]));
const weight = (genre: string) => weights.get(genre) ?? 0;
const norm = (values: string[]) => Math.sqrt(values.reduce((sum, g) => sum + weight(g), 0));
const catalog = training.map(row => ({ ...row, norm: norm(row.genres) }));

function authorKey(value: string) {
  return bookWords(value.replace(/^([^,]+),\s+([^,]+)$/, "$2 $1")).replaceAll(" ", "");
}
const library = books.map(([title, author, ...labels]) => ({
  key: bookKey({ title, author }), author: authorKey(author), labels,
}));

type Neighbor = { similarity: number; labels: (Tone | undefined)[] };

// Distance-weighted multi-label nearest neighbors. Include all equal-distance
// peers at the cutoff so training row order never breaks a tie.
function predict(matches: Neighbor[], confidence: number): Tone[] {
  matches.sort((a, b) => b.similarity - a.similarity);
  const cutoff = Math.max(matches[6]?.similarity ?? 0, (matches[0]?.similarity ?? 0) * 0.6);
  const votes = new Map<Tone, number>();
  let total = 0;
  for (const { similarity, labels } of matches) {
    if (similarity < cutoff) break;
    const points = similarity ** 4;
    total += points;
    for (const label of labels) if (label) votes.set(label, (votes.get(label) ?? 0) + points);
  }
  return [...votes].filter(([, score]) => score >= total * confidence)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 2).map(([tag]) => tag);
}

export function localTasteTags(item: ScreenTitle): Tone[] {
  if (item.author || isBookId(item.id)) {
    // Avoid classifying a stranger's book from shared title words. For an
    // unseen work, require a unanimous label across at least three by the author.
    const author = authorKey(item.author ?? "");
    const peers = library.filter(row => row.author === author);
    const key = bookKey({ title: item.title, author });
    const exact = peers.find(row => row.key === key);
    if (!exact && peers.length < 3) return [];
    return predict((exact ? [exact] : peers).map(row => ({ ...row, similarity: 1 })), 1);
  }
  const genres = new Set(item.genres.map(genreKey));
  const known = [...genres].filter(g => weights.has(g));
  if (!known.length || known.length * 2 < genres.size) return [];
  const size = norm(known);
  const title = bookWords(item.title.split(" · Season ")[0]);
  const matches: Neighbor[] = [];
  for (const row of catalog) {
    const dot = row.genres.reduce((sum, g) => sum + (genres.has(g) ? weight(g) : 0), 0);
    if (!dot) continue;
    const similarity = row.title === title ? 2 : dot / (size * row.norm);
    if (similarity >= 0.35) matches.push({ similarity, labels: row.labels });
  }
  return predict(matches, 0.45);
}
