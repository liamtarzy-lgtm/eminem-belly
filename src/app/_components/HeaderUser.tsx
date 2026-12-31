import Link from "next/link";
import { auth, signOut } from "@/auth";
import { profilePath, tasteCardPath } from "@/lib/friends/links";
import { profileIdentity } from "@/lib/friends/requests";
import { profilePhotos } from "@/lib/friends/profile-settings";
import { FriendAvatar } from "../friends/Person";
import { HeaderSignIn } from "./HeaderNav";

export async function HeaderUser() {
  const session = await auth();
  if (!session?.user?.id) return <HeaderSignIn />;
  const { name, image } = profileIdentity(session.user.name ?? null, session.user.image ?? null);
  const id = session.user.id;
  const photos = await profilePhotos([id]);

  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <Link
        href={tasteCardPath(id)}
        prefetch={false}
        className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[#ffe681]/25 bg-[#ffe681]/8 px-2 text-xs font-semibold whitespace-nowrap text-[#ffe681] hover:bg-[#ffe681]/15 sm:px-3"
      >
        <span aria-hidden="true" className="max-[350px]:hidden">✦</span> Taste card
      </Link>
      <Link
        href={profilePath(session.user.id)}
        prefetch={false}
        aria-label="Your profile"
        title="Your profile"
        className="flex items-center gap-2 hover:text-(--accent-soft)"
      >
        <FriendAvatar name={name} image={photos.has(id) ? photos.get(id)! : image} size={28} />
        <span className="hidden max-w-36 truncate text-sm sm:max-md:inline lg:inline">{name}</span>
      </Link>
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/" });
        }}
      >
        <button
          type="submit"
          className="-my-2 -mr-2 cursor-pointer p-2 text-xs text-(--muted) hover:text-(--accent-soft)"
        >
          sign out
        </button>
      </form>
    </div>
  );
}
