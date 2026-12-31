import assert from "node:assert/strict";
import { test } from "node:test";
import { artistPresentation, musicCard } from "@/lib/ranking/music-card";
import { fanType } from "@/lib/ranking/fan-type";
import type { Picked } from "@/lib/ranking/fan-taste";

const artist = { name: "Example", deezerArtistId: 123 };
const songs = (credits: string[], ranks: number[] = []): Picked[] => credits.map((primaryArtist, i) => ({
  displayRank: ranks[i] ?? i + 1,
  song: {
    title: "Song " + (i + 1), primaryArtist, album: null, releaseDate: null, deezerTrackId: i + 1,
    artUrl: "https://cdn-images.dzcdn.net/images/cover/" + i + "/250x250.jpg",
  },
}));

test("music cards require five placements, with one sample per lead artist on all songs", () => {
  const ranked = songs(["A", "a", " B ", "Ｃ", "c", "D", "E", "F"]);
  assert.equal(musicCard(ranked.slice(0, 4)), null);
  assert.equal(musicCard(ranked.slice(0, 4), artist), null);
  assert.equal(musicCard(ranked.slice(0, 5))?.picks.length, 3);
  const result = musicCard(ranked);
  assert.equal(result?.total, 8);
  assert.equal(result.label, "Music");
  assert.equal(result.assisted, false);
  assert.deepEqual(result.picks.map(pick => pick.credit), ["Song 1", "Song 3", "Song 4", "Song 6", "Song 7"]);
  assert.equal(result.picks[1].image, ranked[2].song.artUrl);
  assert.equal(result.picks[0].title, "A");
});

test("the artist row, details and share preview reflect one ranking and one fan result", () => {
  const rows = songs(Array(20).fill(artist.name));
  assert.equal(artistPresentation(rows.slice(0, 4), artist, null), null);
  const early = artistPresentation(rows.slice(0, 5), artist, null);
  assert.ok(early?.card);
  assert.equal(early.result.type, early.card.type);
  assert.equal(early.result.examples[0].display, early.card.picks[0].title);
  const fan = fanType(artist, rows, []);
  assert.ok(fan);
  const fresh = artistPresentation(rows, artist, { ...fan, assisted: true, type: "Harmony lover" });
  assert.ok(fresh?.card);
  assert.equal(fresh.card.type, fresh.result.type);
  assert.equal(fresh.card.type, "Harmony lover");
  assert.equal(fresh.card.assisted, true);
  assert.equal(fresh.card.total, 20);
});

test("an illustrated tie may represent its artist, without promoting a lower-ranked song", () => {
  const ranked = songs(["A", "A", "B", "C", "B", "D"], [1, 1, 1, 4, 5, 6]);
  ranked[0].song.artUrl = ranked[2].song.artUrl = null;
  const result = musicCard(ranked);
  assert.equal(result?.type, "Joint headliners");
  assert.match(result.description, /A and B/);
  assert.equal(result.picks[0].credit, "Song 2");
  assert.deepEqual(result.picks[1], { title: "B", credit: "Song 3", image: null });
});

test("the full tie at fifth counts toward artist concentration and album evidence", () => {
  const ranked = songs(["A", "B", "C", "A", "A", "D"], [1, 2, 3, 4, 5, 5]);
  assert.equal(musicCard(ranked.slice(0, 5))?.type, "Artist loyalist");
  const result = musicCard(ranked);
  assert.equal(result?.type, "Playlist curator");
  assert.match(result.description, /top 6 between 4 artists/);
  for (const [index, row] of ranked.entries()) {
    row.song.album = index < 4 ? "An album (Deluxe)" : "Other";
    row.song.primaryArtist = artist.name;
  }
  const album = musicCard(ranked, artist);
  assert.equal(album?.label, "Example");
  assert.equal(album.type, "Album loyalist");
  assert.match(album.description, /4 songs from “An album” for your top 6/);
  assert.equal(album.picks.length, 5);
  assert.deepEqual(album.picks[0], { title: "Song 1", credit: artist.name, image: ranked[0].song.artUrl });
});

test("existing artist fan types and cached classification use the same top picks", () => {
  const rows = songs(Array(20).fill(artist.name));
  const fan = fanType(artist, rows, [], {
    model: "example",
    tracks: rows.map(({ song }, i) => ({ id: i + 1, title: song.title, credit: artist.name })),
    groups: [
      { type: "Harmony lover", trait: "layered harmonies", detail: "Multiple voices carry the melody.", songs: [1, 2, 3, 4, 5] },
      { type: "Solo singer", trait: "a single voice", detail: "A single voice carries the melody.", songs: [6, 7, 8, 9, 10, 11, 12, 13] },
    ],
  });
  const card = musicCard(rows, artist, fan);
  assert.equal(card?.type, "Harmony lover");
  assert.equal(card.assisted, true);
  assert.match(card.description, /5 of your top 7 feature layered harmonies/);
  assert.equal(card.picks[0].title, "Song 1");
  assert.equal(musicCard(rows, undefined, fan)?.assisted, false);
});

test("fallback captions are short and avoid naming a single winner in a tie", () => {
  const rows = songs(["A".repeat(155), "B", "C", "D", "E"], [1, 1, 3, 4, 5]);
  const card = musicCard(rows);
  assert.ok(card && card.description.length <= 120 && card.type.length <= 28);
  assert.equal(card.description, "You gave 2 songs the top spot on your list.");
  rows[1].displayRank = 2;
  const description = "You favor vocal harmonies. " + "A long second sentence ".repeat(8) + ".";
  assert.equal(musicCard(rows, artist, { type: "Harmony lover", description })?.description, "You favor vocal harmonies.");
});

test("a small artist list only claims an era spread with complete dates", () => {
  const rows = songs(Array(5).fill(artist.name));
  [1982, 1995, 1999, 2007, 2003].forEach((year, i) => { rows[i].song.releaseDate = String(year); });
  assert.equal(musicCard(rows, artist)?.type, "Era explorer");
  rows[0].song.album = "Greatest Hits";
  assert.equal(musicCard(rows, artist)?.type, "Personal curator");
  assert.equal(musicCard(rows, artist)?.assisted, false);
});
