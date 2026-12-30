import { requireAdmin } from "@/lib/session";
import { db } from "@/db";
import { analyticsEnabled } from "@/lib/analytics/events";
import { socialReport } from "@/lib/analytics/report";

export const metadata = { title: "Social activity", robots: { index: false, follow: false } };

const labels = { songs: "Songs", shows: "TV shows", movies: "Movies", books: "Books" };
const muted = "text-sm leading-relaxed text-neutral-400";
const heading = "text-xl font-bold tracking-tight";
const panel = "space-y-4 rounded-2xl border border-(--border) bg-(--surface) p-4 sm:p-6";

export default async function AnalyticsPage() {
  await requireAdmin();
  const { pairs, returns, categories } = await socialReport(db.$client);
  const [recent, lifetime, pending] = pairs;
  const weeks = returns.filter(row => row.window === "Days 1-7");
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8 sm:py-12">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-(--accent-soft)">Admin · SongRanker</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Social activity</h1>
        <p className={muted}>A return means someone ranked, answered a matchup or viewed a new reply on another day. All dates use UTC.</p>
        {!analyticsEnabled() && <p className="text-sm text-amber-300">New activity tracking is off for this build.</p>}
      </header>
      <section className={panel}>
        <h2 className={heading}>Who comes back in the next seven days?</h2>
        {weeks.length ? weeks.map(row => (
          <div className="space-y-2" key={row.cohort}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <span className="font-medium">{row.cohort}</span>
              <span className="tabular-nums text-neutral-400">{row.returned} of {row.eligible}
                <strong className="ml-3 text-base text-white">{row.return_pct}%</strong>
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-neutral-800">
              <div className="h-full rounded-full bg-(--accent-soft)" style={{ width: row.return_pct + "%" }} />
            </div>
          </div>
        )) : <p className={muted}>The first comparison will appear after a full seven days of follow-up.</p>}
        <p className={muted}>
          Groups use the first day of recorded activity. A received reply counts even if the sender was offline.
          Other social activity includes connecting, opening a friend’s list, answering or reading a reply.
          These differences alone can’t tell us why people returned.
        </p>
        {returns.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-(--accent-soft)">Day 1, 7 and 30 returns</summary>
            <p className={muted}>Each column counts people active on that exact day, out of everyone with enough follow-up.</p>
            <table className="mt-3 w-full text-right text-xs tabular-nums sm:text-sm">
              <thead><tr><th className="text-left">First day</th>{[1,7,30].map(d => <th key={d}>Day {d}</th>)}</tr></thead>
              <tbody>
                {[...new Set(returns.map(row => row.cohort))].map(group => (
                  <tr key={group} className="border-t border-(--border)">
                    <th className="w-1/3 py-3 text-left font-normal">{group}</th>
                    {[1,7,30].map(day => {
                      const row = returns.find(r => r.cohort === group && r.window === "Day " + day);
                      return <td key={day}>{row ? <>{row.return_pct}%<br /><span className="text-neutral-400">{row.returned}/{row.eligible}</span></> : "—"}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </section>
      <section className={panel}>
        <h2 className={heading}>Do the same two people play again?</h2>
        <p className={muted}>A repeat requires a new matchup started at least 24 hours after the pair’s first answer, with a response from the other person within seven days of that first answer.</p>
        {[recent, lifetime].map(row => (
          <div key={row.cohort} className="flex flex-wrap items-center justify-between gap-2 border-t border-(--border) pt-3">
            <div>
              <h3 className="text-sm font-semibold">{row.cohort}</h3>
              <p className="text-xs text-neutral-400">
                {row.pairs_with_an_answer ? row.repeat_pairs + " of " + row.pairs_with_an_answer + " pairs repeated · " + row.recipient_started_a_repeat + " initiated by the recipient" : "No pairs with a full week of follow-up"}
              </p>
            </div>
            <strong className="text-xl tabular-nums">{row.repeat_pct === null ? "—" : row.repeat_pct + "%"}</strong>
          </div>
        ))}
        <p className={muted}>{pending.pairs_with_an_answer} {pending.pairs_with_an_answer === 1 ? "pair is" : "pairs are"} still in the first week. Earlier matchup history is included.</p>
      </section>
      <section className={panel}>
        <h2 className={heading}>What people do by category</h2>
        <p className={muted}>Distinct people in the last 28 days, including today. One person can appear in several columns.</p>
        <table className="w-full text-right text-xs tabular-nums sm:text-sm">
          <thead className="text-neutral-400">
            <tr><th className="text-left">Category</th><th>Ranked</th><th>Viewed a<br />friend’s list</th><th>Answered</th><th>Read a<br />reply</th></tr>
          </thead>
          <tbody>
            {categories.map(row => (
              <tr key={row.kind} className="border-t border-(--border)">
                <th className="py-3 text-left font-medium">{labels[row.kind]}</th>
                <td>{row.rankers}</td><td>{row.friend_views}</td><td>{row.responders}</td><td>{row.readers}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!categories.length && <p className={muted}>No category activity recorded yet.</p>}
      </section>
      <p className={muted}>Return rates and categories cover the main web app since tracking began. Quick Play and game events are measured separately in Google Analytics.</p>
    </div>
  );
}
