import type { Metadata } from "next";
import Link from "next/link";
import { getArtistDirectory, type PopularArtist } from "@/lib/popular";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";
import { ArtistSearch } from "../_components/ArtistPicker";
import { SocialIcon } from "../_components/SocialIcon";

const title = `Rank Songs by Artist A–Z | ${SITE_NAME}`;
const description =
  "Browse artists A–Z or search for a favorite. Compare their songs two at a time to build your own top 10 and tier list.";
const url = `${SITE_URL}/artists`;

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
    { "@type": "ListItem", position: 2, name: "Artists", item: url },
  ],
};

function groupArtists(artists: PopularArtist[]) {
  // Use the normalized slug so accents and punctuation don't split a letter.
  const groups = new Map<string, PopularArtist[]>();
  const order = new Intl.Collator("en", { numeric: true });
  for (const artist of [...artists].sort((a, b) => order.compare(a.slug, b.slug))) {
    const initial = /^\d/.test(artist.slug) ? "0–9" : artist.slug[0].toUpperCase();
    const group = groups.get(initial) ?? [];
    group.push(artist);
    groups.set(initial, group);
  }
  return [...groups];
}

export default async function ArtistsPage() {
  const { artists } = await getArtistDirectory();
  const groups = groupArtists(artists);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 px-4 py-7 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs).replace(/</g, "\\u003c") }}
      />
      <header>
        <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-2 text-sm text-neutral-400">
          <Link href="/" prefetch={false} className="hover:text-foreground">{SITE_NAME}</Link>
          <span aria-hidden>/</span>
          <span aria-current="page" className="text-foreground">Artists</span>
        </nav>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Rank songs by artist</h1>
        <p className="mt-2 text-neutral-400">
          Pick an artist, compare two songs at a time and build your top 10.
        </p>
        <div className="mt-5 max-w-lg">
          <ArtistSearch />
        </div>
      </header>

      {groups.length > 0 ? (
        <>
          <nav id="artist-index" aria-label="Jump to a letter" className="scroll-mt-32 md:scroll-mt-24">
            <h2 className="mb-3 font-semibold">Browse A–Z</h2>
            <div className="flex flex-wrap gap-1.5">
              {groups.map(([letter]) => (
                <a
                  key={letter}
                  href={`#artists-${letter}`}
                  className="grid min-h-10 min-w-10 place-items-center rounded-xl border border-(--border) bg-(--surface) px-2 text-sm font-semibold hover:border-(--accent-soft) hover:bg-(--surface-2)"
                >
                  {letter}
                </a>
              ))}
            </div>
          </nav>
          {groups.map(([letter, members]) => (
            <section key={letter} id={`artists-${letter}`} className="scroll-mt-32 md:scroll-mt-24">
              <div className="mb-2 flex items-center gap-3">
                <h2 className="text-xl font-bold text-(--accent-soft)">{letter}</h2>
                <div className="h-px flex-1 bg-(--border)" />
                <a href="#artist-index" aria-label="Back to artist index" className="py-2 text-sm text-neutral-400 hover:text-foreground">
                  A–Z ↑
                </a>
              </div>
              <ul className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                {members.map(({ slug, name }) => (
                  <li key={slug}>
                    <Link
                      href={`/rank/${slug}`}
                      prefetch={false}
                      className="group flex h-full min-h-12 items-center justify-between gap-3 rounded-xl bg-(--surface) px-4 py-3 text-[15px] font-medium hover:bg-(--surface-2)"
                    >
                      <span className="wrap-anywhere">{name}</span>
                      <span className="shrink-0 text-(--muted) group-hover:text-(--accent-soft)">
                        <SocialIcon name="arrow" size={16} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : (
        <p className="text-neutral-400">The directory is unavailable. Try searching for an artist above.</p>
      )}

      <footer className="border-t border-(--border) pt-5 text-sm text-neutral-400">
        You can also rank{" "}
        <Link href="/movies" prefetch={false} className="font-medium text-(--accent-soft) hover:underline">movies</Link>,{" "}
        <Link href="/shows" prefetch={false} className="font-medium text-(--accent-soft) hover:underline">TV shows</Link>{" "}
        and <Link href="/books" prefetch={false} className="font-medium text-(--accent-soft) hover:underline">books</Link>.
      </footer>
    </div>
  );
}
