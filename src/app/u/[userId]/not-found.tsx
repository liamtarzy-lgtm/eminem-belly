import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-6 py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Page unavailable</h1>
      <p className="mt-2 text-sm text-neutral-400">This page is private or no longer exists.</p>
      <Link href="/" className="mt-5 inline-block font-medium text-(--accent-soft) hover:underline">Go to SongRanker →</Link>
    </div>
  );
}
