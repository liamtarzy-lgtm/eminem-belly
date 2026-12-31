import "server-only";
import { themes } from "./taste-themes";
import { throughline, type TastePick } from "./throughline";

type CluePick = Pick<TastePick, "kind" | "title" | "image">;
type Clues = { picks: CluePick[]; hint: string | null; fragment: string | null };
type Fragments = [string, string, string];

// Follow the winning theme or pairing, never an isolated trait of a
// favorite. Each break gives the reader a little more at 60, 80 and 95%.
const clues = new Map<string, Fragments>([
  [themes.mask[0], ["You’re drawn to people", "who invent", "a second"]],
  [themes.layers[0], ["You notice the detail", "that changes", "what came before"]],
  [themes.edge[0], ["You find the joke", "right when things", "get serious"]],
  [themes.underdog[0], ["You’re rooting for someone", "who’s already", "been counted out"]],
  [themes.ambition[0], ["You want to know", "what winning", "really costs"]],
  [themes.escape[0], ["You like a familiar world", "with one rule", "turned upside down"]],
  [themes.heart[0], ["You’re drawn to the moment", "someone finally says", "what they’ve been hiding"]],
  [themes.love[0], ["You pick up on the things", "two people", "leave unsaid"]],
  [themes.suspense[0], ["You like the pause", "right before", "everything changes"]],
  [themes.wit[0], ["You like a setup", "that makes the punchline", "impossible to predict"]],
  [themes.motion[0], ["You like the rush", "when the pace", "picks up"]],
  [themes.discovery[0], ["You follow a true story", "past the headlines", "to the detail everyone missed"]],
  [themes.comfort[0], ["You come back for", "the familiar faces", "and the little rituals"]],
  [themes.dread[0], ["You sense something’s wrong", "long before", "anyone says it"]],
  [themes.craft[0], ["You notice the work", "behind something", "that seems effortless"]],
  ["There and Back", ["You like a little comfort", "with a trip", "somewhere strange"]],
  ["Nervous Laughter", ["You like the split second", "before a laugh", "or a scream"]],
  ["The Fine Print", ["You like the reward", "for spotting", "the smallest detail"]],
  ["What If?", ["You follow your curiosity", "from real life", "into the impossible"]],
  ["Laugh Through It", ["You like a confession", "almost as much", "as a punchline"]],
  ["After the Win", ["You’re curious about", "what comes after", "the comeback"]],
  ["The Waiting Game", ["You like the wait", "before a confession", "or a close call"]],
  ["How It’s Done", ["You wonder how someone", "learned to make", "the difficult look easy"]],
]);

function question(picks: CluePick[], connected: boolean, percent: number) {
  if (percent < 30 || !picks.length) return null;
  const [a, b] = picks;
  if (!connected || percent < 60) {
    return a.title.length <= 42 ? `What makes ${a.title} stand out?` : "What makes this pick stand out?";
  }
  if (!b || a.title === b.title || a.title.length + b.title.length > 46) return "What connects these favorites?";
  return `What connects ${a.title} and ${b.title}?`;
}

// Called with the owner’s visible inputs only. Keep the full type, analysis
// and unrevealed words out of the rendered preview, even behind a CSS blur.
export function tasteClues(inputs: TastePick[], percent: number): Clues {
  const card = throughline(inputs);
  // A single medium can't support a cross-category connection yet.
  const examples = card?.picks ?? inputs
    .filter(p => p.rank > 0 && p.rank <= 5 && p.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.rank - b.rank || a.id.localeCompare(b.id))
    .slice(0, 1);
  const picks = examples.slice(0, 3).map(({ kind, title, image }) => ({ kind, title, image }));
  const parts = card && (/^The \d{4}s Connection$/.test(card.type)
    ? ["Look at when", "these favorites", "first came out"]
    : clues.get(card.type));
  const hint = question(picks, !!parts, percent);
  const length = percent >= 95 ? 3 : percent >= 80 ? 2 : percent >= 60 ? 1 : 0;
  const fragment = parts && length ? parts.slice(0, length).join(" ") + "…" : null;
  return { picks, hint, fragment };
}
