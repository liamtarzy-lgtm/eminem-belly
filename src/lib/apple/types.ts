export type AppleTrack = {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  isrc?: string;
  artwork?: string;
};

export type PlaylistSong = {
  title: string;
  artist: string;
  album?: string | null;
  appleId?: number | null;
  durationMs?: number | null;
};
