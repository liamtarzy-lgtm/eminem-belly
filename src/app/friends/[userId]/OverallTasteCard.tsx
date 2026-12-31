import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { openMusicPath } from "@/lib/friends/links";
import { overallGoals, overallUnlock, tasteCardHint, tasteReadiness } from "@/lib/friends/overall-unlock";
import type { RankingProfile } from "@/lib/friends/profile";
import { tasteClues } from "@/lib/friends/taste-clues";
import { getTasteInputs } from "@/lib/friends/taste-inputs";
import { throughline, type OverallTaste, type TastePick } from "@/lib/friends/throughline";
import { isScreenKind } from "@/lib/screen/types";
import { OverallCardButton } from "../../_components/taste/TasteCard";
import { SocialIcon } from "../../_components/SocialIcon";
import styles from "./OverallTasteCard.module.css";

const media = { songs: "Music", movies: "Movie", shows: "TV", books: "Book" };

type Progress = ReturnType<typeof overallUnlock>;
type Clues = ReturnType<typeof tasteClues>;

// The illustration is decorative. The visible question and earned fragment
// carry the clues, without sending the unrevealed answer to the browser.
function Mystery({ clues, percent }: { clues: Clues; percent: number }) {
  const { picks, hint, fragment } = clues;
  const stage = percent >= 95 ? 4 : percent >= 80 ? 3 : percent >= 60 ? 2 : percent >= 30 ? 1 : 0;
  return (
    <div className={styles.mystery} data-stage={stage}>
      <div className={styles.deck} aria-hidden="true">
        <svg className={styles.orbit} viewBox="0 0 380 150" fill="none">
          {Array.from({ length: 8 }, (_, i) => (
            <ellipse key={i} cx="190" cy="75" rx="183" ry={32 + 3 * i}
              transform={`rotate(${i * 2 - 11} 190 75)`} />
          ))}
          <path d="m50 25 2.5 9L61 36l-8.5 2.3L50 47l-2.4-8.7L39 36l8.6-2zM318 93l2.7 10.3L331 106l-10.3 2.8L318 119l-2.9-10.2L305 106l10.1-2.7zM293 17l1.5 5.5L300 24l-5.5 1.5L293 31l-1.5-5.5L286 24l5.5-1.5zM80 113l1.5 5.5L87 120l-5.5 1.5L80 127l-1.5-5.5L73 120l5.5-1.5z" />
        </svg>
        {[0, 1, 2].map(i => {
          const pick = picks[i];
          return (
            <div key={i} className={styles.sleeve} data-slot={i}>
              <div className={styles.cover}>
                <span>{pick ? Array.from(pick.title)[0] : "?"}</span>
                {pick?.image?.startsWith("https://") && <Image alt="" width={120} height={160} unoptimized
                  referrerPolicy="no-referrer" src={pick.image} />}
              </div>
            </div>
          );
        })}
        <span className={styles.lock}><SocialIcon name="lock" size={19} /></span>
      </div>
      <div className={styles.clue}>
        <h3>{hint ?? "What do your favorites say about you?"}</h3>
        <p>
          {fragment ?? (percent === 0 ? "Start ranking to reveal your first clue." : "Keep ranking to reveal the next clue.")}
          {fragment && <span className={styles.redacted} aria-hidden="true"><i /><i /><i /></span>}
        </p>
      </div>
    </div>
  );
}

async function OwnerClues({ profile, percent }: { profile: RankingProfile; percent: number }) {
  const keys = [...profile.general, ...profile.artists.slice(0, 5)].map(list => list.key);
  const inputs = await getTasteInputs(profile.id, true, false, keys).catch(() => leaders(profile));
  return <Mystery clues={tasteClues(inputs, percent)} percent={percent} />;
}

function TasteProgress({ progress, profile }: { progress: Progress; profile: RankingProfile }) {
  const { artistsLeft, moviesLeft, showsLeft, nextArtist } = progress;
  const percent = tasteReadiness(profile);
  const remaining = nextArtist ? overallGoals.songsPerArtist - nextArtist.count : 0;
  const goals = [
    { label: `Artists · ${overallGoals.songsPerArtist} songs each`, target: overallGoals.artists, left: artistsLeft, href: "/artists" },
    { label: "Movies", target: overallGoals.movies, left: moviesLeft, href: "/movies" },
    { label: "TV shows", target: overallGoals.shows, left: showsLeft, href: "/shows" },
  ];
  const incomplete = goals.filter(goal => goal.left);
  const next = incomplete[0];
  const action = nextArtist
    ? `Rank ${remaining} more ${remaining === 1 ? "song" : "songs"} by ${nextArtist.label}`
    : artistsLeft ? (artistsLeft === overallGoals.artists ? "Pick an artist" : "Choose another artist")
      : `Rank ${next.left} more ${moviesLeft ? "movie" : "TV show"}${next.left === 1 ? "" : "s"}`;
  const preview = <Mystery clues={tasteClues(leaders(profile), 0)} percent={percent} />;
  const finalGoal = incomplete.length === 1 && (!artistsLeft || (artistsLeft === 1 && nextArtist));
  return (
    <section className={styles.locked} aria-labelledby="unlock-taste">
      <header>
        <h2 id="unlock-taste">Your taste card</h2>
        <span>{percent}% ready</span>
      </header>
      <div role="progressbar" aria-label="Taste card readiness" aria-valuenow={percent} className={styles.meter}>
        <span style={{ width: percent + "%" }} />
      </div>
      {percent < 30 ? preview : (
        <Suspense key={profile.id + percent} fallback={preview}>
          <OwnerClues profile={profile} percent={percent} />
        </Suspense>
      )}
      {!finalGoal && (
        <p className={styles.todo}>{tasteCardHint(progress)}</p>
      )}
      <a href={nextArtist ? openMusicPath(nextArtist.key, "rank") : next.href} className={styles.resume}>
        <span>{action}{finalGoal && " to unlock"}</span><SocialIcon name="arrow" />
      </a>
      <details className={styles.goals}>
        <summary>Unlock requirements</summary>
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
      </details>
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
  ) : <TasteProgress progress={progress} profile={profile} />;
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
