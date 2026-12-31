import type { Song } from "@/lib/ranking/actions";

type Track = Pick<Song, "title" | "primaryArtist" | "appleMusicTrackId">;

export function musicLinks({ title, primaryArtist, appleMusicTrackId }: Track) {
  const song = `${title} by ${primaryArtist}`;
  const query = encodeURIComponent(`${title} ${primaryArtist}`);
  const direct = appleMusicTrackId && appleMusicTrackId > 0 && Number.isSafeInteger(appleMusicTrackId);
  return [
    {
      service: "Spotify",
      href: `https://open.spotify.com/search/${query}`,
      label: `Search Spotify for ${song}`,
    },
    {
      service: "Apple Music",
      href: direct ? `https://music.apple.com/song/${appleMusicTrackId}` : `https://music.apple.com/search?term=${query}`,
      label: direct ? `Open ${song} in Apple Music` : `Search Apple Music for ${song}`,
    },
  ];
}

export function MusicLinks({ song, className = "" }: { song: Track; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-1.5 text-[11px] font-medium text-neutral-400 min-[360px]:gap-x-2.5 sm:gap-x-3 ${className}`}>
      {musicLinks(song).map(({ service, href, label }) => (
        <a key={service} href={href} target="_blank" rel="noopener noreferrer"
          aria-label={`${label} (opens in a new tab)`}
          className="inline-flex min-h-6 items-center rounded-sm underline decoration-neutral-600 underline-offset-2 hover:text-foreground focus-visible:outline-(--accent-soft)">
          {service}
        </a>
      ))}
    </div>
  );
}
