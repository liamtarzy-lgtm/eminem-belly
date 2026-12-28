import { withDisplayRanks, type RankedSong } from "@/lib/ranking/queries";
import { SongImage } from "./SongImage";
import { PlayPreview } from "./PlayPreview";
import { TierGrid } from "./TierGrid";

export function TierList({ items }: { items: RankedSong[] }) {
  return (
    <TierGrid
      items={withDisplayRanks(items)}
      label="songs"
      displayRank={(item) => item.displayRank}
      renderItem={({ song }) => (
        <div
          key={song.id}
          className="group relative flex w-[64px] flex-col items-center sm:w-[80px]"
          title={`${song.title} — ${song.primaryArtist}`}
        >
          <div className="relative">
            <SongImage song={song} size="sm" />
            <PlayPreview
              key={`play-${song.id}`}
              songId={song.id}
              hasPreview={!!(song.previewUrl || song.deezerTrackId)}
              title={song.title}
              artist={song.primaryArtist}
              size="sm"
              className="absolute inset-0 m-auto opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
            />
          </div>
          <div className="mt-1 line-clamp-2 text-center text-[10px] leading-tight text-(--muted)">
            {song.title}
          </div>
        </div>
      )}
    />
  );
}
