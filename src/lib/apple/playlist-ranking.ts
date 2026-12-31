// Best first. Tracks in the same group share a rank.
export type Groups = string[][];
export type Choice = "target" | "opponent" | "tie";

export function cleanGroups(value: unknown, ids: string[]): Groups {
  if (!Array.isArray(value)) return [];
  const remaining = new Set(ids);
  const groups: Groups = [];
  for (const entry of value) {
    if (!Array.isArray(entry)) continue;
    // Keep the first placement of each track still in this playlist.
    const group = entry.filter((id): id is string =>
      typeof id === "string" && id.length > 0 && remaining.delete(id));
    if (group.length) groups.push(group);
  }
  return groups;
}

// Replay the choices against a fresh copy so undo and cancel leave the
// saved order untouched, including the target's previous tie group.
export function placement(
  groups: Groups, ids: string[], target: string, choices: Choice[],
): { opponent: string } | { result: Groups } {
  if (!target || !ids.includes(target)) return { result: cleanGroups(groups, ids) };
  const peers = ids.filter(id => id && id !== target);
  const result = cleanGroups(groups, peers);
  if (!result.length && peers.length) result.push([peers[0]]);

  let low = 0;
  let high = result.length;
  let turn = 0;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const choice = choices[turn++];
    if (choice === "target") high = mid;
    else if (choice === "opponent") low = mid + 1;
    else if (choice === "tie") {
      result[mid].push(target);
      return { result };
    } else return { opponent: result[mid][0] };
  }
  result.splice(low, 0, [target]);
  return { result };
}
