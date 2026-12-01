import Link from "next/link";
import { getCurrentList } from "@/lib/lists";

export const metadata = {
  title: "Music Games — Guess the Song & Finish the Bar",
  description:
    "Free music games: name a song from a two-second clip, or finish the lyric. Play with any artist you rank.",
  alternates: { canonical: "/games" },
};

const GAMES_BASE = [
  {
    href: "/games/guess-the-song",
    title: "Guess the Song in 2 Seconds",
    description:
      "A 2-second clip of Eminem rapping. Pick the song from four similar choices. Streak bonuses, optional replay, 7-second answer timer.",
    icon: "♫",
    accent: "from-(--accent)/30 via-(--accent)/10 to-transparent",
  },
  {
    href: "/games/finish-the-bar",
    title: "Finish the Bar",
    description:
      "We show you the first half of a bar — type what comes next. Forgiving matching, optional hints (with score penalty).",
    icon: "✎",
    accent: "from-amber-500/30 via-amber-500/10 to-transparent",
  },
];

export default async function GamesPage() {
  const list = await getCurrentList();
  const isEminem = list.kind === "artist" && list.curated;
  const subject = list.kind === "all" ? "a song you've ranked" : `a ${list.label} song`;
  const GAMES = GAMES_BASE.map((g) =>
    g.href === "/games/guess-the-song"
      ? {
          ...g,
          description: isEminem
            ? g.description
            : `A 2-second clip of ${subject}. Pick the song from four choices. Streak bonuses, optional replay, 7-second answer timer.`,
          locked: false,
        }
      : {
          ...g,
          // Lyrics are only available for Eminem.
          locked: !isEminem,
          description: isEminem
            ? g.description
            : "Eminem-only for now — switch to Eminem at the top to play.",
        },
  );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-col gap-1">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-(--accent-soft)">
          games
        </div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Song · Ranker Arcade
        </h1>
        <p className="text-sm text-(--muted)">
          Playing with <span className="font-semibold text-foreground">{list.label}</span>{" "}
          — switch artists at the top. High scores save per artist on this device.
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
                <div className="text-lg font-bold tracking-tight sm:text-xl">
                  {g.title}
                </div>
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

    </div>
  );
}
