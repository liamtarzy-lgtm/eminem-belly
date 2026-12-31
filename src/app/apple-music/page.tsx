import type { Metadata } from "next";
import Link from "next/link";
import { appleMusicEnabled } from "@/lib/apple/developer";
import { db } from "@/db";
import { playlistSummaries } from "@/lib/apple/playlist-store";
import { getViewer, requireAccountId } from "@/lib/session";
import { AppleMusicLibrary } from "../_components/AppleMusicDialog";

export const metadata: Metadata = {
  title: "Rank from Apple Music",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default async function AppleMusicPage() {
  const id = await requireAccountId("/apple-music");
  const enabled = appleMusicEnabled();
  const summaries = enabled ? await playlistSummaries(db.$client, await getViewer()) : null;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-9">
      <header>
        <Link href="/" className="text-sm font-medium text-neutral-400 hover:text-white">← Back to ranking</Link>
        <h1 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">Rank from Apple Music</h1>
      </header>
      {enabled && !summaries && <p role="status" className="text-sm text-amber-200">Couldn’t check your saved playlists. Open a playlist to try again.</p>}
      {enabled ? <AppleMusicLibrary key={id} accountId={id} summaries={summaries ?? []} /> : (
        <p role="status">Apple Music is unavailable right now. You can still <Link href="/artists" className="underline">browse artists</Link>.</p>
      )}
    </div>
  );
}
