import assert from "node:assert/strict";
import { test } from "node:test";
import { buildArtistPreview } from "@/lib/deezer";
import { fanTarget, fanType } from "@/lib/ranking/fan-type";

const eminem = { deezerArtistId: 13, name: "Eminem" };
const beatles = { deezerArtistId: 1, name: "The Beatles" };
const fike = { deezerArtistId: 13864157, name: "Dominic Fike" };
const other = { deezerArtistId: 98, name: "Another Artist" };

function songs(artist = other, titles: string[] = [], count = 20) {
  return Array.from({ length: count }, (_, i) => ({
    displayRank: i + 1,
    song: {
      title: titles[i] ?? `Song ${i + 1}`,
      primaryArtist: artist.name,
      deezerTrackId: i + 1,
      album: "Album " + (i % 4),
      releaseDate: "",
    },
  }));
}

const sample = songs().map(({ song }, i) => ({
  title: song.title, primaryArtist: song.primaryArtist, deezerId: song.deezerTrackId, popularity: 100 - i,
}));

test("unlock counts ranked songs, with a smaller target for short catalogs", () => {
  assert.equal(fanTarget(100), 20);
  assert.equal(fanTarget(0), 20);
  assert.equal(fanTarget(7), 7);
  assert.equal(fanType(other, songs(other, [], 19), []), null);
  assert.equal(fanType(other, songs(other, [], 6), sample.slice(0, 7)), null);
  assert.ok(fanType(other, songs(other, [], 7), sample.slice(0, 7)));
  assert.ok(fanType(other, songs(), []));
});

test("artist styles come from actual favorites, including remasters and punctuation variants", () => {
  const cases: [typeof eminem, string[], string][] = [
    [eminem, ["Lose Yourself", "’Till I Collapse (feat. Nate Dogg)", "Not Afraid"], "Gym junkie"],
    [eminem, ["Without Me", "Houdini", "My Name Is"], "Slim Shady loyalist"],
    [eminem, ["Stan", "When I’m Gone", "Mockingbird"], "Marshall at heart"],
    [beatles, ["Lucy in the Sky with Diamonds (Remastered 2009)", "I Am The Walrus", "Tomorrow Never Knows"], "Psychedelic explorer"],
    [beatles, ["She Loves You (Mono / Remastered)", "Love Me Do", "All My Loving"], "Beatlemania romantic"],
    [fike, ["3 Nights", "Phone Numbers", "Frisky"], "Dance floor regular"],
    [fike, ["Elliot's Song", "Dark", "Sunburn"], "Late-night confidant"],
    [fike, ["Mama’s Boy", "Superstar Sh*t", "Wurli"], "Studio experimenter"],
  ];
  for (const [artist, titles, expected] of cases) {
    const result = fanType(artist, songs(artist, titles), []);
    assert.equal(result?.type, expected);
    assert.deepEqual(result.examples.map((e) => e.title), titles);
  }
});

test("unrecognized and unrelated titles are never evidence for a style", () => {
  const ranked = songs(eminem, ["Without Me Again", "Houdini", "My Name Is"]);
  ranked[2].song.primaryArtist = "Someone else";
  ranked[15].song.title = "Without Me";
  assert.equal(fanType(eminem, ranked, [])?.type, "Album explorer");
  ranked[2].song.primaryArtist = "Eminem";
  assert.equal(fanType({ ...eminem, deezerArtistId: 1234 }, ranked, [])?.type, "Album explorer");
});

test("balanced fans keep examples from multiple sounds with equal weight for ties", () => {
  const ranked = songs(eminem, ["Not Afraid", "Stan", "Without Me", "Mockingbird", "My Name Is", "Venom"]);
  ranked[1].displayRank = 1;
  const result = fanType(eminem, ranked, []);
  assert.equal(result?.type, "Balanced fan");
  assert.deepEqual(result.examples.map((e) => e.rank), [1, 1, 3]);
  assert.equal(new Set(result.examples.map((e) => e.label)).size, 3);
});

test("Deezer popularity comparisons use verified sample matches and avoid breaking ties", () => {
  const picks = songs();
  const reversed = [...picks].reverse().map(({ song }, i) => ({ displayRank: i + 1, song }));
  const result = fanType(other, reversed, sample);
  assert.equal(result?.type, "Deep-cut hunter");
  assert.deepEqual(result.examples.map((e) => [e.title, e.rank]), [["Song 20", 1], ["Song 1", 20]]);
  assert.match(result.description, /Deezer’s 20-song sample/);
  assert.equal(fanType(other, picks, sample)?.type, "Hit seeker");
  for (const pick of reversed) pick.displayRank = 1;
  assert.notEqual(fanType(other, reversed, sample)?.type, "Deep-cut hunter");
});

test("missing scores and absent tracks do not imply low popularity", () => {
  const picks = songs();
  for (const { song } of picks) {
    song.deezerTrackId += 100;
    song.primaryArtist = "Different";
  }
  assert.equal(fanType(other, picks, sample)?.popularity, undefined);
  assert.equal(fanType(other, picks, sample)?.type, "Album explorer");
  assert.equal(fanType(other, songs(), sample.map((t) => ({ ...t, popularity: 0 })))?.type, "Album explorer");
  assert.equal(fanType(other, songs(), sample.map((t) => ({ ...t, popularity: 1 })))?.type, "Album explorer");
});

test("artist-specific insights can include a distinct popularity observation", () => {
  const ranked = songs(fike, ["Mama’s Boy", "Wurli", "Superstar Sh*t"]);
  const scores = ranked.map(({ song }, i) => ({ ...song, deezerId: i + 100, popularity: i + 1 }));
  const result = fanType(fike, ranked, scores);
  assert.equal(result?.type, "Studio experimenter");
  assert.match(result.popularity ?? "", /Mama’s Boy/);
  assert.match(result.popularity ?? "", /Song 20/);
});

test("general insights pick up album concentration and era preference without a catalog", () => {
  const ranked = songs();
  for (const pick of ranked.slice(0, 5)) pick.song.album = "First Record";
  assert.equal(fanType(other, ranked, [])?.type, "Album loyalist");
  const byYear = songs();
  byYear.forEach(({ song }, i) => { song.releaseDate = `${2000 + i}-01-01`; });
  assert.equal(fanType(other, byYear, [])?.type, "Old soul");
  byYear.forEach(({ song }, i) => { song.releaseDate = `${2020 - i}-01-01`; });
  assert.equal(fanType(other, byYear, [])?.type, "New era fan");
});

test("the fan-type sample can use the full response while public previews stay compact", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: songs(other, [], 50).map(({ song }, i) => ({
    artist: { id: other.deezerArtistId, name: other.name }, id: song.deezerTrackId, title: song.title, rank: i,
  })) }));
  assert.equal((await buildArtistPreview(other.deezerArtistId)).length, 25);
  assert.equal((await buildArtistPreview(other.deezerArtistId, 100)).length, 50);
});
