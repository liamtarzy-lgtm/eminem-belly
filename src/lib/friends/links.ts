export function rankingPath(userId: string, listKey?: string) {
  const query = listKey ? `?list=${encodeURIComponent(listKey)}` : "";
  return `/share/${encodeURIComponent(userId)}${query}`;
}

// Only carry the music selection across. A share's owner, invitation,
// and top-ten display settings aren't part of the viewer's own list.
export function openMusicPath(key: string | null, view: "rank" | "list" | "tiers" = "list") {
  const params = new URLSearchParams();
  if (key) params.set("list", key);
  if (view !== "list") params.set("view", view);
  return `/list/open${params.size ? "?" + params : ""}`;
}
