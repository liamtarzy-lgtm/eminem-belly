"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { importGoodreads, previewGoodreadsProfile } from "@/lib/books/actions";
import { parseGoodreads } from "@/lib/books/goodreads";
import { bookKey } from "@/lib/books/identity";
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
        const current = new Set(ranking.map(bookKey));
        const matched = result.books.filter((book) => current.has(bookKey(book))).length;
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
          setError(result.error);
          return;
        }
        dialog.current?.close();
        onImported(result.added ? `Added ${result.added} from Goodreads` : "Goodreads ratings updated");
        router.push("/books?view=list");
      } catch {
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
