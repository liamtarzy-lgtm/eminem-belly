// Best first. Tracks in the same group share a rank.
export type Groups = string[][];
export type Choice = "target" | "opponent" | "tie";
export type Draft = { target: string; opponent: string; choices: Choice[]; opponents: string[] };
export type PlaylistProgress = { groups: Groups; draft: Draft | null };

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

// A drop passes the whole destination tie. Keep the old groups for Undo
// and never let an unranked track enter the list through a move.
export function movePlaylistTrack(groups: Groups, target: string, to: number): Groups {
  const ranked = groups.flat();
  const from = ranked.indexOf(target);
  if (from < 0 || from === to || !Number.isSafeInteger(to) || to < 0 || to >= ranked.length) return groups;
  const destination = groups.findIndex(group => group.includes(ranked[to]));
  const next = groups.map(group => group.filter(id => id !== target));
  next.splice(destination + (to > from ? 1 : 0), 0, [target]);
  return next.filter(group => group.length);
}

// Replay the choices against a fresh copy so undo and cancel leave the
// saved order untouched, including the target's previous tie group.
export function placement(
  groups: Groups, ids: string[], target: string, choices: Choice[], history?: string[],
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
    if (choice) history?.push(result[mid][0]);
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

// A choice only applies to the specific song it was made against. A changed
// playlist can invalidate the comparison path without invalidating the list.
export function validDraft(groups: Groups, draft: Draft) {
  const { target, opponent, choices, opponents } = draft;
  if (target === opponent || choices.length !== opponents.length) return false;
  const history: string[] = [];
  const step = placement(groups, [opponent, target, ...groups.flat()], target, choices, history);
  return "opponent" in step && step.opponent === opponent &&
    history.length === choices.length && history.every((id, i) => opponents[i] === id);
}

export function reconcile(progress: PlaylistProgress, ids: string[]): PlaylistProgress {
  const groups = cleanGroups(progress.groups, ids);
  const { draft } = progress;
  return { groups, draft: draft && ids.includes(draft.target) && ids.includes(draft.opponent) &&
    validDraft(groups, draft) ? draft : null };
}

export function compareTrack(groups: Groups, ids: string[], target: string, choices: Choice[], firstOpponent?: string): PlaylistProgress {
  const opponents: string[] = [];
  // Preserve the first opponent even if Apple reorders an unranked playlist.
  const order = firstOpponent && ids.includes(firstOpponent) ? [firstOpponent, ...ids] : ids;
  const step = placement(groups, order, target, choices, opponents);
  return "opponent" in step
    ? { groups, draft: { target, choices, opponents, opponent: step.opponent } }
    : { groups: step.result, draft: null };
}
