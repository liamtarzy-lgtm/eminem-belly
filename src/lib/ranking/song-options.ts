import type { SongOption, SongRanks } from "./catalog";

// Both remote search and the local browser must re-rank the saved row
// when the provider moves a release between the solo and band credits.
export function withRanks(songs: SongOption[], ranks: SongRanks) {
  return songs.map(song => {
    const direct = ranks[song.key];
    const alias = !direct && "otherLeadIds" in song
      ? song.otherLeadIds?.find(id => ranks[`d${id}`])
      : undefined;
    const ranked = alias ? ranks[`d${alias}`] : direct;
    return {
      ...song, deezerId: alias ?? song.deezerId,
      songId: ranked?.songId ?? song.songId, rank: ranked?.rank ?? null,
      ...(ranked && ranked.rank === null ? { ranked: true } : {}),
    };
  });
}
