"use client";

import { useEffect, useState, type Ref } from "react";

export const rankButtonClass =
  "mt-1 inline-flex min-h-8 items-center justify-center rounded-full border border-(--accent)/40 bg-(--accent)/10 px-2.5 text-xs font-semibold whitespace-nowrap text-(--accent-soft) hover:bg-(--accent)/20 disabled:opacity-60";

// The triggering button can be disabled or replaced during a comparison.
export function restoreFocus(el: HTMLElement | null) {
  el?.focus({ preventScroll: true });
}

export function ViewerRank({ rank, title, ref, disabled, onClick, status }: {
  rank?: number;
  title: string;
  ref?: Ref<HTMLButtonElement>;
  disabled: boolean;
  onClick: () => void;
  status?: string;
}) {
  const [showStatus, setShowStatus] = useState(false);
  useEffect(() => {
    if (!showStatus) return;
    const timer = setTimeout(() => setShowStatus(false), 3500);
    return () => clearTimeout(timer);
  }, [showStatus]);

  return (
    <span className="relative inline-flex">
      <button
        ref={ref}
        type="button"
        aria-label={rank ? `Re-rank ${title}, currently #${rank}` : `Re-rank ${title}`}
        title={`Re-rank ${title}`}
        aria-haspopup={status ? undefined : "dialog"}
        className="mt-1 inline-flex min-h-8 min-w-16 cursor-pointer items-center justify-center gap-1 rounded-full border border-(--border) bg-white/5 px-1 text-xs leading-tight font-semibold whitespace-nowrap text-neutral-200 tabular-nums hover:border-(--accent-soft) hover:text-(--accent-soft) disabled:opacity-60"
        disabled={disabled}
        onClick={status ? () => setShowStatus(true) : onClick}
        onBlur={() => setShowStatus(false)}
      >
        <span>{rank ? `You #${rank}` : "Re-rank"}</span>
        <span aria-hidden className="text-(--accent-soft)">↻</span>
      </button>
      {showStatus && status && (
        <span role="status" className="fixed bottom-6 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-xl border border-(--border) bg-(--surface-2) px-4 py-3 text-center text-sm text-foreground shadow-xl">
          {status}
        </span>
      )}
    </span>
  );
}
