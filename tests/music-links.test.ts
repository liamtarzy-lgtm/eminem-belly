import assert from "node:assert/strict";
import { test } from "node:test";
import { musicLinks } from "@/app/_components/MusicLinks";

const song = { title: "A/B? #1", primaryArtist: "R&B + Zoë" };

test("song links use the known Apple recording and search Spotify by title and artist", () => {
  const [spotify, apple] = musicLinks({ ...song, appleMusicTrackId: 123456 });
  assert.equal(apple.href, "https://music.apple.com/song/123456");
  assert.equal(spotify.href, "https://open.spotify.com/search/A%2FB%3F%20%231%20R%26B%20%2B%20Zo%C3%AB");
});

test("a missing or invalid Apple recording falls back to a single escaped search term", () => {
  for (const appleMusicTrackId of [null, 0, -123, 1.5, NaN]) {
    const [, apple] = musicLinks({ ...song, appleMusicTrackId });
    const url = new URL(apple.href);
    assert.equal(url.origin + url.pathname, "https://music.apple.com/search");
    assert.deepEqual([...url.searchParams], [["term", "A/B? #1 R&B + Zoë"]]);
  }
});
