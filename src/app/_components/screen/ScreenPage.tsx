import { getViewer } from "@/lib/session";
import { screenSharePath } from "@/lib/friends/screen-share";
import { initialPicks } from "@/lib/screen/catalog";
import { getScreenRanking } from "@/lib/screen/data";
import { screenGenre, type ScreenKind } from "@/lib/screen/types";
import { ScreenRanker } from "./ScreenRanker";

export type ScreenPageProps = {
  searchParams: Promise<{ genre?: string; view?: string }>;
};

export async function ScreenPage({ kind, searchParams }: ScreenPageProps & { kind: ScreenKind }) {
  const [viewer, params] = await Promise.all([getViewer(), searchParams]);
  const genre = screenGenre(params.genre);
  const list = params.view === "list";
  const [ranking, picks] = await Promise.all([
    viewer ? getScreenRanking(viewer.userId, kind) : [],
    list ? { items: [], nextOffset: null } : initialPicks(kind, genre),
  ]);
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  return (
    <ScreenRanker
      key={`${kind}-${genre}-${list}`}
      kind={kind}
      genre={genre}
      list={list}
      accountId={accountId}
      sharePath={list && ranking.length && accountId ? screenSharePath(accountId, kind) : null}
      ranking={ranking}
      picks={picks}
    />
  );
}
