import { VisibleSocial } from "@/app/_components/VisibleSocial";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SendMatchup } from "@/app/_components/SendMatchup";
import { SignInButton } from "@/app/_components/SignInButton";
import { getMatchup, getMatchupNotifications } from "@/lib/matchups/data";
import { getMatchupArtists } from "@/lib/matchups/song-followup";
import { matchupLabels } from "@/lib/matchups/types";
import { screenNoun } from "@/lib/screen/types";
import { getViewer } from "@/lib/session";
import { MatchupCards } from "../MatchupCards";
import { RankMatchupSongs } from "./RankMatchupSongs";
import { ViewedReplies } from "./ViewedReplies";

type Props = { params: Promise<{ token: string }> };

const load = cache(async (token: string) => {
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  const matchup = await getMatchup(token, accountId);
  if (!matchup) notFound();
  return { accountId, ...matchup };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const { items } = await load(token);
  const title = matchupLabels(...items).join(" vs. ");
  const description = "Which would you pick? Answer this matchup on SongRanker.";
  return {
    title, description, robots: { index: false, follow: false }, referrer: "same-origin",
    openGraph: { title, description, url: `/matchup/${token}` },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function MatchupPage({ params }: Props) {
  const { token } = await params;
  const { accountId, own, sender, items, kind, answer } = await load(token);
  const respond = !own && !answer ? { accountId, token } : undefined;
  const category = kind === "songs" ? "Song" : screenNoun(kind);
  const heading = own ? "Your matchup" : answer ? "Answer sent" : "Which would you pick?";
  const [left, right] = matchupLabels(...items);
  const artists = accountId && !own && answer && kind === "songs"
    ? await getMatchupArtists(accountId, items, answer)
    : [];

  return (
    <div className="mx-auto my-auto w-full max-w-2xl px-4 py-7 text-center sm:px-6 sm:py-10">
      <p className="text-xs font-bold tracking-[0.18em] text-(--accent-soft) uppercase">
        {category} matchup
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-4xl">{heading}</h1>
      {!own && (
        <p role="status" className="mt-2 text-sm wrap-anywhere text-neutral-300">
          {answer ? (
            <>You {answer === "tie" ? "called it a tie" : `picked ${answer === "left" ? left : right}`}. {sender} got your answer.</>
          ) : (
            <><strong>{sender}</strong> sent you this matchup.</>
          )}
        </p>
      )}
      <div className="mt-5">
        <MatchupCards key={`${token}-${accountId}`} kind={kind} items={items} answer={answer} respond={respond}>
          {!accountId && <SignInButton next={`/matchup/${token}`} label="Continue with Google" primary />}
        </MatchupCards>
      </div>
      {accountId && artists.length > 0 && (
        <RankMatchupSongs key={`${token}-${accountId}`} accountId={accountId} artists={artists} />
      )}
      {own || answer ? (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-sm">
          <SendMatchup accountId={accountId} kind={kind} left={items[0]} right={items[1]}
            existingToken={own ? token : undefined} source={own ? "reshare" : "challenge_back"} />
          {!artists.length && (
            <Link href={kind === "songs" ? "/" : `/${kind}`} className="font-semibold text-(--accent-soft) hover:underline">
              Rank your own picks →
            </Link>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-neutral-400">
          Only the sender will see your name and answer. Your rankings stay the same.
        </p>
      )}
      {own && accountId && <SenderReplies token={token} accountId={accountId} />}
    </div>
  );
}

async function SenderReplies({ token, accountId }: { token: string; accountId: string }) {
  const replies = await getMatchupNotifications(accountId, token);
  return (
    <section className="mt-6 text-left">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Recent answers</h2>
        <Link href="/friends" className="text-sm font-medium text-(--accent-soft) hover:underline">
          View in Friends →
        </Link>
      </div>
      {replies.length ? (
        <ViewedReplies accountId={accountId}>
          {replies.map(({ id, kind, name, choice, left, right, unread }) => (
            <li key={id} data-unread={unread ? id : undefined} className="py-3 text-sm wrap-anywhere text-neutral-300">
              <VisibleSocial name={unread ? "matchup_reply_viewed" : "matchup_reply_revisited"} replyId={id} kind={kind} source="matchup" />
              <strong className="text-foreground">{name}</strong>{" "}
              {choice === "tie" ? "called it a tie." : <>picked <strong>{choice === "left" ? left : right}</strong>.</>}
            </li>
          ))}
        </ViewedReplies>
      ) : (
        <p className="mt-2 text-sm text-neutral-400">
          No answers yet. We’ll notify you in Friends when someone picks.
        </p>
      )}
    </section>
  );
}
