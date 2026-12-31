// Every field that can reach GA is an enum. Never pass through an action
// payload, URL, account identifier, search term, title, list key or answer.
export const events = [
  "page_view", "ranking_choice", "ranking_placed", "ranking_milestone", "ranking_skip",
  "ranking_undo", "ranking_abandoned", "ranking_error", "search_failed", "song_saved",
  "preview_played", "preview_failed", "preview_unavailable", "fan_type_revealed", "fan_type_opened",
  "list_viewed", "list_gate_viewed", "sign_in_viewed", "sign_in_started", "login",
  "share_opened", "share_completed", "share_failed", "matchup_offered", "matchup_opened",
  "matchup_picked", "matchup_sign_in_prompt", "matchup_pick_restored", "matchup_answered", "matchup_answer_failed",
  "matchup_reply_viewed", "matchup_reply_revisited", "matchup_notice_opened", "friend_request_sent", "friend_accepted",
  "friend_invite_opened", "friend_list_viewed", "shared_list_viewed", "friend_profile_viewed",
  "shared_profile_viewed", "also_ranked_shown", "also_ranked_clicked", "friend_rank_opened",
  "game_started", "game_completed", "question_answered", "hint_used", "replay_used",
  "round_started", "round_completed", "round_replayed", "challenge_opened",
  "taste_card_requested", "taste_card_viewed", "taste_card_failed", "taste_card_saved", "taste_card_arrival",
  "activity_started", "return_day_1", "return_day_7", "return_day_30", "ranking_first_choice",
] as const;

export type EventName = typeof events[number];
export const kinds = ["songs", "movies", "shows", "books"] as const;
export type Kind = typeof kinds[number];
const fields = {
  kind: kinds,
  source: [
    "rank", "shared", "list", "search", "import", "matchup", "challenge_back", "reshare",
    "guest", "signed_in", "friends", "profile", "invite", "request", "public", "play",
    "challenge", "finish_the_bar", "guess_the_song", "sign_in", "home", "taste_card",
  ],
  reason: ["empty", "error", "request", "save", "tie", "pause", "cancel", "exit"],
  view: ["tiers", "list", "songs", "albums", "saved"],
  method: ["copy", "share", "google"],
  milestone: [1, 5, 10, 25, 50],
  analysis: ["catalog", "assisted", "local_model"],
} as const;

export type EventFields = { [K in keyof typeof fields]?: typeof fields[K][number] };

export function safeFields(input: EventFields) {
  const result: Record<string, string | number> = {};
  for (const key of Object.keys(fields) as (keyof EventFields)[]) {
    const value = input[key];
    if (value !== undefined && (fields[key] as readonly unknown[]).includes(value)) {
      // Avoid GA's built-in traffic-source parameter.
      result[key === "source" ? "surface" : key] = value;
    }
  }
  return result;
}

export function analyticsEnabled() {
  return /^G-[A-Z0-9]+$/.test(process.env.NEXT_PUBLIC_GA_ID?.trim() ?? "");
}

export function pagePath(path: string) {
  const [, route, , category] = path.split("/");
  switch (route) {
    case "": return "/";
    case "list": case "movies": case "shows": case "books": case "artists": case "rank": case "sign-in":
      return "/" + route;
    case "matchup": return path === "/matchup/new" ? "/matchup/new" : "/matchup";
    case "friends": case "u": case "p": case "share":
      if (path === "/friends") return "/friends";
      if (category === "shows" || category === "movies" || category === "books") return "/share/" + category;
      return route === "share" ? "/share/songs" : "/profile";
    case "games": return ["/games/guess-the-song", "/games/finish-the-bar"].includes(path) ? path : "/games";
    case "play": return path === "/play" ? "/play" : "/play/round";
    default: return "/other";
  }
}

export function signInContext(next?: string | null): EventFields {
  const path = next?.split("?")[0] ?? "/";
  if (path === "/list" || path === "/list/open") return { source: "list", kind: "songs" };
  if (path === "/movies" || path === "/books" || path === "/shows") {
    return { source: "list", kind: path.slice(1) as Kind };
  }
  if (path === "/matchup" || path.startsWith("/matchup/")) return { source: "matchup" };
  if (path.startsWith("/friends")) return { source: "friends" };
  if (path.startsWith("/share/")) return { source: "shared" };
  if (path.startsWith("/play/")) return { source: "play", kind: "songs" };
  if (path === "/profile" || path.startsWith("/p/") || path.startsWith("/u/")) return { source: "profile" };
  return { source: "home" };
}

// Only these active actions count as a return. Seeing an ad, landing page,
// share sheet or passive notification never puts someone in a return cohort.
export function activityFor(name: EventName) {
  switch (name) {
    case "ranking_placed": case "ranking_choice": return "rank";
    case "friend_list_viewed": return "friend_list";
    case "matchup_answered": return "answer";
    case "friend_accepted": return "connect";
    default: return null;
  }
}
