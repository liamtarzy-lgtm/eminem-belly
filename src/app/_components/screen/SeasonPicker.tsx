"use client";

import { useEffect, useRef, useState } from "react";
import { withScreenRanks } from "@/lib/screen/placement";
import { baseScreenId, seasonOptions } from "@/lib/screen/seasons";
import type { ScreenTitle } from "@/lib/screen/types";
import { Poster, SeasonCredit } from "./Poster";

export function SeasonPicker({
  item,
  ranking,
  queue,
  edit,
  showRanks,
  onPick,
  onCancel,
}: {
  item: ScreenTitle;
  ranking: ScreenTitle[];
  queue: ScreenTitle[];
  edit: boolean;
  showRanks: boolean;
  onPick: (selection: ScreenTitle, replaceId?: string) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<ScreenTitle>();
  const options = seasonOptions(item);
  const series = options[0];
  const existing = withScreenRanks(ranking).filter((row) => baseScreenId(row.id) === series.id);
  // Editing replaces just the chosen entry. Searching again adds another
  // season, unless the entire series is already on the list.
  const current = existing.find((row) => row.id === (edit ? item.id : series.id));
  const waiting = new Set(queue.filter((row) => baseScreenId(row.id) === series.id).map((row) => row.id));
  const allowSeries = (!waiting.size || waiting.has(series.id)) &&
    (!existing.length || (current && existing.length === 1));

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="season-heading"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-0 text-foreground shadow-xl backdrop:bg-black/80"
    >
      <div className="flex max-h-[89dvh] flex-col">
        <header className="flex items-center gap-3 p-5 pb-4">
          <Poster item={series} size="row" />
          <div className="min-w-0 flex-1">
            <h2 id="season-heading" className="text-xl font-bold tracking-tight wrap-anywhere">
              {series.title}
            </h2>
            <p className="mt-1 text-sm text-neutral-400">
              {current
                ? showRanks ? `Keep your #${current.rank} spot${current.tied ? " and tie" : ""}.` : "Keep your current spot."
                : existing.length
                  ? "Rank another season."
                  : "Rank the whole series or a single season."}
            </p>
          </div>
          <button
            type="button"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-white/5 text-xl"
            aria-label="Close seasons"
            onClick={onCancel}
          >
            ×
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-3 pb-3">
          {options.map((option, index) => {
            if (index === 0 && !allowSeries) return null;
            if (index > 0 && waiting.has(series.id)) return null;
            const ranked = existing.find((row) => row.id === option.id);
            const active = selected?.id === option.id;
            const label = index === 0 ? "Entire series" : option.title.slice(series.title.length + 3);
            return (
              <button
                key={option.id}
                type="button"
                disabled={!!ranked || (!!current && waiting.has(option.id))}
                onClick={() => (current ? setSelected(option) : onPick(option))}
                aria-pressed={current ? active : undefined}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-transparent px-2 py-1.5 text-left text-sm enabled:cursor-pointer enabled:hover:bg-white/5 disabled:text-neutral-400 aria-pressed:border-(--accent-soft)/50 aria-pressed:bg-(--accent)/10"
              >
                <Poster item={option} size="option" />
                <span className="flex-1 font-medium">{label}</span>
                <span className="shrink-0 text-xs text-neutral-400 tabular-nums">
                  {ranked ? (
                    showRanks ? `#${ranked.rank} · Ranked` : "Ranked"
                  ) : waiting.has(option.id) ? (
                    "Awaiting rank"
                  ) : active ? (
                    <span className="text-(--accent-soft)">✓</span>
                  ) : index ? (
                    option.year
                  ) : (
                    "All seasons"
                  )}
                </span>
              </button>
            );
          })}
          <SeasonCredit items={options} />
        </div>
        {current && (
          <footer className="border-t border-(--border) p-4">
            <button
              type="button"
              disabled={!selected}
              onClick={() => selected && onPick(selected, current.id)}
              className="w-full rounded-lg bg-(--accent) px-4 py-3 text-sm font-semibold text-white enabled:hover:bg-red-700 disabled:bg-(--surface-2) disabled:text-neutral-400"
            >
              {selected
                ? selected.id === series.id
                  ? "Switch to entire series"
                  : `Switch to season ${selected.id.split(":s")[1]}`
                : "Select a replacement"}
            </button>
          </footer>
        )}
      </div>
    </dialog>
  );
}
