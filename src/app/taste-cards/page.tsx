import type { Metadata } from "next";
import Link from "next/link";
import { overallGoals } from "@/lib/friends/overall-unlock";
import { throughline, type TastePick } from "@/lib/friends/throughline";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";
import { TasteStory } from "../friends/[userId]/OverallTasteCard";
import { SocialIcon } from "../_components/SocialIcon";
import { ExampleSwitcher } from "./ExampleSwitcher";

const title = `Taste Cards for Music, Movies, TV & Books | ${SITE_NAME}`;
const description = "What do Eminem, Breaking Bad and Fight Club have in common? Swap a movie to try a SongRanker taste card, then rank your own favorites to see what connects them.";
const url = `${SITE_URL}/taste-cards`;

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { type: "website", siteName: SITE_NAME, url, title, description, images: [SITE_OG_IMAGE] },
  twitter: { card: "summary_large_image", title, description, images: [SITE_OG_IMAGE] },
};

const breadcrumbs = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
    { "@type": "ListItem", position: 2, name: "Taste cards", item: url },
  ],
};

// Both examples use the same scoring as a real profile and never read a visitor's lists.
const portrait = "https://api.deezer.com/artist/13/image?size=medium";
const music: TastePick = {
  kind: "songs", id: "alfreds-theme", title: "Alfred’s Theme", credit: "Eminem",
  image: portrait, artistImage: portrait, artistId: 13, rank: 1, weight: 5,
  genres: [], year: 2020, traits: ["intricate wordplay"],
};

function screen(kind: "movies" | "shows", id: string, title: string, year: number): TastePick {
  return {
    kind, id, title, credit: String(year), year, rank: 1, weight: 5, genres: [],
    image: `https://images.metahub.space/poster/small/${id}/img`,
  };
}

const show = screen("shows", "tt0903747", "Breaking Bad", 2008);
const first = throughline([music, show, screen("movies", "tt0137523", "Fight Club", 1999)]);
const second = throughline([music, show, screen("movies", "tt0110912", "Pulp Fiction", 1994)]);

const categories = [
  ["/artists", "Rank songs"], ["/shows", "Rank TV shows"],
  ["/movies", "Rank movies"], ["/books", "Rank books"],
];

export default function TasteCardsPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-5 pb-12 sm:gap-8 sm:px-6 sm:pt-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs).replace(/</g, "\\u003c") }} />
      <header>
        <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-2 text-sm text-neutral-400">
          <Link href="/" prefetch={false} className="hover:text-foreground">{SITE_NAME}</Link>
          <span aria-hidden>/</span>
          <span aria-current="page" className="text-foreground">Taste cards</span>
        </nav>
        <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">What connects your favorites?</h1>
        <p className="mt-3 leading-relaxed text-pretty text-neutral-300">
          Start with <Link href="/rank/eminem" prefetch={false} className="font-semibold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">Eminem</Link>’s
          {" "}“Alfred’s Theme” and <em>Breaking Bad</em>. Swap the movie to see how one pick changes the story on a SongRanker taste card.
        </p>
      </header>

      {first && second && (
        <ExampleSwitcher>
          <TasteStory card={first} demo />
          <TasteStory card={second} demo />
        </ExampleSwitcher>
      )}

      <section aria-labelledby="make-card">
        <h2 id="make-card" className="text-2xl font-bold tracking-tight">Make your own taste card</h2>
        <p className="mt-2 leading-relaxed text-pretty text-neutral-300">
          Rank {overallGoals.songsPerArtist} songs each by {overallGoals.artists} different artists,{" "}
          {overallGoals.movies} movies and {overallGoals.shows} TV shows to unlock your overall taste card.
          Books are optional. If you rank them, they get just as much say as your music, movies and TV shows.
        </p>
        <div className="my-5 grid grid-cols-2 gap-2">
          {categories.map(([href, label]) => (
            <Link key={href} href={href} prefetch={false}
              className="flex min-h-12 items-center justify-between gap-1 rounded-xl border border-(--border) bg-(--surface) px-3 text-sm font-semibold hover:border-(--accent-soft) sm:px-4 sm:text-base">
              {label} <SocialIcon name="arrow" size={16} />
            </Link>
          ))}
        </div>
        <p className="leading-relaxed text-pretty text-neutral-300">
          Sign in to save your rankings. Open <Link href="/friends" prefetch={false}
            className="font-semibold text-(--accent-soft) hover:underline">Friends</Link> and choose <strong>Your profile</strong> to
          track your progress. Once you unlock your card, tap <strong>Why these picks?</strong> for the details
          or <strong>Share card</strong> to save an image.
        </p>
        <p className="mt-4 border-t border-(--border) pt-4 text-sm leading-relaxed text-pretty text-neutral-400">
          Visitors only see a card if the lists they can view meet the same goals. Your own card can include private picks, so check the preview before sharing.
        </p>
      </section>
    </div>
  );
}
