import Link from "next/link";
import { appleMusicEnabled } from "@/lib/apple/developer";
import { spotifyConfig, spotifyPath } from "@/lib/spotify/connection";
import type { ListKey } from "@/lib/lists";
import type { schema } from "@/db";
import { AppleMusicButton } from "./AppleMusicButton";
import { ExportToMusic } from "./ExportToMusic";

export function PlaylistButton({ accountId, songs, name, saved = false, listKey }: {
  accountId: string;
  listKey?: ListKey;
  songs: { song: typeof schema.songs.$inferSelect }[];
  name: string;
  saved?: boolean;
}) {
  if (!songs.length) return null;
  const spotify = listKey && spotifyConfig(accountId);
  const source = {
    name, saved,
    songs: songs.map(({ song }) => ({
      title: song.title, artist: song.primaryArtist, album: song.album,
      appleId: song.appleMusicTrackId, deezerId: song.deezerTrackId, durationMs: song.durationMs,
    })),
  };
  const items = source.songs.map(({ title, artist }) => ({ title, artist }));
  return (
    <div className="-my-2 flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-5">
      {appleMusicEnabled()
        ? <AppleMusicButton key={accountId} accountId={accountId} source={source} />
        : <ExportToMusic songs={items} destination="Apple Music" />}
      {spotify ? (
        <Link href={spotifyPath(saved ? "saved" : listKey)} prefetch={false}
          className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[13px] font-medium text-neutral-300 hover:text-foreground sm:text-sm">
          Export to Spotify
        </Link>
      ) : <ExportToMusic songs={items} destination="Spotify" />}
      {saved && <ExportToMusic songs={items} destination="Text" />}
    </div>
  );
}
