import { track } from "@/lib/analytics";

type EventName = "game_started" | "question_answered" | "game_completed" | "hint_used" | "replay_used";

export function trackEvent(
  event: EventName,
  props: Record<string, string | number | boolean | undefined> = {},
) {
  // Deliberately discard round data, question IDs, guesses and answers.
  const source = props.gameId === "guess-the-song" ? "guess_the_song" : "finish_the_bar";
  track(event, { kind: "songs", source });
}
