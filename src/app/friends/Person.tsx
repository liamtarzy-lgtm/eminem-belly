import Image from "next/image";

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

export function PersonRow({ person, children }: { person: Profile; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 flex-[1_1_8rem] items-center gap-3">
        <FriendAvatar name={person.name} image={person.image} />
        <span className="font-medium wrap-anywhere">{person.name}</span>
      </div>
      {children}
    </li>
  );
}
