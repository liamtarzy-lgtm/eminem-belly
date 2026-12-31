import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/db";
import { cachedCatalog, sampleFor } from "@/lib/ranking/fan-service";
import { hasEditorialStyles } from "@/lib/ranking/fan-styles";
import { fanConfig } from "@/lib/ranking/fan-model";
import type { ListInfo } from "@/lib/lists";
import { fanTarget, fanType } from "@/lib/ranking/fan-type";
import { artistPresentation, minimumMusicPicks } from "@/lib/ranking/music-card";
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

  if (remaining > 0 && (!ranking || ranked < minimumMusicPicks)) {
    const preview = !!ranking && target > minimumMusicPicks;
    const left = preview ? minimumMusicPicks - ranked : remaining;
    return (
      <p className="mt-1 flex items-center justify-center gap-2 text-xs leading-5 text-neutral-400 sm:text-sm" role="status">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 -rotate-90 fill-none stroke-2">
          <circle cx="10" cy="10" r="8" className="stroke-(--border)" />
          <circle cx="10" cy="10" r="8" pathLength="1" strokeDasharray={`${ranked / (ranked + left)} 1`} className="stroke-(--accent-soft)" />
        </svg>
        Rank {left} more song{left === 1 ? "" : "s"} to unlock your fan type{preview && " preview"}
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
  const id = list.artist.deezerArtistId;
  const eligible = remaining <= 0 && ranked >= 4 && !hasEditorialStyles(id);
  const catalog = eligible ? await cachedCatalog(db.$client, id) : null;
  const rows = withDisplayRanks(ranking);
  const presentation = artistPresentation(rows, list.artist, fanType(list.artist, rows, sample, catalog));
  const requestId = eligible && !catalog && fanConfig() ? id : undefined;
  // Reset a pending detail view after a reorder, tie or artist change.
  const revision = rows.map(row => row.song.id + "." + row.displayRank).join(",");
  return presentation && <FanTypeDetails key={id + "/" + revision} artist={list.label}
    total={ranked} presentation={presentation} remaining={Math.max(0, remaining)} requestId={requestId} />;
}
