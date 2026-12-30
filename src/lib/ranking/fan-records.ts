import "server-only";
import { canonicalAlbumName, isCompilationAlbum } from "@/lib/album";
import { songKey } from "@/lib/deezer";

// For fan analysis only. A digital reissue date can be decades later than the
// recording. The curated catalog also has tracks with no song-level date.
const records: Record<number, Record<string, number>> = {
  13: {
    "Infinite": 1996, "The Slim Shady LP": 1999, "The Marshall Mathers LP": 2000,
    "Devil's Night": 2001, "The Eminem Show": 2002, "8 Mile": 2002, "D-12 World": 2004,
    "Encore": 2004, "Relapse": 2009, "Relapse: Refill": 2009, "Recovery": 2010,
    "Hell: The Sequel": 2011, "The Marshall Mathers LP 2": 2013, "ShadyXV": 2014,
    "Revival": 2017, "Kamikaze": 2018, "Music To Be Murdered By": 2020,
    "Music To Be Murdered By - Side B": 2020, "The Death of Slim Shady": 2024,
  },
  1: {
    "Please Please Me": 1963, "With The Beatles": 1963, "A Hard Day's Night": 1964,
    "Beatles For Sale": 1964, "Help!": 1965, "Rubber Soul": 1965, "Revolver": 1966,
    "Sgt. Pepper's Lonely Hearts Club Band": 1967, "Magical Mystery Tour": 1967,
    "The Beatles": 1968, "Yellow Submarine": 1969, "Abbey Road": 1969, "Let It Be": 1970,
  },
  13864157: {
    "Don't Forget About Me, Demos": 2018, "What Could Possibly Go Wrong": 2020,
    "Sunburn": 2023, "14 minutes": 2024,
  },
};

function albumKey(title: string) {
  return title.toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]/gu, "");
}

export function recordingInfo(artistId: number, song: { title: string; album: string | null; releaseDate: string | null }) {
  const album = canonicalAlbumName(song.album ?? "")
    .replace(/\s*[(\[][^)\]]*(?:remaster|mono|stereo|expanded edition|white album|music from and inspired)[^)\]]*[)\]]/gi, "")
    .replace(/\s+-\s+(?:remaster|expanded edition).*$/i, "").trim();
  const known = records[artistId];
  const key = albumKey(album);
  const original = known && Object.keys(known).find(name => albumKey(name) === key);
  const release = Number(song.releaseDate?.slice(0, 4));
  const reissue = /remaster|anniversary|expanded edition/i.test(song.title + " " + song.album);
  const compilation = isCompilationAlbum("", album) || (artistId === 1 && /^(1|past masters|196[27].*19\d\d)$/i.test(album));
  // The expanded LP2 collects material from the original album cycle,
  // including the previously exclusive bonus track.
  const lp2 = artistId === 13 && original === "The Marshall Mathers LP 2";
  const recorded = original && (!/expanded edition/i.test(song.album ?? "") || lp2) ? known[original] : null;
  const year = recorded ?? (!reissue && !compilation && release >= 1900 && release <= new Date().getFullYear()
    && !(artistId === 1 && release > 1970 && songKey(song.title) !== "now and then") ? release : null);
  return { album: compilation ? null : (original || album || null), year };
}

// Trim catalog annotations just for display. Preserve meaningful song
// subtitles, remixes and guest credits.
export function displayTitle(title: string) {
  return title.replace(/\s*[(\[][^)\]]*remaster[^)\]]*[)\]]/gi, "")
    .replace(/\s+-\s+(?:\d{4} )?remaster(?:ed)?(?: \d{4})?$/i, "")
    .replace(/\s+\(From "[^"]+".*\)$/i, "").trim() || title;
}
