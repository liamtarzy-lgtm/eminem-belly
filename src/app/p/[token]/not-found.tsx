import Link from "next/link";

export default function LinkUnavailable() {
  return (
    <div className="mx-auto max-w-md px-6 py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Profile link unavailable</h1>
      <p className="mt-2 text-sm text-neutral-400">This link is incorrect or has been turned off.</p>
      <Link href="/" className="mt-5 inline-block font-medium text-(--accent-soft) hover:underline">
        Open SongRanker →
      </Link>
    </div>
  );
}
