import Image from "next/image";

type Profile = { name: string; image: string | null };

export function FriendAvatar({ name, image }: Profile) {
  return image ? (
    <Image src={image} alt="" className="shrink-0 rounded-full" width={40} height={40} unoptimized />
  ) : (
    <div
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--surface-2) font-semibold"
    >
      {name.slice(0, 1).toUpperCase()}
    </div>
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
