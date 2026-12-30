import Link from "next/link";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { getRanking, withDisplayRanks } from "@/lib/ranking/queries";
import { getEminemListKey, getSharedMusicList, type ListInfo } from "@/lib/lists";
import { rankToScore, formatScore, scoreClasses } from "@/lib/score";
import { SITE_NAME } from "@/lib/site";
import { parseRequestRef } from "@/lib/friends/invitation";
import { getViewerRanks } from "@/lib/friends/comparison";
import { getViewer } from "@/lib/session";
import { openMusicPath, publicProfilePath, rankingPath } from "@/lib/friends/links";
import { profileIdentity } from "@/lib/friends/requests";
import { getVisibility } from "@/lib/friends/visibility";
import { SongImage } from "../../_components/SongImage";
import { SharedSongRank, SharedSongControls } from "./SharedSongRank";
import { FriendRequest } from "./FriendRequest";
import { PlaylistButton } from "../../_components/PlaylistButton";

export const dynamic = "force-dynamic";

type View = "list" | "tiers";
type SharedSongs = (ReturnType<typeof withDisplayRanks>[number] & { viewerRank?: number | null })[];

const TIERS = [
  { letter: "S", minPct: 0.0, maxPct: 0.1, label: "Untouchable", color: "#facc15" },
  { letter: "A", minPct: 0.1, maxPct: 0.25, label: "Heat", color: "#fb923c" },
  { letter: "B", minPct: 0.25, maxPct: 0.5, label: "Solid", color: "#dc2626" },
  { letter: "C", minPct: 0.5, maxPct: 0.75, label: "OK", color: "#a3a3a3" },
  { letter: "D", minPct: 0.75, maxPct: 0.9, label: "Skip", color: "#525252" },
  { letter: "F", minPct: 0.9, maxPct: 1.01, label: "Mid", color: "#404040" },
];

function listQuery(list: ListInfo, eminemKey: string): string {
  return list.key === eminemKey ? "" : `list=${encodeURIComponent(list.key)}`;
}

const sharedMusic = cache(async (userId: string, raw: string | undefined) => {
  const [list, eminemKey] = await Promise.all([getSharedMusicList(raw), getEminemListKey()]);
  const visibility = await getVisibility(userId, list.key);
  if (visibility.audience === "private") notFound();
  const [person, ranking] = await Promise.all([
    db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get(),
    getRanking(userId, list.key),
  ]);
  if (!person || !ranking.length) notFound();
  const user = profileIdentity(person.name, null);
  return { list, eminemKey, visibility, user, ranking };
});

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ list?: string; request?: string }>;
}) {
  const { userId } = await params;
  const sp = await searchParams;
  const { list, eminemKey, visibility, user, ranking } = await sharedMusic(userId, sp.list);
  const who = user.name;
  const q = listQuery(list, eminemKey);
  const sharePath = `${encodeURIComponent(userId)}${q ? `?${q}` : ""}`;
  const url = `/share/${sharePath}`;
  const ogImage = `/api/og/${sharePath}`;
  const title = list.kind === "all" ? `${who}’s favorite songs` : `${who}’s ${list.label} song ranking`;
  const description = `${ranking.length} ranked · ${ranking.slice(0, 3).map(({ song }) => song.title).join(" · ")}`;
  const index = visibility.audience === "public" && sp.request === undefined &&
    (sp.list === undefined || sp.list === list.key);
  return {
    title,
    description,
    robots: { index, follow: index },
    alternates: { canonical: url },
    openGraph: {
      url,
      siteName: SITE_NAME,
      title,
      description,
      images: [{ url: ogImage, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function SharePage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ view?: string; list?: string; all?: string; request?: string; via?: string }>;
}) {
  const { userId } = await params;
  const sp = await searchParams;
  const viewer = await getViewer();
  if (viewer && !viewer.isGuest && viewer.userId === userId) {
    const list = await getSharedMusicList(sp.list);
    redirect(openMusicPath(list.key, sp.view === "tiers" ? "tiers" : "list"));
  }
  const { list, eminemKey, user, visibility, ranking } = await sharedMusic(userId, sp.list);
  const listParam = listQuery(list, eminemKey);
  const requestRef = parseRequestRef(sp.request);
  const requestParam = requestRef ? `request=${requestRef}` : "";
  const q = [listParam, requestParam].filter(Boolean).join("&");
  const view: View = sp.view === "tiers" ? "tiers" : "list";
  // Old "?view=full" links open with everything shown.
  const showAll = sp.all === "1" || sp.view === "full";
  const viewParam = view === "tiers" ? "view=tiers" : showAll ? "all=1" : "";
  const href = (query: string) => {
    const params = [query, viewParam].filter(Boolean).join("&");
    return rankingPath(userId) + (params ? `?${params}` : "");
  };

  const viewerRanks = await getViewerRanks(viewer, userId, list.key);
  const total = ranking.length;
  const ranked = withDisplayRanks(ranking).map((item) => ({
    ...item,
    viewerRank: viewerRanks?.get(item.song.id),
  }));

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-6 text-center">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-(--accent-soft)">
          {SITE_NAME}
        </div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight wrap-anywhere sm:text-4xl">
          {visibility.profile === "public" ? (
            <Link href={publicProfilePath(userId)} className="hover:underline">{user.name}</Link>
          ) : user.name}&apos;s{" "}
          {list.kind === "all" ? "all-artist" : list.label} ranking
        </h1>
        {total > 0 && (
          <div className="mt-1 text-sm text-(--muted)">
            from {total} song{total === 1 ? "" : "s"} ranked
          </div>
        )}
      </header>

      <FriendRequest
        senderId={userId}
        name={user.name}
        listKey={list.key}
        view={view}
        sharedLink={sp.via === "share"}
        requestRef={requestRef}
        publicHref={href(listParam)}
        requestHref={href(q)}
      />

      <ShareTabs userId={userId} active={view} q={q} />

      {viewer && !viewer.isGuest && total > 0 && (
        <div className="mb-4">
          <PlaylistButton
            key={userId + list.key + viewParam}
            accountId={viewer.userId}
            name={`${user.name} · ${list.label}`}
            songs={view === "list" && !showAll ? ranked.slice(0, 10) : ranked}
          />
        </div>
      )}

      <SharedSongControls
        ownerId={userId}
        accountId={viewer && !viewer.isGuest ? viewer.userId : null}
        listKey={list.key}
        enabled={viewerRanks !== null}
        solo={viewerRanks?.size === 1}
      >
        {view === "list" ? (
          <>
            <Top10View ranked={ranked} total={total} />
            {total > 10 &&
              (showAll ? (
                <div id="rest" className="mt-2">
                  <FullView ranked={ranked.slice(10)} total={total} />
                </div>
              ) : (
                <Link
                  href={`${rankingPath(userId)}?${[q, "all=1"].filter(Boolean).join("&")}#rest`}
                  scroll={false}
                  className="mt-4 flex w-full items-center justify-center rounded-xl border border-(--border) bg-(--surface) py-3 text-sm font-semibold text-(--accent-soft) hover:border-(--accent-soft)"
                >
                  Show all {total} songs ↓
                </Link>
              ))}
          </>
        ) : (
          <TiersView ranked={ranked} total={total} />
        )}
      </SharedSongControls>

      <footer className="mt-10 text-center text-xs text-(--muted)">
        Made with{" "}
        <Link href="/" className="text-(--accent-soft) hover:underline">
          {SITE_NAME}
        </Link>{" "}
        — rank your favorite artists yourself.
      </footer>
    </div>
  );
}

function ShareTabs({ userId, active, q }: { userId: string; active: View; q: string }) {
  const tabs: { view: View; label: string }[] = [
    { view: "list", label: "Ranking" },
    { view: "tiers", label: "Tiers" },
  ];
  return (
    <div className="mb-5 flex justify-center">
      <div className="flex items-center gap-1 rounded-full border border-(--border) bg-(--surface) p-1 text-sm">
        {tabs.map((t) => {
          const qs = [t.view === "list" ? "" : `view=${t.view}`, q].filter(Boolean).join("&");
          const href = rankingPath(userId) + (qs ? `?${qs}` : "");
          const isActive = t.view === active;
          return (
            <Link
              key={t.view}
              href={href}
              className={
                isActive
                  ? "rounded-full bg-(--accent) px-4 py-1.5 font-semibold text-white"
                  : "rounded-full px-4 py-1.5 text-(--muted) hover:text-foreground"
              }
            >
              {t.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function Top10View({
  ranked,
  total,
}: {
  ranked: SharedSongs;
  total: number;
}) {
  const top10 = ranked.slice(0, 10);
  return (
    <ol className="flex flex-col gap-2">
      {top10.map(({ displayRank, song, viewerRank }, idx) => {
        const score = rankToScore(displayRank, total);
        const isTop = idx === 0;
        return (
          <li
            key={song.id}
            className={`flex items-center gap-3 rounded-xl border p-3 sm:gap-4 sm:p-4 ${
              isTop
                ? "border-(--accent) bg-gradient-to-r from-(--accent)/10 to-transparent"
                : "border-(--border) bg-(--surface)"
            }`}
          >
            <div
              className={`w-6 shrink-0 text-center font-mono text-xl font-bold sm:w-10 sm:text-2xl ${
                isTop ? "text-(--accent-soft)" : "text-(--muted)"
              }`}
            >
              {displayRank}
            </div>
            <div className={isTop ? "shrink-0 max-sm:*:size-14" : "shrink-0"}>
              <SongImage song={song} size={isTop ? "md" : "sm"} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 font-semibold wrap-anywhere sm:text-lg">{song.title}</div>
              <div className="truncate text-sm text-(--muted)">
                {song.primaryArtist}
                {song.album && (
                  <span className="text-(--muted)/70"> · {song.album}</span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end">
              <span className="font-mono text-xl font-bold tabular-nums sm:text-2xl">
                {formatScore(score)}
              </span>
              <SharedSongRank rank={viewerRank} songId={song.id} title={song.title} primaryArtist={song.primaryArtist} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function FullView({
  ranked,
  total,
}: {
  ranked: SharedSongs;
  total: number;
}) {
  return (
    <ol className="flex flex-col gap-1">
      {ranked.map(({ displayRank, song, viewerRank }) => {
        const score = rankToScore(displayRank, total);
        const c = scoreClasses(score);
        return (
          <li
            key={song.id}
            className="flex items-center gap-3 rounded-lg border border-(--border) bg-(--surface) p-2"
          >
            <div className="w-8 shrink-0 text-right font-mono text-sm text-(--muted)">
              {displayRank}
            </div>
            <SongImage song={song} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{song.title}</div>
              <div className="truncate text-xs text-(--muted)">
                {song.primaryArtist}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end">
              <span className={`font-mono text-base font-bold tabular-nums ${c.text}`}>
                {formatScore(score)}
              </span>
              <SharedSongRank rank={viewerRank} songId={song.id} title={song.title} primaryArtist={song.primaryArtist} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function TiersView({
  ranked,
  total,
}: {
  ranked: SharedSongs;
  total: number;
}) {
  const buckets: SharedSongs[] = TIERS.map(() => []);
  for (const r of ranked) {
    const pct = (r.displayRank - 1) / Math.max(total, 1);
    for (let i = 0; i < TIERS.length; i++) {
      const t = TIERS[i];
      if (pct >= t.minPct && pct < t.maxPct) {
        buckets[i].push(r);
        break;
      }
    }
  }
  const visible = TIERS.map((t, i) => ({ tier: t, songs: buckets[i] }));
  return (
    <div className="flex flex-col gap-2">
      {visible.map(({ tier, songs }) => (
        <div
          key={tier.letter}
          className="flex overflow-hidden rounded-xl border border-(--border) bg-(--surface)"
        >
          <div
            className="flex min-w-[64px] flex-col items-center justify-center px-2 py-3 sm:min-w-[88px]"
            style={{ backgroundColor: tier.color, color: "#0a0a0a" }}
          >
            <div className="text-3xl font-black leading-none sm:text-4xl">
              {tier.letter}
            </div>
            <div className="mt-0.5 text-[9px] font-bold uppercase tracking-widest sm:text-[10px]">
              {tier.label}
            </div>
          </div>
          <div className="flex flex-1 flex-wrap items-start gap-2 p-2 sm:gap-3 sm:p-3">
            {songs.length === 0 ? (
              <div className="self-center px-2 text-xs italic text-(--muted)">
                no songs in this tier
              </div>
            ) : (
              songs.map((r) => (
                <div
                  key={r.song.id}
                  className="flex w-[64px] flex-col items-center sm:w-[80px]"
                  title={`${r.song.title} — ${r.song.primaryArtist}`}
                >
                  <SongImage song={r.song} size="sm" />
                  <div className="mt-1 line-clamp-2 text-center text-[10px] leading-tight text-(--muted)">
                    {r.song.title}
                  </div>
                  <SharedSongRank rank={r.viewerRank} songId={r.song.id} title={r.song.title} primaryArtist={r.song.primaryArtist} />
                </div>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
