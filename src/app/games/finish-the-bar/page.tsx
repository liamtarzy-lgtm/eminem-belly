import type { Metadata } from "next";
import Link from "next/link";
import { GameLayout } from "@/app/_components/games/GameLayout";
import { FinishTheBar } from "@/app/_components/games/FinishTheBar";
import { getCurrentList } from "@/lib/lists";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";

const title = `Finish the Bar — Eminem Lyrics Game | ${SITE_NAME}`;
const description =
  "How well do you know Eminem’s lyrics? Complete each line from memory. Pick a difficulty, use hints if you get stuck and try for a perfect streak.";
const url = `${SITE_URL}/games/finish-the-bar`;

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { type: "website", siteName: SITE_NAME, url, title, description, images: [SITE_OG_IMAGE] },
  twitter: { card: "summary_large_image", title, description, images: [SITE_OG_IMAGE] },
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
