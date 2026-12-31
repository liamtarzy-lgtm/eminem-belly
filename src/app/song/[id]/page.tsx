import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PlayPreview } from "@/app/_components/PlayPreview";
import { SongImage } from "@/app/_components/SongImage";
import { getRankingCount, getRankingForSong } from "@/lib/ranking/queries";
import { getSongLink } from "@/lib/ranking/song-link";
import { getViewer } from "@/lib/session";
import { SongActions } from "./SongActions";

type Props = { params: Promise<{ id: string }> };

const load = cache(async (id: string) => {
  if (!/^[1-9]\d{0,15}$/.test(id)) notFound();
  const link = await getSongLink(Number(id));
  if (!link) notFound();
  return link;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { song } = await load((await params).id);
  const title = `${song.title} by ${song.primaryArtist}`;
  const description = "Where would you rank this song? Compare it with your favorites on SongRanker.";
  const images = song.artUrl?.startsWith("https://") ? [song.artUrl] : undefined;
  return {
    title, description, robots: { index: false, follow: false }, referrer: "same-origin",
    openGraph: { title, description, url: `/song/${song.id}`, images },
    twitter: { card: "summary", title, description, images },
  };
}

export default async function SongPage({ params }: Props) {
  const { id } = await params;
  const [{ song, artist }, viewer] = await Promise.all([load(id), getViewer()]);
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  const [count, withinArtist, overall] = await Promise.all([
    viewer && artist ? getRankingCount(viewer.userId, artist.key) : 0,
    viewer && artist ? getRankingForSong(viewer.userId, artist.key, song.id) : null,
    viewer ? getRankingForSong(viewer.userId, "all", song.id) : null,
  ]);

  return (
    <div className="mx-auto my-auto w-full max-w-md px-4 py-7 text-center sm:px-6 sm:py-10">
      <p className="text-sm font-semibold text-(--accent-soft)">Where would you rank this song?</p>
      <div className="relative mx-auto mt-5 w-fit">
        <SongImage song={song} size="lg" />
        <PlayPreview
          songId={song.id}
          hasPreview={!!(song.previewUrl || song.deezerTrackId)}
          title={song.title}
          artist={song.primaryArtist}
          className="absolute inset-0 m-auto"
        />
      </div>
      <h1 className="mt-5 text-2xl font-bold tracking-tight wrap-anywhere sm:text-3xl">{song.title}</h1>
      <p className="mt-1 font-medium wrap-anywhere">{song.primaryArtist}</p>
      {song.album && <p className="mt-1 text-sm wrap-anywhere text-(--muted)">{song.album}</p>}
      <SongActions
        key={`${id}-${accountId}`}
        accountId={accountId}
        song={{ songId: song.id, title: song.title, primaryArtist: song.primaryArtist, deezerId: null }}
        firstSong={!viewer || (!!artist && !count)}
        rankedArtistKey={withinArtist && artist ? artist.key : null}
        rankedOverall={!!overall}
      />
      {!accountId && (
        <p className="mt-5 text-sm text-neutral-400">
          Ranking as a guest.{" "}
          <Link href={`/sign-in?from=${encodeURIComponent(`/song/${song.id}`)}`} prefetch={false}
            className="font-semibold text-(--accent-soft) hover:underline">
            Sign in to use your own lists
          </Link>
        </p>
      )}
    </div>
  );
}
