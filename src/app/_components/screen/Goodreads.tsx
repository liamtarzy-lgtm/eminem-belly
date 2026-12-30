"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, useTransition } from "react";
import { track, trackPlacement } from "@/lib/analytics";
import { changeBookMerge, importGoodreads, previewGoodreadsProfile } from "@/lib/books/actions";
import { parseGoodreads } from "@/lib/books/goodreads";
import { duplicateBooks } from "@/lib/books/duplicates";
import type { UndoMerge } from "@/lib/books/merge";
import { bookKey, bookMatchKey } from "@/lib/books/identity";
import type { Audience } from "@/lib/friends/visibility";
import type { ScreenTitle } from "@/lib/screen/types";

export function GoodreadsRating({ rating, compact = false }: { rating?: number | null; compact?: boolean }) {
  if (!rating) return null;
  const text = `You rated this ${rating} ${rating === 1 ? "star" : "stars"} on Goodreads`;
  return (
    <span title={text} className="mt-1 block text-[11px] font-normal text-neutral-400">
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {!compact && "You gave it "}<span className="whitespace-nowrap text-amber-300/90">{rating} ★</span>{" "}
        <span className="whitespace-nowrap">on Goodreads</span>
      </span>
    </span>
  );
}

type Preview = Awaited<ReturnType<typeof parseGoodreads>> & { matched: number; partial?: boolean };

export function GoodreadsImport({ accountId, visibility, ranking, onImported }: {
  accountId: string | null;
  visibility: Audience | null;
  ranking: ScreenTitle[];
  onImported: (summary: string) => void;
}) {
  const router = useRouter();
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [csvMode, setCsvMode] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function switchSource(csv: boolean) {
    setCsvMode(csv);
    setPreview(null);
    setError("");
  }

  function read(csv?: File) {
    setError("");
    setPreview(null);
    start(async () => {
      try {
        if (csv && csv.size > 25 * 1024 * 1024) throw new Error("Choose a CSV smaller than 25 MB.");
        const result = csv ? await parseGoodreads(await csv.text()) : await previewGoodreadsProfile(link.trim());
        if ("error" in result) return setError(result.error);
        const match = bookMatchKey([...ranking, ...result.books]);
        const current = new Set(ranking.map(match));
        const matched = result.books.filter((book) => current.has(match(book))).length;
        setPreview({ ...result, matched });
      } catch (err) {
        setError(csv && err instanceof Error ? err.message : "Couldn’t read those ratings. Try again or use a CSV.");
      }
    });
  }

  function save() {
    if (!preview) return;
    setError("");
    start(async () => {
      try {
        const result = await importGoodreads(accountId, preview.books);
        if ("error" in result) {
          track("ranking_error", { kind: "books", source: "import", reason: "save" });
          setError(result.error);
          return;
        }
        if (result.added) trackPlacement("books", ranking.length + result.added, "books", "import", ranking.length);
        dialog.current?.close();
        onImported(result.added ? `Added ${result.added} from Goodreads` : "Goodreads ratings updated");
        router.push("/books?view=list");
      } catch {
        track("ranking_error", { kind: "books", source: "import", reason: "save" });
        setError("Couldn’t save those ratings. Please try again.");
      }
    });
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={pending}
        onClick={() => {
          setLink("");
          switchSource(false);
          dialog.current?.showModal();
        }}
        className="inline-flex min-h-10 items-center gap-2 rounded-full border border-amber-100/20 bg-amber-100/5 px-3 text-xs font-semibold text-amber-100 hover:bg-amber-100/10 sm:px-4 sm:text-sm"
      >
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14" />
        </svg>
        {ranking.some((book) => book.goodreadsRating) ? "Reimport Goodreads" : "Import from Goodreads"}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        onCancel={(event) => { if (pending && preview) event.preventDefault(); }}
        onClose={() => setPreview(null)}
        className="m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-5 text-sm leading-relaxed text-neutral-300 shadow-2xl backdrop:bg-black/80 sm:p-6"
      >
        <h2 id={title} className="text-xl font-bold tracking-tight text-foreground">Import from Goodreads</h2>
        <p className="mt-2">
          {ranking.length
            ? "Keep your order and update your stars. New books go at the end, sorted by rating."
            : "Your highest ratings come first. Books with the same stars start tied. You can break ties later."}
        </p>
        {!preview && (csvMode ? (
          <div className="mt-4">
            <p>
              On the{" "}
              <a href="https://www.goodreads.com/review/import" target="_blank" rel="noreferrer"
                className="font-semibold text-amber-100 underline underline-offset-2">
                Goodreads desktop site ↗
              </a>, choose <strong>Export Library</strong>. Download the CSV and select it here.
            </p>
            <input
              ref={file}
              aria-label="Goodreads library CSV"
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(event) => {
                const csv = event.target.files?.[0];
                if (csv) read(csv);
                event.target.value = "";
              }}
            />
            <button type="button" disabled={pending} onClick={() => file.current?.click()}
              className="mt-3 w-full rounded-xl border border-dashed border-amber-100/40 bg-amber-100/5 py-3 font-semibold text-amber-100 hover:bg-amber-100/10">
              {pending ? "Reading…" : "Choose Goodreads CSV"}
            </button>
          </div>
        ) : (
          <form className="mt-5" onSubmit={(event) => {
            event.preventDefault();
            if (!pending && link.trim()) read();
          }}>
            <label className="block font-semibold text-foreground">
              Public Goodreads profile
              <input
                className="mt-1.5 block w-full rounded-xl border border-(--border) bg-(--surface-2) px-3 py-2.5 text-base font-normal placeholder:text-neutral-500 focus:border-amber-100/60 focus:outline-none"
                placeholder="goodreads.com/user/show/…"
                inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false}
                value={link} required maxLength={2048} disabled={pending}
                onChange={(event) => { setLink(event.target.value); setError(""); }}
              />
            </label>
            <button type="submit" disabled={pending || !link.trim()}
              className="mt-3 w-full rounded-xl bg-amber-100 py-2.5 font-semibold text-neutral-900 hover:bg-amber-200 disabled:opacity-60">
              {pending ? "Reading your shelf…" : "Preview ratings"}
            </button>
            {pending && <p role="status" className="mt-2 text-xs">Large shelves can take a few seconds.</p>}
          </form>
        ))}
        {!preview && (
          <button type="button" disabled={pending} onClick={() => switchSource(!csvMode)}
            className="mt-1 py-2 text-xs font-semibold text-amber-100 hover:underline">
            {csvMode ? "Use a public profile link instead" : "Private or large library? Use a Goodreads CSV"}
          </button>
        )}
        {preview && (
          <div className="mt-4" role="status">
            {preview.partial && (
              <p className="mb-3 rounded-xl border border-amber-100/20 bg-amber-100/5 p-3 text-xs text-amber-100">
                Goodreads limits public results. Some books may be missing.{" "}
                <button type="button" disabled={pending} onClick={() => switchSource(true)}
                  className="font-semibold underline underline-offset-2">Use a CSV for your full library</button>
              </p>
            )}
            <p className="font-semibold text-foreground">
              {preview.books.length} rated {preview.books.length === 1 ? "book" : "books"}
              {preview.skipped > 0 && <span className="font-normal text-neutral-400"> · {preview.skipped} skipped</span>}
            </p>
            <ul className="my-2 space-y-1 text-xs">
              {preview.books.slice(0, 3).map((book) => (
                <li key={bookKey(book)} className="flex items-center justify-between gap-2">
                  <span className="truncate">{book.title} · {book.author}</span>
                  <span className="shrink-0 text-amber-300">{book.rating} ★</span>
                </li>
              ))}
            </ul>
            {ranking.length > 0 && (
              <p>
                Your order stays intact. We’ll update stars on {preview.matched} existing
                {preview.matched === 1 ? " book" : " books"} and add {preview.books.length - preview.matched} at the end.
              </p>
            )}
            <button type="button" disabled={pending} onClick={() => switchSource(csvMode)}
              className="mt-1 py-1.5 text-xs font-semibold text-amber-100 hover:underline">
              {csvMode ? "Choose another CSV" : "Change profile link"}
            </button>
          </div>
        )}
        <p className="mt-3 text-xs leading-relaxed text-neutral-400">
          {visibility === "public" ? "Your book list is public and can appear in search results."
            : visibility === "private" ? "Only you can see your book list."
              : visibility === "unlisted" ? "Friends and anyone with the link can see your book list."
                : "Your list is private until you sign in. New lists are public by default after sign-in."}{" "}
          {!accountId && "You’ll need Google sign-in to view the full list. "}
          Your stars stay private. Reviews and notes aren’t saved.
        </p>
        {error && <p className="mt-3 text-(--accent-soft)" role="alert">{error}</p>}
        <div className="mt-5 flex justify-end gap-3 font-semibold">
          <button type="button" className="rounded-full px-4 py-2.5 hover:bg-(--surface-2)"
            disabled={pending && !!preview} onClick={() => dialog.current?.close()}>Cancel</button>
          {preview && (
            <button type="button" disabled={pending} onClick={save}
              className="rounded-full bg-(--accent) px-5 py-2.5 text-white disabled:opacity-60">
              {pending ? "Importing…" : preview.partial ? `Import ${preview.books.length} books` : "Import ratings"}
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}

// Only shown to the owner when a previous import looks like a second copy.
export function BookDuplicates({ ranking, accountId }: {
  ranking: ScreenTitle[];
  accountId: string | null;
}) {
  const [undo, setUndo] = useState<UndoMerge | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const pairs = useMemo(() => duplicateBooks(ranking), [ranking]);
  if (!pairs.length && !undo && !error) return null;

  function update(request: Parameters<typeof changeBookMerge>[1]) {
    setError("");
    start(async () => {
      try {
        const result = await changeBookMerge(accountId, request);
        if (!result) {
          track("ranking_error", { kind: "books", source: "list", reason: "save" });
          setUndo(null);
          setError("Your list changed. Check the latest ranking before merging.");
        } else {
          if (request.action === "undo") track("ranking_undo", { kind: "books", source: "list" });
          setUndo(result === true ? null : result);
        }
      } catch {
        track("ranking_error", { kind: "books", source: "list", reason: "save" });
        setError("Couldn’t update the list. Refresh and try again.");
      }
    });
  }

  return (
    <div className="mt-3 rounded-xl border border-amber-100/15 bg-amber-100/5 px-4 py-3 text-sm text-neutral-300">
      {undo && (
        <div role="status" className="flex items-center justify-between gap-3">
          Merged both copies and kept your stars.
          <button type="button" className="font-semibold text-amber-100 hover:underline" disabled={pending}
            onClick={() => update({ action: "undo", ...undo })}>Undo</button>
        </div>
      )}
      {pairs.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-amber-100">
            {pairs.length === 1 ? "Review a possible duplicate" : `Review ${pairs.length} possible duplicates`}
          </summary>
          {pairs.map(({ keep, imported, stars }) => (
            <div key={keep.id} className="mt-3 border-t border-amber-100/10 pt-3">
              <p>Keep <strong>{keep.title}</strong> by {keep.author} in its current spot and move the {stars} ★
                rating from <strong>{imported.title}</strong> to it. The second copy will leave your list.</p>
              <button type="button" className="mt-2 min-h-10 rounded-full bg-amber-100 px-4 font-semibold text-neutral-900 disabled:opacity-60"
                disabled={pending} onClick={() => update({ action: "merge", keep: keep.id, imported: imported.id, rating: stars })}>
                Merge copies
              </button>
            </div>
          ))}
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
