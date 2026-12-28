import artists from "../../../mobile/artists.json";
import { fetchArtistSample, type CatalogTrack } from "@/lib/deezer";
import { slugify } from "@/lib/site";

export type PlayArtist = {
  id: number;
  name: string;
  color: string;
  slug: string;
  songs: { title: string; album: string; artURL: string }[];
};

type Page =
  | { status: 200; artist?: PlayArtist; path: string }
  | { status: 404 | 503; message: string; retry?: string };

const missing: Page = { status: 404, message: "That round isn’t available. Try another artist." };
const validID = /^[1-9]\d{0,14}$/;

// Keep non-Latin titles intact while grouping multiple releases of one song.
function titleKey(track: CatalogTrack) {
  const title = track.title.replace(/\s*[([][^)\]]*[)\]]/g, " ").replace(/\s+-\s+.*$/, "");
  const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "");
  return normalize(title) || normalize(track.title) || track.title.trim();
}

export async function playPage(path: string[] | undefined, params: URLSearchParams): Promise<Page> {
  if (!path?.length) return { status: 200, path: "/play" };
  const byID = path.length === 2 && path[0] === "artist" && validID.test(path[1]);
  const featured = artists.find(a => byID ? a.id === Number(path[1]) : path.length === 1 && path[0] === a.slug);
  if (featured) return { status: 200, path: "/play/" + featured.slug, artist: featured };
  if (!byID) return missing;

  const id = Number(path[1]);
  const base = "/play/artist/" + id;
  const requested = params.get("songs")?.split(",");
  if (requested && (params.getAll("songs").length > 1 || requested.length < 2 || requested.length > 5 ||
      requested.some(item => !validID.test(item)) || new Set(requested).size !== requested.length)) {
    return missing;
  }

  let tracks: CatalogTrack[];
  try {
    tracks = await fetchArtistSample(id, true);
  } catch {
    return {
      status: 503, message: "Couldn’t load this artist’s songs. Try again or pick another artist.",
      retry: base + (requested ? "?songs=" + requested.join(",") : ""),
    };
  }

  // Shared rounds keep the original recordings and order if chart positions change.
  // Accept only songs returned for this artist, never arbitrary titles or cover URLs.
  const eligible = tracks.filter(t => validID.test(String(t.deezerId)) && t.title.trim() &&
    (t.durationMs === null || t.durationMs >= 60_000));
  const candidates = requested
    ? requested.map(song => eligible.find(track => track.deezerId === Number(song)))
    : eligible.sort((a, b) => b.popularity - a.popularity);
  const picks: CatalogTrack[] = [];
  const seen = new Set<string>();
  for (const song of candidates) {
    if (!song) continue;
    const title = titleKey(song);
    if (seen.has(title) || picks.some(pick => pick.deezerId === song.deezerId)) continue;
    seen.add(title);
    picks.push(song);
    if (picks.length === 5) break;
  }
  if (requested && picks.length !== requested.length) {
    return { status: 404, message: "That song selection is no longer available.", retry: base };
  }
  if (picks.length < 2) {
    return { status: 404, message: "We couldn’t find two different songs for that artist. Try another." };
  }
  const name = picks[0].primaryArtist;
  return {
    status: 200,
    path: base + "?songs=" + picks.map(song => song.deezerId).join(","),
    artist: {
      id, name, slug: slugify(name), color: "#ff6059",
      songs: picks.map(t => ({ title: t.title, album: t.album ?? "", artURL: t.artUrl ?? "" })),
    },
  };
}
