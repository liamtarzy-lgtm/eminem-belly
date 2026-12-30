import Link from "next/link";
import { Suspense } from "react";
import { getArtistPreview, type CatalogTrack } from "@/lib/deezer";
import type { ListInfo } from "@/lib/lists";
import { fanTarget, fanType } from "@/lib/ranking/fan-type";
import { withDisplayRanks, type RankedSong } from "@/lib/ranking/queries";
import { FanTypeDetails } from "./FanTypeDetails";

type Props = { list: ListInfo } & (
  | { count: number; ranking?: never }
  | { ranking: RankedSong[]; count?: never }
);

// A cold or unavailable sample must never block comparisons or the list.
export function FanType(props: Props) {
  if (props.list.kind !== "artist" || !(props.count ?? props.ranking.length)) return null;
  return (
    <Suspense key={props.list.key} fallback={<div aria-hidden className={props.ranking ? "h-12" : "h-6"} />}>
      <FanResult {...props} />
    </Suspense>
  );
}

async function FanResult({ list, ranking, count }: Props) {
  if (list.kind !== "artist") return null;
  const ranked = count ?? ranking.length;
  const normalTarget = fanTarget(0);
  // A curated catalog doesn't need a network lookup for the progress hint.
  const needSample = ranked >= normalTarget ? !!ranking : !list.curated;
  const sample = needSample ? await sampleFor(list.artist.deezerArtistId) : [];
  const target = fanTarget(sample.length);
  const remaining = target - ranked;

  if (remaining > 0) {
    return (
      <p className="mt-1 flex items-center justify-center gap-2 text-xs leading-5 text-neutral-400 sm:text-sm" role="status">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 -rotate-90 fill-none stroke-2">
          <circle cx="10" cy="10" r="8" className="stroke-(--border)" />
          <circle cx="10" cy="10" r="8" pathLength="1" strokeDasharray={`${ranked / target} 1`} className="stroke-(--accent-soft)" />
        </svg>
        Rank {remaining} more song{remaining === 1 ? "" : "s"} to unlock your fan type
      </p>
    );
  }
  if (!ranking) {
    return (
      <Link href="/list" prefetch={false} className="mt-1 inline-block text-sm font-medium wrap-anywhere text-(--accent-soft) hover:underline">
        See your {list.label} fan type →
      </Link>
    );
  }
  const result = fanType(list.artist, withDisplayRanks(ranking), sample);
  return result && <FanTypeDetails artist={list.label} total={ranked} result={result} />;
}

async function sampleFor(artistId: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getArtistPreview(artistId, 100).catch(() => []),
      new Promise<CatalogTrack[]>((resolve) => { timer = setTimeout(() => resolve([]), 1500); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
