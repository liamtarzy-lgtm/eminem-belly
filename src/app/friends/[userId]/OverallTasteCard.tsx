import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { openMusicPath } from "@/lib/friends/links";
import { overallGoals, overallUnlock, tasteCardHint } from "@/lib/friends/overall-unlock";
import type { RankingProfile } from "@/lib/friends/profile";
import { getTasteInputs } from "@/lib/friends/taste-inputs";
import { throughline, type OverallTaste, type TastePick } from "@/lib/friends/throughline";
import { isScreenKind } from "@/lib/screen/types";
import { OverallCardButton } from "../../_components/taste/TasteCard";
import { SocialIcon } from "../../_components/SocialIcon";
import styles from "./OverallTasteCard.module.css";

const media = { songs: "Music", movies: "Movie", shows: "TV", books: "Book" };

function TasteProgress({ progress }: { progress: ReturnType<typeof overallUnlock> }) {
  const { artistsLeft, moviesLeft, showsLeft, nextArtist } = progress;
  const remaining = nextArtist ? overallGoals.songsPerArtist - nextArtist.count : 0;
  const goals = [
    { label: `Artists · ${overallGoals.songsPerArtist} songs each`, target: overallGoals.artists, left: artistsLeft, href: "/artists" },
    { label: "Movies", target: overallGoals.movies, left: moviesLeft, href: "/movies" },
    { label: "TV shows", target: overallGoals.shows, left: showsLeft, href: "/shows" },
  ];
  return (
    <section className={styles.locked} aria-labelledby="unlock-taste">
      <header>
        <span className={styles.lock}><SocialIcon name="lock" size={20} /></span>
        <div>
          <h2 id="unlock-taste">Your overall taste card</h2>
          <p>{tasteCardHint(progress)}</p>
        </div>
      </header>
      <ul>
        {goals.map(({ label, target, left, href }) => {
          const done = target - left;
          const fill = (
            <>
              <span>{label}</span>
              <span className={styles.track} aria-hidden="true">
                <span style={{ width: `${100 * done / target}%` }} />
              </span>
              <span className={styles.tally}>{done}/{target}</span>
              <SocialIcon name={left ? "arrow" : "check"} size={16} />
            </>
          );
          return (
            <li key={href}>
              {left ? <Link href={href} prefetch={false}>{fill}</Link> : <div>{fill}</div>}
            </li>
          );
        })}
      </ul>
      {nextArtist && (
        <a href={openMusicPath(nextArtist.key, "rank")} className={styles.resume}>
          <span>{artistsLeft === 1
            ? `Continue with ${nextArtist.label} · ${nextArtist.count}/${overallGoals.songsPerArtist} songs`
            : `Rank ${remaining} more ${remaining === 1 ? "song" : "songs"} by ${nextArtist.label}`}</span>
          <SocialIcon name="arrow" />
        </a>
      )}
    </section>
  );
}

// If the extended lookup is unavailable the visible profile already has
// one pick per list. Never infer screen identities from ambiguous titles.
function leaders(profile: RankingProfile) {
  const picks: TastePick[] = [];
  const lists = [...profile.general, ...profile.artists.slice(0, 5)];
  for (const { first, key, label, pictureUrl } of lists) {
    if (!first) continue;
    const [title, byline] = first.split(" · ");
    const kind = isScreenKind(key) ? key : "songs";
    const credit = kind === "songs" && key !== "all" ? label : byline ?? "";
    if (picks.some(p => p.kind === kind && p.title === title && p.credit === credit)) continue;
    picks.push({ kind, id: key, image: pictureUrl, title, credit, genres: [], year: null, rank: 1, weight: 5 });
  }
  return picks;
}

// Only used inside ProfileView, after the profile route verifies access.
// A public preview always recomputes from public inputs, even for its owner.
type CardProps = { profile: RankingProfile; publicView: boolean };

export function OverallTasteCard({ profile, publicView }: CardProps) {
  const owner = profile.own && !publicView;
  const progress = overallUnlock(profile);
  if (!progress.unlocked && !owner) return null;
  const body = progress.unlocked ? (
    <Suspense key={profile.id + (publicView ? "/public" : owner ? "/owner" : "/shared")}
      fallback={owner ? <p role="status" className={styles.locked}>Finding the connections for your taste card…</p> : null}>
      <UnlockedCard profile={profile} publicView={publicView} />
    </Suspense>
  ) : <TasteProgress progress={progress} />;
  // The anchor must exist before the comparison finishes streaming.
  return owner ? <div id="taste-card" className="scroll-mt-48 md:scroll-mt-36">{body}</div> : body;
}

async function UnlockedCard({ profile, publicView }: CardProps) {
  const { id, editor } = profile;
  const own = profile.own && !publicView;
  const visibleKeys = [...profile.general, ...profile.artists.slice(0, 5)].map(list => list.key);
  const inputs = await getTasteInputs(id, own, publicView, visibleKeys).catch((error: unknown) => {
    // Never log the query, bound parameters or account information.
    const cause = error instanceof Error ? error.cause : null;
    const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
    console.warn("Overall taste lookup failed", /^[A-Z_]{2,40}$/.test(code) ? code : "unavailable");
    return null;
  });
  const full = inputs && throughline(inputs);
  const card = full ?? (own || !inputs ? throughline(leaders(profile)) : null);
  if (!card) return own ? (
    <div className={styles.locked}>
      Your taste card is unlocked, but couldn’t load.{" "}
      <a href="/taste-cards/me" className="font-semibold text-[#ffe681]">Try again →</a>
    </div>
  ) : null;
  const limited = !!editor && (editor.audience !== "public" ||
    [...profile.artists, ...profile.general].some(list => (editor.audiences.get(list.key) ?? "public") !== "public"));
  return <TasteStory card={card} own={own} limited={limited} summaryOnly={!full} />;
}

export function TasteStory({ card, demo = false, own = false, limited = false, summaryOnly = false }: {
  card: OverallTaste; demo?: boolean; own?: boolean; limited?: boolean; summaryOnly?: boolean;
}) {
  return (
    <section className={styles.card} aria-label="Overall taste card">
      <p className={styles.kicker}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
          <path d="m10 0 1.4 6.6L17 3l-3.6 5.6L20 10l-6.6 1.4L17 17l-5.6-3.6L10 20l-1.4-6.6L3 17l3.6-5.6L0 10l6.6-1.4L3 3l5.6 3.6Z" />
        </svg>
        {demo ? "Example taste card" : own ? "Your overall taste card" : "Overall taste card"}
      </p>
      <h2>{card.type}</h2>
      <p className={styles.caption}>{card.description}</p>
      <div className={styles.gallery}>
        <svg className={styles.ribbon} aria-hidden="true" viewBox="0 0 600 120" preserveAspectRatio="none">
          {Array.from({ length: 17 }, (_, i) => (
            <ellipse key={i} cx="300" cy="60" rx={425 - 2 * i} ry={30 + i}
              transform={`rotate(${i * 0.92 - 9} 300 60)`} />
          ))}
        </svg>
        <ul aria-label="Featured favorites" className={styles.examples}>
          {card.picks.map(pick => (
            <li key={pick.kind} className={styles.example}>
              <span className={styles.frame} data-kind={pick.kind} aria-hidden="true">
                <span>{Array.from(pick.title)[0]}</span>
                {pick.image?.startsWith("https://") && <Image alt="" unoptimized width={112} height={152}
                  src={pick.image} referrerPolicy="no-referrer" />}
              </span>
              <span className={styles.medium}>{media[pick.kind]}</span>
              <span className={styles.title}>{pick.title}</span>
            </li>
          ))}
        </ul>
      </div>
      <footer className={styles.footer}>
        <details className={styles.why}>
          <summary>Why these picks?</summary>
          <ul className="space-y-2.5 pt-2 pb-1">
            {card.picks.map(p => (
              <li key={p.kind}>
                <strong>{p.title}{p.credit && ` · ${p.credit}`}</strong>
                <p>{p.reason}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed">
            {summaryOnly ? "This card uses just the first pick shown on each list while the full comparison is unavailable."
              : `Based on ${card.total} favorites near the top of these rankings. Each category has equal weight.`}
            {card.assisted && " AI helped tag some of the works."}
            {card.matched && " SongRanker matched some picks to similar works in its catalog."}
            {limited && " This view includes private or unlisted rankings. Visitors only see connections drawn from lists they can view."}
          </p>
        </details>
        {own && <OverallCardButton data={card} privatePicks={limited} />}
      </footer>
    </section>
  );
}
