import Link from "next/link";
import { GameLayout } from "@/app/_components/games/GameLayout";
import { FinishTheBar } from "@/app/_components/games/FinishTheBar";
import { getCurrentList } from "@/lib/lists";

export const metadata = {
  title: "Finish the Bar — Eminem Lyrics Game",
  description:
    "We show the first half of an Eminem bar, you type what comes next. A free lyrics game with forgiving matching and hints.",
  alternates: { canonical: "/games/finish-the-bar" },
};
export const dynamic = "force-dynamic";

export default async function FinishTheBarPage() {
  const list = await getCurrentList();
  if (!(list.kind === "artist" && list.curated)) {
    return (
      <GameLayout title="Finish the Bar">
        <div className="flex flex-col gap-3 rounded-2xl border border-(--border) bg-(--surface) p-6 sm:p-8">
          <div className="text-2xl font-bold tracking-tight">Eminem-only for now</div>
          <p className="text-sm text-(--muted)">
            Finish the Bar uses a hand-built set of Eminem lyrics. Switch to Eminem
            at the top to play, or try Guess the Song with {list.label}.
          </p>
          <Link
            href="/games/guess-the-song"
            className="self-start rounded-lg bg-(--accent) px-5 py-2.5 font-semibold text-white hover:bg-(--accent-soft)"
          >
            Play Guess the Song →
          </Link>
        </div>
      </GameLayout>
    );
  }
  return (
    <GameLayout title="Finish the Bar">
      <FinishTheBar />
    </GameLayout>
  );
}
