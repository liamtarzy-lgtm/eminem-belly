import Image from "next/image";
import type { RankingProfile } from "@/lib/friends/profile";
import { getTasteInputs } from "@/lib/friends/taste-inputs";
import { throughline, type OverallTaste } from "@/lib/friends/throughline";
import { OverallCardButton } from "../../_components/taste/TasteCard";
import styles from "./OverallTasteCard.module.css";

const media = { songs: "Music", movies: "Movie", shows: "TV", books: "Book" };

// Only used inside ProfileView, after the profile route verifies access.
// A public preview always recomputes from public inputs, even for its owner.
export async function OverallTasteCard({ profile, publicView }: { profile: RankingProfile; publicView: boolean }) {
  const { id, own, counts, editor } = profile;
  if (Object.values(counts).filter(Boolean).length < 2) {
    return own ? (
      <p className="rounded-2xl border border-dashed border-white/20 px-4 py-3 text-center text-sm text-neutral-300">
        Rank something in a second category to unlock your overall taste card.
      </p>
    ) : null;
  }
  const inputs = await getTasteInputs(id, own, publicView).catch((error: unknown) => {
    // Never log the query, bound parameters or account information.
    const cause = error instanceof Error ? error.cause : null;
    const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
    console.warn("Overall taste lookup failed", /^[A-Z_]{2,40}$/.test(code) ? code : "unavailable");
    return null;
  });
  if (!inputs) return null;
  const card = throughline(inputs);
  if (!card) return null;
  const limited = !!editor && (editor.audience !== "public" ||
    [...profile.artists, ...profile.general].some(list => (editor.audiences.get(list.key) ?? "public") !== "public"));
  return <TasteStory card={card} own={own} limited={limited} />;
}

export function TasteStory({ card, demo = false, own = false, limited = false }: {
  card: OverallTaste; demo?: boolean; own?: boolean; limited?: boolean;
}) {
  return (
    <section className={styles.card} aria-label="Overall taste card">
      <p className={styles.kicker}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
          <path d="m10 0 1.4 6.6L17 3l-3.6 5.6L20 10l-6.6 1.4L17 17l-5.6-3.6L10 20l-1.4-6.6L3 17l3.6-5.6L0 10l6.6-1.4L3 3l5.6 3.6Z" />
        </svg>
        {demo ? "Example taste card" : own ? "Your overall taste" : "Overall taste"}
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
            SongRanker compares favorites near the top of each list, giving each category equal weight.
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
