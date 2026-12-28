import Link from "next/link";
import { auth, signOut } from "@/auth";
import { profilePath } from "@/lib/friends/links";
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
    <div className="flex items-center gap-3">
      <Link
        href={profilePath(session.user.id)}
        prefetch={false}
        aria-label="Your profile"
        title="Your profile"
        className="flex items-center gap-2 hover:text-(--accent-soft)"
      >
        <FriendAvatar name={name} image={photos.has(id) ? photos.get(id)! : image} size={28} />
        <span className="hidden max-w-36 truncate text-sm sm:inline">{name}</span>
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
