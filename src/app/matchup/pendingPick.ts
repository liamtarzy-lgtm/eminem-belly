import type { MatchupChoice } from "@/lib/matchups/data";

// Only a Google handoff needs a draft. Keep one per tab, never put the
// choice in a redirect URL and discard it after the first return.
const key = "songranker:pending-matchup";
const lifetime = 15 * 60 * 1000;

export function rememberPick(token: string, choice: MatchupChoice) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ token, choice, expires: Date.now() + lifetime }));
  } catch {
    // Storage may be disabled. They can still choose again after signing in.
  }
}

export function takePick(token: string): MatchupChoice | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    const draft = JSON.parse(raw);
    if (draft?.token === token && Number.isFinite(draft.expires) && draft.expires > Date.now() &&
        (draft.choice === "left" || draft.choice === "right" || draft.choice === "tie")) {
      return draft.choice;
    }
  } catch {
    // Ignore missing or malformed client data.
  }
  return null;
}
