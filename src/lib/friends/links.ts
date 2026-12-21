export function rankingPath(userId: string, listKey?: string) {
  const query = listKey ? `?list=${encodeURIComponent(listKey)}` : "";
  return `/share/${encodeURIComponent(userId)}${query}`;
}
