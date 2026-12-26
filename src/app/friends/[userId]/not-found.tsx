import Link from "next/link";

export default function ProfileNotFound() {
  return (
    <div className="mx-auto max-w-md px-6 py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Profile not found</h1>
      <p className="mt-2 text-sm text-neutral-400">You can only view your own profile and profiles of friends.</p>
      <Link href="/friends" className="mt-5 inline-block font-medium text-(--accent-soft) hover:underline">
        ← Friends
      </Link>
    </div>
  );
}
