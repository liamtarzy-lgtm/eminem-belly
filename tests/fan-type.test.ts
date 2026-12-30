import assert from "node:assert/strict";
import { test } from "node:test";
import { buildArtistPreview } from "@/lib/deezer";
import { displayTitle, recordingInfo } from "@/lib/ranking/fan-records";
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

test("mixed tastes name the two sounds and respect a shared first place", () => {
  const ranked = songs(eminem, ["Not Afraid", "Stan", "Without Me", "Mockingbird", "My Name Is", "Venom"]);
  ranked[1].displayRank = 1;
  const result = fanType(eminem, ranked, []);
  assert.match(result!.type, /personal stories/i);
  assert.match(result!.type, /pump-up/i);
  assert.deepEqual(result!.examples.map((e) => e.rank), [1, 1]);
  assert.equal(new Set(result!.examples.map((e) => e.label)).size, 2);
  [ranked[0], ranked[1]] = [ranked[1], ranked[0]];
  assert.equal(fanType(eminem, ranked, [])?.type, result!.type);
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

test("technical writing crosses styles and includes credited guest verses", () => {
  const ranked = songs(eminem, ["Baby", "Caterpillar", "Fuel", "Stan", "Business", "Without Me"]);
  Object.assign(ranked[1].song, { primaryArtist: "Royce da 5'9", featuredArtists: ["Eminem"] });
  const result = fanType(eminem, ranked, []);
  assert.equal(result?.type, "Rhyme technician");
  assert.match(result.description, /wordplay/);
  assert.match(result.examples[1].label!, /Guest verse/);
  Object.assign(ranked[1].song, { featuredArtists: [] });
  const withoutCredit = fanType(eminem, ranked, [])!;
  assert.ok(!withoutCredit.examples.some(e => e.title === "Caterpillar"));
  assert.doesNotMatch(withoutCredit.description, /wordplay/);
});

test("the same broad categories can yield different sounds from the actual tracks", () => {
  const cinematic = songs(beatles, ["Because", "I Am The Walrus", "Something", "Oh! Darling", "Hey Bulldog"]);
  const result = fanType(beatles, cinematic, []);
  assert.equal(result?.type, "The dramatist");
  assert.match(result.description, /dramatic arrangements/);
  const pop = songs(fike, ["White Keys", "Wurli", "Dark", "Think Fast", "Frisky"]);
  assert.match(fanType(fike, pop, [])!.description, /bittersweet melodies/);
});

test("original album dates survive expanded editions and remaster labels", () => {
  const record = (id: number, album: string) => recordingInfo(id, { album, title: "Song (Remastered 2009)", releaseDate: "2009" });
  assert.equal(record(1, "Revolver (Remastered)").year, 1966);
  assert.equal(record(1, "1").year, null);
  assert.equal(record(13, "The Marshall Mathers LP2 (Expanded Edition)").year, 2013);
  assert.equal(record(13, "Curtain Call").year, null);
  assert.equal(displayTitle("I Want You (She's So Heavy) (Remastered 2009)"), "I Want You (She's So Heavy)");
  const picks = songs(eminem, ["Groundhog Day", "Rhyme or Reason", "Evil Twin", "Bad Guy"]);
  picks.slice(0, 4).forEach(({ song }, i) => { song.album = i ? "The Marshall Mathers LP 2" : "The Marshall Mathers LP2 (Expanded Edition)"; });
  const result = fanType(eminem, picks, []);
  assert.match(result!.note!.text, /4 of your top 7.*2013/);
});

test("an era, trait or album covering the entire list does not prove a preference", () => {
  const flat = songs(other);
  flat.forEach(p => { p.song.album = "One record"; p.song.releaseDate = "2023"; });
  assert.equal(fanType(other, flat, [])?.type, "Personal curator");
  flat.forEach(p => p.displayRank = 1);
  assert.equal(fanType(other, flat, sample)?.type, "Shared crown");
  const spread = songs(other);
  spread.forEach(({ song }, i) => Object.assign(song, { durationMs: i < 7 ? 300_000 : 135_000 }));
  assert.equal(fanType(other, spread, [])?.type, "Long-form listener");
});

test("moving favorites changes the explanation even with identical catalog coverage", () => {
  const ranked = songs(eminem, ["Rap God", "Lucky You", "Evil Twin", "Mockingbird", "Stan", "Headlights"]);
  const before = fanType(eminem, ranked, [])!;
  assert.equal(before.type, "Rhyme technician");
  for (let i = 0; i < 3; i++) {
    [ranked[i].song, ranked[i + 3].song] = [ranked[i + 3].song, ranked[i].song];
  }
  const after = fanType(eminem, ranked, [])!;
  assert.equal(after.type, "Marshall at heart");
  assert.notEqual(before.description, after.description);
  assert.deepEqual(after.examples.map(e => e.rank), [1, 2, 3]);
});

test("a song outside the favorites is counted only when tied across the cutoff", () => {
  const ranked = songs(eminem, ["Groundhog Day", "Baby", "A", "B", "C", "D", "E", "Fuel"]);
  ranked[7].displayRank = 7;
  assert.match(fanType(eminem, ranked, [])!.description, /3 of your top 8/);
  ranked[7].displayRank = 8;
  assert.ok(!fanType(eminem, ranked, [])!.examples.some(e => e.title === "Fuel"));
});
