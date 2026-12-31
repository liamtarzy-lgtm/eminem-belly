import assert from "node:assert/strict";
import { test } from "node:test";
import { tasteClues } from "@/lib/friends/taste-clues";
import { throughline, type TastePick } from "@/lib/friends/throughline";

function pick(kind: TastePick["kind"], title: string, overrides: Partial<TastePick> = {}): TastePick {
  return { kind, title, id: title, credit: "", image: null, year: null, genres: [], rank: 1, weight: 5, ...overrides };
}

const song = pick("songs", "Baby", { credit: "Eminem", artistImage: "portrait", traits: ["wordplay"] });
const show = pick("shows", "Breaking Bad", { id: "tt0903747" });
const film = pick("movies", "Fight Club", { id: "tt0137523" });
const picks = [song, show, film];

test("clues follow the winning examples and reveal only the earned words", () => {
  const card = throughline(picks)!;
  for (const [percent, fragment] of [
    [29, null], [30, null], [59, null], [60, "You’re drawn to people…"], [79, "You’re drawn to people…"],
    [80, "You’re drawn to people who invent…"], [94, "You’re drawn to people who invent…"],
    [95, "You’re drawn to people who invent a second…"],
  ] as const) {
    const preview = tasteClues(picks, percent);
    assert.deepEqual(preview.picks, card.picks.map(({ kind, title, image }) => ({ kind, title, image })));
    assert.equal(preview.hint, percent < 30 ? null : percent < 60 ? "What makes Eminem stand out?" :
      "What connects Eminem and Breaking Bad?");
    assert.equal(preview.fragment, fragment);
    assert.doesNotMatch(JSON.stringify(preview), /Behind the Mask|Tyler Durden|Heisenberg|Baby|wordplay|tt0903747/);
  }
});

test("new ranking evidence changes the clue and art, even with the same artist and show", () => {
  const newPicks = [song, show, pick("movies", "Pulp Fiction", { id: "tt0110912" })];
  const preview = tasteClues(newPicks, 80);
  assert.equal(preview.fragment, "You notice the detail that changes…");
  assert.equal(preview.picks[0].title, "Baby");
  assert.equal(preview.picks[0].image, null);
  assert.deepEqual(tasteClues(newPicks.slice().reverse(), 80), preview);
});

test("sparse or unsupported data does not imply an overlap", () => {
  assert.deepEqual(tasteClues([], 90), { picks: [], hint: null, fragment: null });
  const solo = tasteClues([song, { ...show, rank: 6 }, { ...film, weight: 0 }], 80);
  assert.equal(solo.picks.length, 1);
  assert.equal(solo.fragment, null);
  const neutral = tasteClues([pick("books", "A"), pick("movies", "B")], 95);
  assert.equal(neutral.fragment, null);
  assert.doesNotMatch(neutral.hint!, /connect/);
});

test("pairings and shared decades get distinct clues without giving away the answer", () => {
  const a = pick("movies", "A", { year: 1997 });
  const b = pick("books", "B", { year: 1996 });
  const era = tasteClues([a, b], 95);
  assert.equal(era.fragment, "Look at when these favorites first came out…");
  assert.doesNotMatch(JSON.stringify(era), /199/);
  const pair = tasteClues([{ ...a, genres: ["Comedy"] }, { ...b, genres: ["Horror"] }], 95);
  assert.equal(pair.fragment, "You like the split second before a laugh or a scream…");
  const long = tasteClues([a, { ...b, title: "An unusually long title ".repeat(6) }], 80);
  assert.equal(long.hint, "What connects these favorites?");
});
