import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SendMatchup } from "@/app/_components/SendMatchup";
import { resolveMatchupItems } from "@/lib/matchups/items";
import { isScreenKind } from "@/lib/screen/types";
import { requireAccountId } from "@/lib/session";
import { MatchupCards } from "../MatchupCards";

export const metadata: Metadata = {
  title: "Send a matchup", robots: { index: false, follow: false }, referrer: "same-origin",
};

// A guest's comparison may live only in a dialog, or change when /claim
// merges their lists. Resume the exact pair after sign-in without a GET write.
export default async function NewMatchup({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { kind, left, right } = await searchParams;
  if ((kind !== "songs" && !isScreenKind(kind)) || typeof left !== "string" || typeof right !== "string" ||
      left.length > 64 || right.length > 64) notFound();
  const accountId = await requireAccountId(`/matchup/new?${new URLSearchParams({ kind, left, right })}`);
  const items = await resolveMatchupItems(kind, left, right);
  if (!items) notFound();
  return (
    <div className="mx-auto my-auto w-full max-w-2xl px-4 py-8 text-center sm:px-6">
      <h1 className="mb-6 text-2xl font-bold tracking-tight sm:text-4xl">Ask a friend to pick</h1>
      <MatchupCards kind={kind} items={items} />
      <div className="mt-6 flex justify-center">
        <SendMatchup accountId={accountId} kind={kind} left={items[0]} right={items[1]} />
      </div>
    </div>
  );
}
