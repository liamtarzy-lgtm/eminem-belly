import { auth } from "@/auth";
import { getCurrentList, getUserArtists } from "@/lib/lists";
import { ListSwitcherMenu } from "./ListSwitcherMenu";

// Server wrapper: which list you're on + the artists you've picked.
export async function ListSwitcher() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const [current, artists] = await Promise.all([
    getCurrentList(),
    getUserArtists(userId),
  ]);
  return (
    <ListSwitcherMenu
      current={{
        key: current.key,
        label: current.label,
        picture: current.kind === "artist" ? current.artist.pictureUrl : null,
      }}
      artists={[
        // Always offer the list you're on, even before it's been recorded.
        ...(current.kind === "artist" && !artists.some((a) => a.id === current.artist.id)
          ? [current.artist]
          : []),
        ...artists,
      ].map((a) => ({
        key: `a:${a.id}`,
        label: a.name,
        picture: a.pictureUrl,
      }))}
    />
  );
}
