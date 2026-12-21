import { rankToScore } from "@/lib/score";
import type { ScreenTitle } from "@/lib/screen/types";
import { Score } from "../ScoreBadge";
import { Poster } from "./Poster";

export function TitleList({
  items,
  edit,
}: {
  items: ScreenTitle[];
  edit?: (item: ScreenTitle) => React.ReactNode;
}) {
  return (
    <ol className="flex flex-col gap-2">
      {items.map((item, index) => (
        <li
          key={item.id}
          className="flex items-center gap-2.5 rounded-xl bg-(--surface) p-2.5 sm:gap-4 sm:px-4"
        >
          <span className="min-w-5 text-center font-mono text-sm text-neutral-400">{index + 1}</span>
          <Poster item={item} size="row" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold wrap-anywhere sm:text-base">{item.title}</p>
            <p className="mt-1 truncate text-xs text-neutral-400">
              {[item.year, ...item.genres.slice(0, 2)].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Score size="sm" score={rankToScore(index + 1, items.length)} />
          {edit?.(item)}
        </li>
      ))}
    </ol>
  );
}
