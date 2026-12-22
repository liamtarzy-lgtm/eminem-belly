import { getViewer } from "@/lib/session";
import { getCurrentList, getUserArtists, hasMusicList } from "@/lib/lists";
import { ListBar } from "./ListBar";
import { ListSwitcherMenu } from "./ListSwitcherMenu";

// Category links are available even before a visitor picks their first artist.
export async function ListSwitcher() {
  const viewer = await getViewer();
  if (!viewer || !(await hasMusicList(viewer.userId))) return <ListBar />;
  const [current, artists] = await Promise.all([
    getCurrentList(),
    getUserArtists(viewer.userId),
  ]);
  // Always offer the list you're on, even before it's been recorded.
  const mine = [
    ...(current.kind === "artist" && !artists.some((a) => a.id === current.artist.id)
      ? [current.artist]
      : []),
    ...artists,
  ];
  const allPictures = mine.map((a) => a.pictureUrl).filter((p): p is string => !!p);
  return (
    <ListBar>
      <ListSwitcherMenu
        current={{
          key: current.key,
          label: current.label,
          pictures:
            current.kind === "artist"
              ? current.artist.pictureUrl
                ? [current.artist.pictureUrl]
                : []
              : allPictures,
        }}
        artists={mine.map((a) => ({
          key: `a:${a.id}`,
          label: a.name,
          pictures: a.pictureUrl ? [a.pictureUrl] : [],
        }))}
        allPictures={allPictures}
      />
    </ListBar>
  );
}
