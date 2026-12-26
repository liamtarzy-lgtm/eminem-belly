import type { Metadata } from "next";
import { GameLayout } from "@/app/_components/games/GameLayout";
import { GuessTheSong } from "@/app/_components/games/GuessTheSong";
import { getGameDataFor } from "@/lib/games/live";
import { getCurrentList } from "@/lib/lists";
import { getViewer } from "@/lib/session";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";

const title = `Guess the Song in 2 Seconds | ${SITE_NAME}`;
const description =
  "Can you name a song from a two-second clip? Choose from four titles in seven seconds. Quick answers and long streaks earn extra points.";
const url = `${SITE_URL}/games/guess-the-song`;

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { type: "website", siteName: SITE_NAME, url, title, description, images: [SITE_OG_IMAGE] },
  twitter: { card: "summary_large_image", title, description, images: [SITE_OG_IMAGE] },
};

export const dynamic = "force-dynamic";

export default async function GuessTheSongPage() {
  const [list, viewer] = await Promise.all([getCurrentList(), getViewer()]);
  const { pool, catalog } = await getGameDataFor(list, viewer?.userId ?? "");
  const curated = list.kind === "artist" && list.curated;

  return (
    <GameLayout title={`Guess the Song · ${list.label}`}>
      {pool.length === 0 && (
        <header>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Guess the Song in 2 Seconds</h1>
          <p className="mt-1 text-sm text-neutral-400">{description}</p>
        </header>
      )}
      {/* key: remount when the list changes so state + high scores reset */}
      <GuessTheSong
        key={list.key}
        pool={pool}
        catalog={catalog}
        artistLabel={list.kind === "artist" ? list.label : null}
        // Eminem keeps the original key so existing high scores survive.
        scoreKey={curated ? "guess-the-song" : `guess-the-song:${list.key}`}
      />
    </GameLayout>
  );
}
