import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-6 py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-2 text-sm text-neutral-400">
        This link may be out of date. Pick an artist to start ranking, or go back home.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm font-semibold">
        <Link href="/" className="rounded-full bg-(--accent) px-5 py-2.5 text-white hover:bg-(--accent-soft)">
          Go home
        </Link>
        <Link
          href="/artists"
          prefetch={false}
          className="rounded-full border border-(--border) bg-(--surface) px-5 py-2.5 hover:border-(--accent-soft)"
        >
          Browse artists
        </Link>
      </div>
    </div>
  );
}
