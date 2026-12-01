import { GameLayout } from "@/app/_components/games/GameLayout";
import { GuessTheSong } from "@/app/_components/games/GuessTheSong";
import { getGameDataFor } from "@/lib/games/live";
import { getCurrentList } from "@/lib/lists";
import { getViewer } from "@/lib/session";

export const metadata = {
  title: "Guess the Song in 2 Seconds",
  description:
    "Hear a two-second clip and name the song. A free music guessing game for any artist, with streak bonuses.",
  alternates: { canonical: "/games/guess-the-song" },
};
export const dynamic = "force-dynamic";

export default async function GuessTheSongPage() {
  const [list, viewer] = await Promise.all([getCurrentList(), getViewer()]);
  const { pool, catalog } = await getGameDataFor(list, viewer?.userId ?? "");
  const curated = list.kind === "artist" && list.curated;

  return (
    <GameLayout title={`Guess the Song · ${list.label}`}>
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
