import assert from "node:assert/strict";
import { test } from "node:test";
import { overallUnlock, tasteCardHint, tasteReadiness } from "@/lib/friends/overall-unlock";

function artists(...counts: number[]) {
  return counts.map((count, i) => ({
    key: `a:${i + 1}` as const, label: `Artist ${i + 1}`, count,
  }));
}

const screens = { movies: 10, shows: 10 };
const complete = artists(10, 10, 10, 10, 10);

test("readiness counts partial steps without pooling artists or counting a completed category twice", () => {
  const counts = { movies: 40, shows: 55, books: 42 };
  const lists = artists(222, 11, 6, 42, 5, 21);
  assert.equal(tasteReadiness({ artists: [], counts: { movies: 0, shows: 0 } }), 0);
  assert.equal(tasteReadiness({ counts, artists: [...lists, lists[0], { key: "all", label: "All", count: 99 }] }), 94);
  for (const [index, expected] of [94, 96, 97, 99, 100].entries()) {
    lists[2].count = 6 + index;
    assert.equal(tasteReadiness({ artists: lists, counts }), expected);
    assert.equal(overallUnlock({ artists: lists, counts }).unlocked, expected === 100);
  }
  assert.equal(tasteReadiness({ artists: complete, counts: { movies: 500, shows: 0 } }), 86);
});

test("the teaser names the remaining songs for a fifth artist, ignoring completed goals", () => {
  const lists = artists(25, 20, 15, 10, 6);
  lists[4].label = "Muse";
  const hint = () => tasteCardHint(overallUnlock({ artists: lists, counts: { movies: 11, shows: 20 } }));
  assert.equal(hint(), "Rank 4 more songs by Muse to unlock your taste card.");
  lists[4].count = 9;
  assert.equal(hint(), "Rank 1 more song by Muse to unlock your taste card.");
  lists[4].count = 10;
  assert.match(hint(), /card is ready/);
});

test("teasers reflect each unfinished category and explain the per-artist minimum", () => {
  const hint = (counts: typeof screens, lists = complete) => tasteCardHint(overallUnlock({ artists: lists, counts }));
  assert.equal(hint({ movies: 9, shows: 7 }), "Rank 1 more movie and 3 more TV shows to unlock your taste card.");
  assert.equal(hint({ movies: 10, shows: 9 }), "Rank 1 more TV show to unlock your taste card.");
  assert.equal(hint({ movies: 0, shows: 0 }, []),
    "Rank 5 artists (10 songs each), 10 movies, and 10 TV shows to unlock your taste card.");
  assert.equal(hint(screens, artists(10, 10, 10, 10)), "Rank 10 songs by 1 more artist to unlock your taste card.");
});

test("a new profile starts with the full three goals and no artist suggestion", () => {
  assert.deepEqual(overallUnlock({ artists: [], counts: { movies: 0, shows: 0 } }), {
    unlocked: false, artistsLeft: 5, moviesLeft: 10, showsLeft: 10, nextArtist: null,
  });
});

test("the fifth artist's tenth song unlocks the card without any books", () => {
  const lists = artists(100, 10, 10, 10, 9);
  const before = overallUnlock({ artists: lists, counts: screens });
  assert.equal(before.unlocked, false);
  assert.equal(before.artistsLeft, 1);
  assert.deepEqual(before.nextArtist, lists[4]);
  assert.deepEqual(overallUnlock({ artists: complete, counts: screens }), {
    unlocked: true, artistsLeft: 0, moviesLeft: 0, showsLeft: 0, nextArtist: null,
  });
});

test("partial artists do not pool songs and the nearest unfinished artist is suggested", () => {
  const lists = artists(5, 11, 9, 7, 40, 8);
  const progress = overallUnlock({ artists: lists, counts: { movies: 7, shows: 2 } });
  assert.deepEqual(progress, {
    unlocked: false, artistsLeft: 3, moviesLeft: 3, showsLeft: 8, nextArtist: lists[2],
  });
});

test("duplicate artist keys, all songs and books cannot fill a missing artist slot", () => {
  const lists = complete.slice(0, 4);
  const counts = { ...screens, books: 100 };
  const progress = overallUnlock({
    artists: [...lists, lists[0], { key: "all", label: "All songs", count: 100 }],
    counts,
  });
  assert.equal(progress.unlocked, false);
  assert.equal(progress.artistsLeft, 1);
  assert.equal(progress.nextArtist, null);
});

test("movies and shows each need ten, with no negative progress or extra artist prompts", () => {
  const lists = artists(20, 10, 10, 10, 10, 10, 9);
  for (const counts of [{ movies: 9, shows: 100 }, { movies: 100, shows: 9 }]) {
    assert.deepEqual(overallUnlock({ artists: lists, counts }), {
      unlocked: false, artistsLeft: 0, moviesLeft: counts.movies === 9 ? 1 : 0,
      showsLeft: counts.shows === 9 ? 1 : 0, nextArtist: null,
    });
  }
});
