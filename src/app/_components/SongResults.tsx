import type { SearchResult } from "@/lib/ranking/actions";
import { SongImage } from "./SongImage";
import { PlayPreview } from "./PlayPreview";

export function SongResults({ songs, onPick, disabled, artistName }: {
  songs: SearchResult[];
  onPick: (song: SearchResult) => void;
  disabled?: boolean;
  artistName?: string;
}) {
  return songs.map((song) => (
    <div
      key={song.key}
      className="flex w-full items-center gap-3 border-b border-(--border) px-3 py-2 last:border-b-0 hover:bg-(--surface-2)"
    >
      {/* Cover + play: separate from the pick button (no nested buttons). */}
      <div className="relative shrink-0">
        <SongImage song={song} size="sm" />
        {song.hasPreview && (
          <PlayPreview
            songId={song.songId ?? undefined}
            deezerId={song.songId === null ? (song.deezerId ?? undefined) : undefined}
            hasPreview={song.hasPreview}
            title={song.title}
            artist={song.primaryArtist}
            size="sm"
            className="absolute inset-0 m-auto"
          />
        )}
        {song.rank !== null && (
          <span className="pointer-events-none absolute -left-1.5 -top-1.5 rounded-full bg-(--accent) px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none text-white shadow">
            #{song.rank}
          </span>
        )}
      </div>
      <button
        type="button"
        disabled={disabled}
        aria-label={song.rank !== null ? `Re-rank ${song.title}, currently #${song.rank}` :
          song.ranked ? `Re-rank ${song.title}` : `Rank ${song.title}`}
        onClick={() => onPick(song)}
        className="flex min-w-0 flex-1 items-center gap-3 cursor-pointer text-left disabled:opacity-50"
      >
        <div className="flex-1 min-w-0">
          <div className="truncate font-medium">{song.title}</div>
          <div className="truncate text-sm text-(--muted)">
            {song.primaryArtist}
            {song.isFeature && (artistName ? ` · with ${artistName}` : " · feature")}
            {song.album && (
              <span className="text-(--muted)/70"> · {song.album}</span>
            )}
          </div>
        </div>
        {song.rank !== null || song.ranked ? (
          <span className="flex shrink-0 flex-col items-end leading-tight">
            <span className="text-xs font-semibold tabular-nums text-foreground">
              {song.rank !== null ? `ranked #${song.rank}` : "ranked"}
            </span>
            <span className="text-[11px] text-(--accent-soft)">re-rank ↺</span>
          </span>
        ) : (
          <span className="shrink-0 text-xs font-semibold text-(--accent-soft)">Rank it</span>
        )}
      </button>
    </div>
  ));
}
