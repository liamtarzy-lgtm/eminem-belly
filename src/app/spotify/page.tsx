import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getCurrentList } from "@/lib/lists";
import { getRanking, getSavedSongs } from "@/lib/ranking/queries";
import { requireAccountId } from "@/lib/session";
import { connectSpotify } from "@/lib/spotify/actions";
import { connectionCookie, readConnection, sourceSchema, spotifyConfig, spotifyPath } from "@/lib/spotify/connection";
import { SpotifyLibrary } from "./SpotifyLibrary";
import { Disconnect, SpotifyExport } from "./SpotifyExport";

export const metadata: Metadata = {
  title: "Spotify playlists", robots: { index: false, follow: false }, referrer: "no-referrer",
};

export default async function SpotifyPage({ searchParams }: {
  searchParams: Promise<{ export?: string; issue?: string }>;
}) {
  const params = await searchParams;
  const source = params.export ?? "library";
  if (!sourceSchema.safeParse(source).success) notFound();
  const accountId = await requireAccountId(spotifyPath(source));
  if (!spotifyConfig(accountId)) notFound();
  const connection = await readConnection(accountId, (await cookies()).get(connectionCookie)?.value);
  const library = source === "library";
  const saved = source === "saved";
  const ready = connection && (!library || connection.read);
  const issue = params.issue;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
      <Link href={library ? "/" : saved ? "/list?view=saved" : "/list"} className="text-sm text-neutral-400 hover:text-white">
        ← {library ? "Back to ranking" : "Back to your list"}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <a href="https://open.spotify.com" target="_blank" rel="noreferrer">
          <Image unoptimized src="/spotify-logo.svg" width={110} height={30} alt="Spotify" />
        </a>
        {connection && <Disconnect accountId={accountId} source={source} />}
      </div>
      <h1 className="text-2xl font-bold">{library ? "Arrange a Spotify playlist" : "Export to Spotify"}</h1>
      {issue && <p role="alert" className="text-sm text-amber-200">
        {issue === "canceled" ? "Connection canceled. No playlists were changed."
          : issue === "origin" ? "Open SongRanker at the address registered with Spotify to connect."
          : "Couldn’t connect Spotify. Start a new connection and try again."}
      </p>}
      {!ready ? (
        <form action={connectSpotify.bind(null, accountId, source)} className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5">
          <p className="text-sm leading-relaxed text-neutral-300">
            {library
              ? "Choose a playlist, drag songs into your preferred order and save a new private copy. Spotify will ask for permission to read and manage your private playlists."
              : "Choose how many songs to check and review the matches before creating a new private playlist. Spotify will ask for permission to manage your private playlists."}
            {" "}Your existing playlists stay unchanged.
          </p>
          <button className="min-h-11 rounded-full bg-foreground px-6 text-sm font-semibold text-background">
            {connection ? "Allow playlist access" : "Connect Spotify"}
          </button>
        </form>
      ) : library ? <SpotifyLibrary accountId={accountId} connectionId={connection.connectionId} />
        : <RankedSongs accountId={accountId} connectionId={connection.connectionId} source={source} />}
      <details className="border-t border-(--border) py-4 text-xs leading-relaxed text-neutral-400">
        <summary className="cursor-pointer text-sm text-neutral-300">How your Spotify data is used</summary>
        <p className="mt-2">
          SongRanker uses playlist and song details to display, match and order your selections.
          Reviewing a ranking sends song titles and artist names to Spotify. Only confirming creation writes a playlist.
          Spotify selections stay out of games, public lists and taste cards.
        </p>
        <p className="mt-2">
          The encrypted connection lasts up to one hour in this browser. Playlist order is stored here as song IDs.
          Disconnect clears the connection and local Spotify orders for this SongRanker account.
          You can also <a href="https://www.spotify.com/account/apps/" target="_blank" rel="noreferrer" className="underline">revoke access in Spotify</a>.
        </p>
        {!connection && <Disconnect accountId={accountId} source={source} clearOnly />}
      </details>
    </div>
  );
}

async function RankedSongs({ accountId, connectionId, source }: { accountId: string; connectionId: string; source: string }) {
  const saved = source === "saved";
  const list = saved ? null : await getCurrentList();
  if (list && list.key !== source) return <p>Your active list changed. Open the list you want and export again.</p>;
  const rows = list ? await getRanking(accountId, list.key) : await getSavedSongs(accountId);
  if (!rows.length) return <p>There are no songs in this list to export.</p>;
  const songs = rows.map(({ song }) => ({
    title: song.title, artist: song.primaryArtist, album: song.album, durationMs: song.durationMs,
  }));
  return <SpotifyExport key={connectionId + source} accountId={accountId} connectionId={connectionId}
    name={`SongRanker · ${list?.label ?? "Saved songs"}`} songs={songs} saved={saved} />;
}
