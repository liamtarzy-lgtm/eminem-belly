import { Impression } from "@/app/_components/Impression";
import Image from "next/image";
import Link from "next/link";
import { profileListPath, publicListPath, publicProfilePath, tasteCardPath } from "@/lib/friends/links";
import type { ProfileList, RankingProfile } from "@/lib/friends/profile";
import { isScreenKind, screenNoun } from "@/lib/screen/types";
import { SocialIcon } from "../../_components/SocialIcon";
import { VisibilityControl } from "../../_components/VisibilityControl";
import { DisconnectButton } from "../DisconnectButton";
import { FriendAvatar } from "../Person";
import { EditProfile } from "./EditProfile";
import { ShareProfile } from "./ShareProfile";
import { OverallTasteCard } from "./OverallTasteCard";

function total(n: number, unit: string) {
  return `${n.toLocaleString("en-US")} ${unit}${n === 1 ? "" : "s"}`;
}

export function ProfileView({ profile, viewerId, token, action, publicView = false }: {
  profile: RankingProfile;
  viewerId: string | null;
  token?: string;
  action?: React.ReactNode;
  publicView?: boolean;
}) {
  const { id, own, name, image, bio, editor, counts, artists, general } = profile;
  const suggestions = artists.flatMap(({ key, label, pictureUrl }) =>
    pictureUrl?.startsWith("https://") ? [{ key, label, pictureUrl }] : [],
  ).slice(0, 4);
  const listCount = artists.length + general.length;
  const stats = [
    [counts.songs, "Song"],
    [counts.movies, "Movie"],
    [counts.shows, "TV show"],
    [counts.books, "Book"],
  ] as const;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-5 pb-12 sm:px-6 sm:pt-8">
      {!own && (
        <Impression
          name={token || publicView ? "shared_profile_viewed" : "friend_profile_viewed"}
          source={publicView ? "public" : token ? "shared" : "friends"}
          onceKey={id}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {token || publicView ? (
          <span className="text-sm font-semibold text-neutral-400">Ranking profile</span>
        ) : (
          <Link href="/friends" className="flex items-center gap-1 py-2 text-sm font-medium text-neutral-400 hover:text-foreground">
            <span className="rotate-180"><SocialIcon name="arrow" size={16} /></span>
            <span className="max-[380px]:sr-only">Friends</span>
          </Link>
        )}
        {action}
        {editor && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <EditProfile
              accountId={id} name={name} bio={bio} image={image}
              googleImage={editor.googleImage} avatar={editor.avatar}
              suggestions={suggestions} shared={!!editor.shareToken} audience={editor.audience}
            />
            {editor.audience !== "private" && (
              <ShareProfile accountId={id} token={editor.shareToken} isPublic={editor.audience === "public"} />
            )}
            <VisibilityControl accountId={id} scope="profile" audience={editor.audience} />
          </div>
        )}
      </div>

      <header>
        <div className="flex items-center gap-4">
          <FriendAvatar name={name} image={image} size={68} />
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight wrap-anywhere sm:text-3xl">{name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-neutral-400">
              {listCount > 0 && (
                <a href="#lists" className="font-medium text-(--accent-soft) hover:underline">
                  {total(listCount, "list")} ↓
                </a>
              )}
              {editor && (editor.audience === "public" ? (
                <Link className="font-medium text-neutral-300 hover:underline" href={publicProfilePath(id)}>View public profile →</Link>
              ) : (
                <span>{listCount > 0 && "· "}{editor.audience === "private" ? "Only you can see your lists" : editor.shareToken ? "Link sharing on" : "Unlisted profile"}</span>
              ))}
              {!own && artists.length > 0 && <span>· {total(artists.length, "artist")}</span>}
            </div>
          </div>
        </div>
        {bio && <p className="mt-4 text-[15px] leading-relaxed whitespace-pre-line text-neutral-200 wrap-anywhere">{bio}</p>}
        {editor?.audience === "unlisted" && (
          <p className="mt-3 text-sm text-neutral-400">Your existing lists keep their settings. New lists start public and can appear in search.</p>
        )}
        <dl aria-label="Ranked totals" className="mt-5 grid grid-cols-4 divide-x divide-(--border) rounded-2xl border border-(--border) bg-(--surface) py-3.5 text-center">
          {stats.map(([value, label]) => (
            <div key={label} className="flex flex-col-reverse gap-0.5">
              <dt className="text-xs text-neutral-400 sm:text-sm">{label}{value !== 1 && "s"}<span className="max-sm:sr-only"> ranked</span></dt>
              <dd className="text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{value.toLocaleString("en-US")}</dd>
            </div>
          ))}
        </dl>
      </header>

      {publicView && viewerId === id && (
        <div className="rounded-2xl border border-(--border) bg-(--surface) px-4 py-3 text-sm text-neutral-300">
          This preview only shows public rankings. Your own card also counts private and unlisted lists.{" "}
          <Link href={tasteCardPath(id)} prefetch={false} className="font-semibold text-[#ffe681] hover:underline">
            Go to your taste card →
          </Link>
        </div>
      )}
      <OverallTasteCard profile={profile} publicView={publicView} />
      {listCount ? (
        <>
          {profile.overlap && <TasteComparison publicView={publicView} token={token} profile={profile} overlap={profile.overlap} />}
          <div id="lists" className="flex scroll-mt-48 flex-col gap-6 md:scroll-mt-36">
            {general.length > 0 && <RankingLists publicView={publicView} token={token} title="Lists" profile={profile} lists={general} />}
            {artists.length > 0 && <RankingLists publicView={publicView} token={token} title="Most-ranked artists" profile={profile} lists={artists} />}
          </div>
        </>
      ) : !own && (
        <section className="rounded-2xl border border-dashed border-(--border) px-6 py-10 text-center">
          <h2 className="font-semibold">{publicView ? "No public rankings yet" : "No rankings yet"}</h2>
          <p className="mt-1 text-sm text-neutral-400">No lists are visible here yet.</p>
        </section>
      )}
      {!own && !token && !publicView && viewerId && <DisconnectButton accountId={viewerId} kind="friend" targetId={id} label={name} />}
    </div>
  );
}

function TasteComparison({ profile, overlap, token, publicView }: {
  publicView: boolean;
  token?: string;
  profile: RankingProfile;
  overlap: NonNullable<RankingProfile["overlap"]>;
}) {
  const { common, sameTop, highlights, songs, movies, shows, books } = overlap;
  const friend = profile.name === "SongRanker user" ? "Your friend" : profile.name.split(/\s+/)[0];
  const shared = [
    songs && total(songs, "song"),
    movies && total(movies, "movie"),
    shows && total(shows, "TV show"),
    books && total(books, "book"),
  ].filter(Boolean).join(" · ");
  const artist = sameTop ?? common[0];

  return (
    <section className="overflow-hidden rounded-2xl border border-(--border) bg-linear-to-br from-[#291718] via-(--surface) to-(--surface)">
      <div className="px-4 pt-4 pb-4 sm:px-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight wrap-anywhere">
          <svg className="shrink-0 text-(--accent-soft)" aria-hidden="true" width="24" height="20" viewBox="0 0 24 20" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="8" cy="10" r="6.5" /><circle cx="16" cy="10" r="6.5" />
          </svg>
          {profile.name === "SongRanker user" ? "In common" : `You & ${friend}`}
        </h2>
        {artist && (
          <p className="mt-1 text-sm wrap-anywhere">
            {sameTop ? "You both rank " : "You’ve both ranked songs by "}
            <Link href={profileListPath(profile.id, artist.key)} prefetch={false} className="font-semibold text-(--accent-soft) hover:underline">
              {artist.label}
            </Link>
            {sameTop ? " more than any other artist." : common.length === 1 ? "." : ` and ${total(common.length - 1, "other artist")}.`}
          </p>
        )}
        {(shared || !artist) && (
          <p className="mt-1 text-[13px] leading-5 text-pretty text-neutral-400">
            {shared ? `${shared} in common` : "No shared picks yet. Open a list below to find something to rank."}
          </p>
        )}
      </div>
      {highlights.length > 0 && (
        <div>
          <div className="grid grid-cols-[1fr_3rem_3rem] items-center gap-1 border-y border-white/7 px-4 py-2 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase sm:grid-cols-[1fr_4rem_4rem] sm:px-5">
            <span>In both top 10s</span>
            <span className="text-center">You</span>
            <span title={friend} className="truncate text-center">{friend}</span>
          </div>
          <ul className="divide-y divide-white/7">
            {highlights.map((pick) => (
              <li key={pick.key}>
                <Link
                  href={publicView ? publicListPath(profile.id, pick.key) : profileListPath(profile.id, pick.key, false, token)}
                  prefetch={false}
                  className="grid grid-cols-[1fr_3rem_3rem] items-center gap-1 px-4 py-2.5 text-sm hover:bg-white/5 sm:grid-cols-[1fr_4rem_4rem] sm:px-5"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Artwork listKey={pick.key} url={pick.pictureUrl} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{pick.title}</span>
                      <span className="block truncate text-xs text-neutral-400">{pick.subtitle}</span>
                    </span>
                  </span>
                  <span className="text-center font-semibold tabular-nums"><span className="sr-only">You </span>#{pick.viewerRank}</span>
                  <span className="text-center font-semibold tabular-nums"><span className="sr-only">{friend} </span>#{pick.ownerRank}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function RankingLists({ title, profile, lists, token, publicView }: {
  publicView: boolean;
  token?: string;
  title: string;
  profile: RankingProfile;
  lists: ProfileList[];
}) {
  const common = new Set(lists === profile.artists ? profile.overlap?.common.map((artist) => artist.key) : []);
  return (
    <section className="has-checked:[&_li[data-common=false]]:hidden">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {common.size === lists.length ? (
          <span className="text-xs text-neutral-400">{common.size === 1 ? "Both ranked" : `All ${common.size} in common`}</span>
        ) : common.size > 0 && (
          <label className="flex cursor-pointer items-center gap-1.5 py-1.5 text-xs text-neutral-300">
            <input type="checkbox" className="size-3.5 accent-(--accent)" />
            In common ({common.size})
          </label>
        )}
      </div>
      <ul className="divide-y divide-(--border) overflow-hidden rounded-2xl border border-(--border) bg-(--surface)">
        {lists.map((list) => {
          const unit = isScreenKind(list.key) ? screenNoun(list.key) : "song";
          const href = publicView ? publicListPath(profile.id, list.key) : profileListPath(profile.id, list.key, profile.own, token);
          const audience = profile.editor?.audience === "private" ? "private" : profile.editor?.audiences.get(list.key);
          return (
            <li key={list.key} data-common={common.has(list.key)}>
              {/* The owner's music selection is a redirect that sets the list cookie. */}
              <a href={href} className="group flex items-center gap-3 px-4 py-3 hover:bg-(--surface-2) sm:px-5">
                <Artwork listKey={list.key} url={list.pictureUrl} artist={list.key.startsWith("a:") ? list.label : undefined} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[15px] font-semibold">
                    <span className="truncate">{list.label}</span>
                    {audience && audience !== "public" && (
                      <span className="inline-flex items-center gap-1 text-xs font-normal text-neutral-400">
                        <SocialIcon name={audience === "private" ? "lock" : "invite"} size={12} />
                        {audience === "private" ? "Private" : "Unlisted"}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[13px] text-neutral-400">#1 · {list.first}</span>
                </span>
                <span className="text-[13px] whitespace-nowrap text-neutral-400 tabular-nums">{total(list.count, unit)}</span>
                <span className="text-(--muted) group-hover:text-(--accent-soft)"><SocialIcon name="arrow" size={16} /></span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const artworkPaths = {
  books: "M5 19a2 2 0 0 1 2-2h12V3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12m-2-4v4M9 3v14",
  shows: "M2 5h20v13H2zM7 21h10",
  movies: "M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4",
  songs: "M9 18V5l11-2v13M9 9l11-2M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
};

function Artwork({ listKey, url, artist }: { listKey: ProfileList["key"]; url: string | null; artist?: string }) {
  const poster = isScreenKind(listKey);
  const shape = artist ? "size-10 rounded-full" : poster ? "h-10 w-7 rounded" : "size-10 rounded-md";
  return (
    <span aria-hidden className="grid size-10 shrink-0 place-items-center">
      {url ? (
        <Image src={url} alt="" width={40} height={40} unoptimized referrerPolicy="no-referrer" className={`${shape} object-cover`} />
      ) : (
        <span className={`grid place-items-center bg-white/8 font-medium text-neutral-300 ${shape}`}>
          {artist?.slice(0, 1) ?? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d={artworkPaths[poster ? listKey : "songs"]} />
            </svg>
          )}
        </span>
      )}
    </span>
  );
}
