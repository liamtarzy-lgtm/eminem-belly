import { getViewer } from "@/lib/session";
import { screenSharePath } from "@/lib/friends/screen-share";
import { initialPicks } from "@/lib/screen/catalog";
import { getScreenRanking } from "@/lib/screen/data";
import { screenGenre, screenListView, type ScreenKind } from "@/lib/screen/types";
import { FriendsWhoRanked } from "../FriendsWhoRanked";
import { ScreenRanker } from "./ScreenRanker";

export type ScreenPageProps = {
  searchParams: Promise<{ genre?: string; view?: string }>;
};

export async function ScreenPage({ kind, searchParams }: ScreenPageProps & { kind: ScreenKind }) {
  const [viewer, params] = await Promise.all([getViewer(), searchParams]);
  const genre = screenGenre(params.genre);
  const view = screenListView(params.view);
  const [ranking, picks] = await Promise.all([
    viewer ? getScreenRanking(viewer.userId, kind) : [],
    view ? { items: [], nextOffset: null } : initialPicks(kind, genre),
  ]);
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  return (
    <ScreenRanker
      key={`${kind}-${genre}-${view}`}
      kind={kind}
      genre={genre}
      view={view}
      accountId={accountId}
      sharePath={view && ranking.length && accountId ? screenSharePath(accountId, kind) : null}
      ranking={ranking}
      picks={picks}
    >
      <FriendsWhoRanked list={kind} label={kind === "shows" ? "TV shows" : "movies"} />
    </ScreenRanker>
  );
}
