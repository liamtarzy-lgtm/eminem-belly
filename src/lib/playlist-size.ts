export function defaultPlaylistSize(total: number, saved = false) {
  if (saved) return total;
  // Suggest a quarter of the ranking, rounded to the nearest five.
  const quarter = Math.round(total / 4 / 5) * 5;
  return Math.min(total, 25, Math.max(10, quarter));
}

export function parsePlaylistSize(value: string, total: number) {
  const count = Number(value);
  return /^\d+$/.test(value) && count >= 1 && count <= total ? count : null;
}
