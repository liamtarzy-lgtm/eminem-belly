import assert from "node:assert/strict";
import { test } from "node:test";
import { localTasteTags } from "@/lib/screen/taste-local";
import type { ScreenTitle } from "@/lib/screen/types";

function video(title: string, ...genres: string[]): ScreenTitle {
  return { id: "tt9988776", title, genres, year: null, poster: null };
}

function book(title: string, author?: string): ScreenTitle {
  return { ...video(title), id: "OL12345W", author };
}

// Keep these works out of the training examples. Some also have combinations
// of genres that never occur together in the training set.
test("held-out crime dramas distinguish tension, whodunits and comedy", () => {
  assert.deepEqual(localTasteTags(video("Boardwalk Empire", "Crime", "Drama")), ["suspense", "drama"]);
  assert.deepEqual(localTasteTags(video("Luther", "Crime", "Drama", "Thriller")), ["suspense"]);
  assert.deepEqual(localTasteTags(video("Shetland", "Crime", "Drama", "Mystery")), ["puzzle"]);
  assert.deepEqual(localTasteTags(video("A Fish Called Wanda", "Comedy", "Crime")), ["puzzle", "wit"]);
  assert.deepEqual(localTasteTags(video("The Afterparty", "Comedy", "Crime", "Mystery")), ["puzzle", "wit"]);
});

test("held-out combinations across films and series", () => {
  const tags = (title: string, ...genres: string[]) => localTasteTags(video(title, ...genres));
  assert.deepEqual(tags("Event Horizon", "Horror", "Thriller", "Sci-Fi"), ["dread", "suspense"]);
  assert.deepEqual(tags("Merlin", "Action", "Adventure", "Fantasy"), ["adventure", "wonder"]);
  assert.deepEqual(tags("Jiro Dreams of Sushi", "Documentary", "Biography"), ["discovery"]);
  assert.deepEqual(tags("Pushing Daisies", "Comedy", "Crime", "Mystery", "Fantasy"), ["puzzle", "wit"]);
});

test("held-out genreless books require consistent author evidence", () => {
  assert.deepEqual(localTasteTags(book("Emma", "Jane Austen")), ["romance"]);
  assert.deepEqual(localTasteTags(book("Death on the Nile", "Agatha Christie")), ["puzzle"]);
  assert.deepEqual(localTasteTags(book("The Two Towers", "Tolkien, J. R. R.")), ["wonder"]);
  assert.deepEqual(localTasteTags(book("Cujo", "Stephen King")), []);
  assert.deepEqual(localTasteTags(book("Dark Places", "Gillian Flynn")), []);
});

test("abstains on unsupported metadata, even for titles that sound familiar", () => {
  assert.deepEqual(localTasteTags(video("Uncatalogued")), []);
  assert.deepEqual(localTasteTags(video("New Release", "Classroom", "Short", "Drama")), []);
  assert.deepEqual(localTasteTags(video("New Release", "Game-Show", "News")), []);
  assert.deepEqual(localTasteTags(book("Murder in the Haunted Castle", "An Unknown Author")), []);
  assert.deepEqual(localTasteTags(book("Gone Girl", "Another Author")), []);
  assert.deepEqual(localTasteTags(book("Gone Girl")), []);
});

test("catalog matching handles seasons, series suffixes and author initials", () => {
  assert.deepEqual(localTasteTags(video("Fargo · Season 2", "Crime", "Drama")), ["suspense", "wit"]);
  const hobbit = book("The Hobbit (Middle-earth, #1)", "Tolkien, J. R. R.");
  assert.deepEqual(localTasteTags(hobbit), ["adventure", "wonder"]);
});

test("genre order, aliases, duplicates and ranking details do not change the vote", () => {
  const film = video("Event Horizon", "Horror", "Thriller", "Sci-Fi");
  assert.deepEqual(localTasteTags({
    ...film, genres: ["Science Fiction", "Thriller", "Horror", "horror"],
    tieGroup: "tie", goodreadsRating: 1, poster: "cover", year: 1997,
  }), localTasteTags(film));
});
