"use client";

import { useId, useRef, useState, useTransition } from "react";

type Props = {
  label: string;
  scope?: string;
  hasRatings?: boolean;
  count: number;
  onConfirm: () => Promise<void>;
};

export function RerankAll({ label, scope, count, hasRatings, onConfirm }: Props) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  if (count < 2) return null;

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm text-neutral-400">
      Not happy with your list?
      <button
        type="button"
        className="py-2 font-semibold text-(--accent-soft) hover:underline"
        aria-haspopup="dialog"
        onClick={() => {
          setError("");
          dialog.current?.showModal();
        }}
      >
        Rerank all {label}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        onCancel={(event) => { if (pending) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-(--border) bg-(--surface) p-6 text-left text-foreground shadow-2xl backdrop:bg-black/80"
      >
        <h2 id={title} className="text-xl font-bold tracking-tight">Rerank all {count} {label}?</h2>
        <p className="mt-3 leading-relaxed text-neutral-300">
          Are you sure? This will permanently erase all rankings and ties
          {scope ? <> in <strong className="text-foreground">{scope}</strong></> : " on this list"}.
          {" "}You’ll compare the same {label} again, two at a time.
          {hasRatings && " Your Goodreads stars will stay."}
        </p>
        {error && <p role="alert" className="mt-3 text-(--accent-soft)">{error}</p>}
        <div className="mt-6 flex flex-wrap justify-end gap-2 font-semibold">
          <button
            type="button"
            className="rounded-full border border-(--border) px-4 py-2.5 hover:bg-(--surface-2)"
            onClick={() => dialog.current?.close()}
            disabled={pending}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => start(async () => {
              setError("");
              try {
                await onConfirm();
                dialog.current?.close();
              } catch (err) {
                setError(err instanceof Error ? err.message : "Couldn’t start reranking. Please try again.");
              }
            })}
            className="rounded-full bg-(--accent) px-4 py-2.5 text-white disabled:opacity-60"
          >
            {pending ? "Starting…" : "Erase and rerank"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
