import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentList } from "@/lib/lists";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";

const title = `Music Games — Guess the Song & Finish the Bar | ${SITE_NAME}`;
const description =
  "Play two free music games. Name a song from a two-second clip or finish an Eminem lyric. Beat your high score and build a streak.";
const url = `${SITE_URL}/games`;

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { type: "website", siteName: SITE_NAME, url, title, description, images: [SITE_OG_IMAGE] },
  twitter: { card: "summary_large_image", title, description, images: [SITE_OG_IMAGE] },
};

const GAMES_BASE = [
  {
    href: "/games/guess-the-song",
    title: "Guess the Song in 2 Seconds",
    icon: "♫",
    accent: "from-(--accent)/30 via-(--accent)/10 to-transparent",
  },
  {
    href: "/games/finish-the-bar",
    title: "Finish the Bar",
    description:
      "Read the start of an Eminem lyric and type what comes next. You can take two hints per round, but each costs points.",
    icon: "✎",
    accent: "from-amber-500/30 via-amber-500/10 to-transparent",
  },
];

export default async function GamesPage() {
  const list = await getCurrentList();
  const isEminem = list.kind === "artist" && list.curated;
  const subject = list.kind === "all" ? "a song you’ve ranked" : `a song by ${list.label}`;
  const GAMES = GAMES_BASE.map((g) =>
    g.href === "/games/guess-the-song"
      ? {
          ...g,
          description: `Hear two seconds of ${subject}. You have seven seconds to pick the right title from four choices. Keep your streak going for bonus points.`,
          locked: false,
        }
      : {
          ...g,
          // Lyrics are only available for Eminem.
          locked: !isEminem,
          description: isEminem
            ? g.description
            : "Switch to Eminem at the top to play this lyrics game.",
        },
  );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-col gap-1">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-(--accent-soft)">
          {SITE_NAME} Arcade
        </div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Music games
        </h1>
        <p className="text-sm text-(--muted)">
          Playing with <span className="font-semibold text-foreground">{list.label}</span>.
          This device saves your high scores for each artist.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:gap-4">
        {GAMES.map((g) => (
          <Link
            key={g.href}
            href={g.locked ? "/games" : g.href}
            aria-disabled={g.locked}
            className={`group relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 transition sm:p-6 ${
              g.locked ? "pointer-events-none opacity-50" : "hover:border-(--accent) hover:bg-(--surface-2)"
            }`}
          >
            <div
              className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${g.accent} opacity-50 transition group-hover:opacity-100`}
            />
            <div className="relative flex items-start gap-4">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-(--surface-2) text-2xl"
                aria-hidden
              >
                {g.icon}
              </div>
              <div className="flex-1">
                <h2 className="text-lg font-bold tracking-tight sm:text-xl">
                  {g.title}
                </h2>
                <div className="mt-1 text-sm text-(--muted)">
                  {g.description}
                </div>
                <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-(--accent-soft)">
                  {g.locked ? "Eminem only" : "Play →"}
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>

      <p className="text-sm text-neutral-400">
        Ready to make your own top 10?{" "}
        <Link href="/artists" prefetch={false} className="font-semibold text-(--accent-soft) hover:underline">
          Browse artists to rank their songs →
        </Link>
      </p>
    </div>
  );
}
