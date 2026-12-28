"use client";

import Link from "next/link";

export default function ErrorPage({ unstable_retry }: { unstable_retry: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-md px-6 py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
      <p className="mt-2 text-sm text-neutral-400">This page didn’t load. Please try again.</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm font-semibold">
        <button
          type="button"
          onClick={() => unstable_retry()}
          className="cursor-pointer rounded-full bg-(--accent) px-5 py-2.5 text-white hover:bg-(--accent-soft)"
        >
          Try again
        </button>
        <Link
          href="/"
          className="rounded-full border border-(--border) bg-(--surface) px-5 py-2.5 hover:border-(--accent-soft)"
        >
          Go home
        </Link>
      </div>
    </div>
  );
}
