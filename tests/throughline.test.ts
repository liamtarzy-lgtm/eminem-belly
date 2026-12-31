import { test } from "node:test";
import assert from "node:assert/strict";
import { throughline, type TastePick } from "@/lib/friends/throughline";

function pick(kind: TastePick["kind"], title: string, override: Partial<TastePick> = {}): TastePick {
  return { kind, title, id: title, credit: "", image: null, year: null, genres: [], rank: 1, weight: 5, ...override };
}
const performer = pick("songs", "Baby", { credit: "Eminem", artistImage: "portrait", traits: ["intricate wordplay"] });
const show = pick("shows", "Breaking Bad", { id: "tt0903747", genres: ["Crime", "Drama", "Thriller"] });
const film = pick("movies", "Fight Club", { id: "tt0137523", genres: ["Drama"] });

test("three independent alter egos connect across media, with no claim about a particular song", () => {
  const card = throughline([performer, film, show, pick("books", "Unrelated")])!;
  assert.equal(card.type, "Behind the Mask");
  assert.match(card.description, /Slim Shady.*Heisenberg.*Tyler Durden/);
  assert.deepEqual(card.picks.map(p => p.title), ["Eminem", "Breaking Bad", "Fight Club"]);
  assert.equal(card.picks[0].credit, "Baby");
  assert.equal(card.picks[0].image, "portrait");
  assert.equal(card.assisted, false);
  assert.equal(throughline([performer, film])?.type, card.type);
  assert.equal(throughline([show, pick("books", "The Great Gatsby", {credit:"F. Scott Fitzgerald"})])?.type, card.type);
});

test("a different set of leading works finds a different connection with a specific example per medium", () => {
  const film = pick("movies", "Pulp Fiction", { id: "tt0110912", genres: ["Crime", "Drama"] });
  const card = throughline([performer, show, film])!;
  assert.equal(card.type, "The Second Look");
  assert.match(card.description, /double meaning.*flash-forward.*jump in time/);
  assert.equal(card.picks.length, 3);
  assert.equal(new Set(card.picks.map(p => p.reason)).size, 3);
});

test("music volume alone cannot create a connection, crowd out other categories or unlock the card", () => {
  const music = Array.from({ length: 25 }, (_, n) => pick("songs", String(n), { traits: ["dark humor"] }));
  assert.equal(throughline(music), null);
  const trilogy = [pick("movies", "Film", { genres: ["Sci-Fi"] }), pick("shows", "TV", { genres: ["Fantasy"] }),
    pick("books", "Dune", {credit:"Frank Herbert"})];
  const card = throughline([...music, ...trilogy])!;
  assert.equal(card.type, "Reality Bender");
  assert.equal(card.picks.length, 3);
  assert.ok(!card.picks.some(p => p.kind === "songs"));
});

test("long-tail picks can use shared catalog tags, rank changes and ties without exposing raw labels", () => {
  const picks = [pick("songs", "A", {traits:["romantic ballads"]}), pick("songs", "B", {traits:["rapid-fire vocals"]}),
    pick("movies", "C", {traits:["romance"], assisted:true}), pick("movies", "D", {genres:["Action"]})];
  const score = (favorite: boolean) => picks.map((p,i) => ({...p, ...((i % 2 === 0) === favorite ? {} : { weight:1,rank:5 })}));
  const first = throughline(score(true))!;
  assert.equal(first.type, "The Slow Burn");
  assert.equal(first.assisted, true);
  assert.doesNotMatch(JSON.stringify(first), /romantic ballads/);
  assert.equal(throughline(score(false))?.type, "Full Throttle");
  assert.deepEqual(throughline(picks), throughline(picks.slice().reverse()));
});

test("pairings and release dates need real support and missing signals do not imply a theme", () => {
  const a = pick("movies", "A", {year: 1997});
  const b = pick("books", "B", {year: 1996});
  assert.equal(throughline([a,b])?.type, "The 1990s Connection");
  assert.equal(throughline([a,{ ...b,year:null }])?.type, "In Good Company");
  assert.equal(throughline([a,{ ...b,rank:6 }]),null);
  assert.equal(throughline([{...a,genres:["Comedy"]}, {...b,genres:["Horror"]}])?.type, "Nervous Laughter");
  assert.equal(throughline([{...a,genres:["Comedy","Horror"]}, {...b,year:null}])?.type, "In Good Company");
});
