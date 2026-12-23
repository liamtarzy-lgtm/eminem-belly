import { appleMusicEnabled } from "@/lib/apple/developer";
import type { schema } from "@/db";
import { AppleMusicButton } from "./AppleMusicButton";

export function PlaylistButton({ accountId, songs, name, saved = false }: {
  accountId: string;
  songs: { song: typeof schema.songs.$inferSelect }[];
  name: string;
  saved?: boolean;
}) {
  if (!appleMusicEnabled() || !songs.length) return null;
  const source = {
    name, saved,
    songs: songs.map(({ song }) => ({
      title: song.title, artist: song.primaryArtist, album: song.album,
      appleId: song.appleMusicTrackId, deezerId: song.deezerTrackId, durationMs: song.durationMs,
    })),
  };
  return <AppleMusicButton key={accountId} accountId={accountId} source={source} />;
}
