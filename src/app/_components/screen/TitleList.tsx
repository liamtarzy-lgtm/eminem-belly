import { rankToScore } from "@/lib/score";
import { withScreenRanks } from "@/lib/screen/placement";
import type { ScreenKind, ScreenTitle } from "@/lib/screen/types";
import { Score } from "../ScoreBadge";
import { Poster, SeasonCredit } from "./Poster";
import { TrailerButton } from "./ScreenPreview";

export function TitleList({
  kind,
  items,
  viewerAction,
  edit,
}: {
  kind: ScreenKind;
  items: ScreenTitle[];
  viewerAction?: (item: ScreenTitle) => React.ReactNode;
  edit?: (item: ScreenTitle) => React.ReactNode;
}) {
  return (
    <>
      <ol className="flex flex-col gap-2">
        {withScreenRanks(items).map((item) => (
          <li
            key={item.id}
            className="flex items-center gap-2.5 rounded-xl bg-(--surface) p-2.5 sm:gap-4 sm:px-4"
          >
            <span className="min-w-7 text-center font-mono text-sm text-neutral-400">
              {item.tied ? (
                <span className="text-(--accent-soft)">
                  <span className="sr-only">Tied for </span>
                  <span aria-hidden>T-</span>
                  {item.rank}
                </span>
              ) : (
                item.rank
              )}
            </span>
            <div className="relative shrink-0">
              <Poster item={item} size="row" />
              <TrailerButton kind={kind} item={item} className="inset-0 m-auto" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold wrap-anywhere sm:text-base">{item.title}</p>
              <p className="mt-1 truncate text-xs text-neutral-400">
                {[item.year, ...item.genres.slice(0, 2)].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end">
              <Score size="sm" score={rankToScore(item.rank, items.length)} />
              {viewerAction?.(item)}
            </div>
            {edit?.(item)}
          </li>
        ))}
      </ol>
      <SeasonCredit items={items} />
    </>
  );
}
