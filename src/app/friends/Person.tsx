import Image from "next/image";
import Link from "next/link";

type Profile = { name: string; image: string | null };

export function FriendAvatar({ name, image, size = 40 }: Profile & { size?: number }) {
  return image ? (
    <Image src={image} alt="" className="aspect-square shrink-0 rounded-full object-cover" width={size} height={size} unoptimized referrerPolicy="no-referrer" />
  ) : (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      className="flex shrink-0 items-center justify-center rounded-full bg-(--surface-2) font-semibold"
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function PersonRow({ person, children }: { person: Profile & { publicHref?: string }; children: React.ReactNode }) {
  const identity = (
    <>
      <FriendAvatar name={person.name} image={person.image} />
      <span className="min-w-0 font-medium wrap-anywhere">
        {person.name}
        {person.publicHref && <span className="block text-xs text-(--accent-soft) group-hover:underline">View rankings →</span>}
      </span>
    </>
  );
  const classes = "group flex min-w-0 flex-[1_1_8rem] items-center gap-3";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      {person.publicHref
        ? <Link href={person.publicHref} prefetch={false} className={classes}>{identity}</Link>
        : <div className={classes}>{identity}</div>}
      {children}
    </li>
  );
}
