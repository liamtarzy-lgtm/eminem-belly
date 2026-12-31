import { bookWords } from "@/lib/books/identity";
import { localTags, type Tone } from "@/lib/screen/taste";
import { localTasteTags } from "@/lib/screen/taste-local";
import type { TastePick } from "./throughline";

// A theme needs independent evidence in more than one medium. Each entry
// describes a work, never a particular combination of favorites or a person.
export const themes = {
  mask: ["Behind the Mask", "An alter ego is a way to break the rules. The real hook is the moment that second self starts calling the shots."],
  layers: ["The Second Look", "One little detail changes the meaning of everything that came before it. Half the fun is going back to catch the setup."],
  edge: ["Gallows Humor", "There’s a laugh hiding in a situation that should be dead serious. The worse the timing, the better the joke."],
  underdog: ["Against the Odds", "The turning point comes just before the comeback, when the odds look terrible and someone decides to try anyway."],
  ambition: ["The Price of Winning", "The big question comes after the first win. How much more will someone give up just to stay on top?"],
  escape: ["Reality Bender", "Everything feels familiar until one small rule changes. Then the fun is figuring out how this strange new world works."],
  heart: ["Close to the Heart", "The big moment is a small admission. Someone finally says what they’ve been trying to keep to themselves."],
  love: ["The Slow Burn", "Two people keep circling the thing they can’t quite say. A change of tone can give away the whole love story."],
  suspense: ["The Long Fuse", "The most exciting part is the wait. Each quiet beat makes the next move feel a little more dangerous."],
  wit: ["Comic Timing", "A perfect setup buys just enough time for a punchline to come from the last place anyone expects."],
  motion: ["Full Throttle", "There’s a point where the pace picks up and everything has to land just right. That rush is the common thread."],
  discovery: ["Down the Rabbit Hole", "A real person or event opens the door. Then one surprising detail makes it hard to leave the subject alone."],
  comfort: ["Familiar Faces", "It’s the little rituals that bring these favorites together. Coming back feels like pulling up a chair among old friends."],
  dread: ["After Dark", "Something is wrong long before anyone can say what it is. That creeping feeling does most of the work."],
  craft: ["Practice Makes Perfect", "The payoff lasts a second. The fascination is in all the tiny choices and hours of practice it took to get there."],
} as const;

export type Theme = keyof typeof themes;
export type Signal = {
  theme: Theme;
  reason: string;
  strength: number;
  hook?: string;
  artist?: boolean;
  assisted?: boolean;
  matched?: boolean;
};

// The performer is the evidence for a stage persona. Don't attribute that
// persona to an unrelated song just because it leads the artist's list.
const personas = new Map([
  ["eminem", ["Slim Shady", "Slim Shady gives Marshall Mathers a voice for his most outrageous impulses."]],
  ["david bowie", ["Ziggy Stardust", "Bowie built a whole career’s worth of questions about fame into an alien rock star."]],
  ["beyonce", ["Sasha Fierce", "Beyoncé gave her fearless stage persona a name of its own."]],
  ["nicki minaj", ["Roman Zolanski", "Minaj switches voices and lets Roman say what her other characters won’t."]],
  ["tyler the creator", ["Igor", "Tyler steps into a new look and voice to tell a story of jealousy and heartbreak."]],
  ["mf doom", ["DOOM", "A metal mask turns the rapper into the villain of his own comic book."]],
  ["the weeknd", ["The Weeknd", "Abel Tesfaye uses a stage persona to explore the cost of excess."]],
  ["childish gambino", ["Childish Gambino", "Donald Glover steps into a separate identity to make music."]],
]);

// Specific motifs are stronger than broad genres. Match screen works by
// catalog identity, and books by title and author, even after an import.
type Motif = [Theme, string, string];
const screen = new Map<string, Motif[]>([
  ["tt0903747", [
    ["mask", "Heisenberg", "Walter White gives his secret life a name, then finds it harder and harder to leave at work."],
    ["layers", "a flash-forward", "A glimpse of the future can make a small detail in Walter’s day feel like a warning."],
    ["ambition", "Walter White", "A plan to provide for a family turns into a contest for control."],
  ]],
  ["tt0137523", [
    ["mask", "Tyler Durden", "Tyler offers an office worker a way to live out everything he represses by day."],
    ["edge", "Fight Club", "An underground fight club doubles as a pitch-black joke about office life."],
  ]],
  ["tt0110912", [
    ["layers", "a jump in time", "The same diner scene plays differently once the other stories catch up to it."],
    ["edge", "Pulp Fiction", "Ordinary small talk keeps breaking into some very dangerous situations."],
  ]],
  ["tt3032476", [
    ["mask", "Saul Goodman", "A showy professional persona gives Jimmy McGill room to bend the rules."],
    ["edge", "Better Call Saul", "Even the most ridiculous sales pitch can have real consequences."],
  ]],
  ["tt11280740", [
    ["mask", "the innies", "A procedure turns work life and home life into separate selves."],
    ["layers", "an office ritual", "Tiny details in a bland office become clues to what’s really happening."],
  ]],
  ["tt0468569", [["mask", "Batman", "Bruce Wayne’s other identity gives him power at a steep personal cost."]]],
  ["tt0773262", [["mask", "Dexter Morgan", "A day job in forensics hides a very different nighttime routine."]]],
  ["tt0133093", [["mask", "Neo", "A programmer’s second name opens the door to a second life."]]],
  ["tt1375666", [["layers", "a dream inside a dream", "Clues about the rules of a dream change the way earlier scenes look."]]],
  ["tt2582802", [
    ["craft", "Whiplash", "A drummer chases precision down to the smallest fraction of a beat."],
    ["ambition", "Whiplash", "The pursuit of greatness threatens to swallow the rest of a drummer’s life."],
  ]],
  ["tt7660850", [["ambition", "Succession", "Every bid for control of a company puts a family relationship on the line."]]],
  ["tt0477348", [["ambition", "No Country for Old Men", "One chance at a fortune sets off a deadly pursuit."]]],
  ["tt0111161", [["underdog", "Shawshank", "Holding on to hope becomes an act of defiance in prison."]]],
  ["tt0075148", [["underdog", "Rocky", "A long shot at a title fight gives a neighborhood boxer a reason to believe."]]],
  ["tt0211915", [["love", "Amélie", "A trail of tiny gestures stands in for a declaration of love."]]],
  ["tt0386676", [["comfort", "Dunder Mifflin", "The same desks, rivalries and running jokes make a workplace feel familiar."]]],
  ["tt0108778", [["comfort", "Central Perk", "A regular spot on a coffee shop sofa anchors years of changes."]]],
]);

const books: [RegExp, RegExp, Motif][] = [
  [/^fight club$/, /palahniuk/, ["mask", "Tyler Durden", "Tyler makes abandoning an ordinary life seem dangerously appealing."]],
  [/^the great gatsby$/, /fitzgerald/, ["mask", "Jay Gatsby", "A self-made identity helps Gatsby chase a past he wants to rewrite."]],
  [/jekyll and (mr )?hyde/, /stevenson/, ["mask", "Mr. Hyde", "A doctor tries to give his darker impulses a separate life."]],
  [/^the hunger games/, /collins/, ["underdog", "Katniss", "A teenager from a neglected district has to outthink a spectacle built against her."]],
  [/^gone girl$/, /flynn/, ["layers", "a competing account", "Two versions of a marriage keep changing what the early clues mean."]],
  [/^atomic habits/, /clear/, ["craft", "Atomic Habits", "Big results come down to small choices made over and over again."]],
  [/^(einstein|steve jobs|leonardo da vinci|elon musk|the code breaker)($| )/, /isaacson/, ["discovery", "", "A life story opens up the thinking behind a breakthrough."]],
];

const toneSignals: Record<Tone, [Theme, string]> = {
  puzzle: ["layers", "The mystery rewards paying attention to clues that are easy to miss."],
  wonder: ["escape", "An unfamiliar world asks its audience to learn a new set of rules."],
  adventure: ["motion", "The action keeps raising the stakes for the next move."],
  suspense: ["suspense", "The tension builds around what might happen next."],
  discovery: ["discovery", "The story follows a real subject beyond the familiar headlines."],
  dread: ["dread", "Unease builds as the familiar starts to feel unsafe."],
  romance: ["love", "The pull between two people drives the story."],
  wit: ["wit", "The comedy turns on the timing of a joke."],
  drama: ["heart", "Personal choices and their emotional fallout drive the drama."],
  comfort: ["comfort", "Familiar characters and relationships give the story its warmth."],
};

const musical: [RegExp, Theme, string, string?][] = [
  [/wordplay|double entendre/, "layers", "A second listen can change the meaning of a line that sounded straightforward.", "a double meaning"],
  [/stories with a twist|storytelling twist/, "layers", "The payoff makes the opening lines sound different the next time around.", "a twist in the story"],
  [/alter ego|split identit|second persona/, "mask", "A change of persona gives the performer another voice."],
  [/hunger for success|cost of fame|ambition/, "ambition", "The song weighs the thrill of success against what it demands."],
  [/technical rapping|multisyllabic|intricate rhym|virtuos/, "craft", "Small shifts in rhythm and phrasing make a demanding passage sound effortless."],
  [/dark humo|shady humo|gallows|black comedy/, "edge", "The punchline arrives just when the subject gets uncomfortable."],
  [/punchline|satir|comedic|playful wit|wordplay|shady humo/, "wit", "A turn of phrase flips the setup into a joke."],
  [/comeback anthem|pump up anthem|perseverance|resilience/, "underdog", "The song turns a setback into a reason to get back up."],
  [/confess|candid song|personal stor|intimate ballad|stripped back vocal|vulnerab|reflective melod/, "heart", "The performance feels like overhearing a private admission."],
  [/love song|complicated relationship|romanti|heartbreak|unrequited/, "love", "The song dwells on the push and pull of a relationship."],
  [/psychedel|studio experiment|vocal experiment|surreal|dreamlike/, "escape", "Studio effects make the familiar sound strange."],
  [/rapid fire|high energy|breakneck|driving beat|fast paced/, "motion", "The pace leaves barely a breath between beats."],
  [/eerie|sinister|haunting|menacing/, "dread", "The sound puts a shadow over the song before the words sink in."],
  [/slow build|building tension|suspense/, "suspense", "Holding back the payoff makes the buildup count."],
];

export function signals(pick: TastePick): Signal[] {
  const found = new Map<Theme, Signal>();
  function add(theme: Theme, reason: string, strength: number, hook?: string, artist?: boolean, assisted?: boolean, matched?: boolean) {
    if ((found.get(theme)?.strength ?? 0) < strength) found.set(theme, { theme, reason, strength, hook, artist, assisted, matched });
  }
  if (pick.kind === "songs") {
    const persona = personas.get(bookWords(pick.credit));
    if (persona) add("mask", persona[1], 1, persona[0], true);
    for (const trait of pick.traits ?? []) {
      const words = bookWords(trait);
      for (const [pattern, theme, reason, hook] of musical) {
        if (pattern.test(words)) add(theme, reason, 1, hook, false, pick.assisted);
      }
    }
  } else {
    const specific = pick.kind === "books"
      ? books.filter(([title, author]) => title.test(bookWords(pick.title)) && author.test(bookWords(pick.credit))).map(row => row[2])
      : screen.get(pick.id.split(":")[0]) ?? [];
    for (const [theme, hook, reason] of specific) add(theme, reason, 1, hook);
    // A crime story can reveal the culprit on page one. A mystery or an
    // explicit catalog tag is better evidence that it rewards clue hunting.
    const item = { ...pick, poster: null, author: pick.kind === "books" ? pick.credit : null };
    const genres = pick.genres.filter(g => bookWords(g) !== "crime");
    const tags = localTags({ ...item, genres });
    const predictions = pick.traits?.length ? [] : localTasteTags(item);
    for (const [tone, [theme, reason]] of Object.entries(toneSignals)) {
      const tagged = pick.traits?.includes(tone);
      const matched = predictions.includes(tone as Tone);
      if (tagged || matched || tags.includes(tone as Tone)) {
        const evidence = tone === "puzzle" ? "a hidden clue" : undefined;
        add(theme, reason, tagged ? 0.85 : matched ? 0.76 : 0.65, evidence, false, tagged && pick.assisted, matched);
      }
    }
    if (tags.includes("wit") && tags.includes("dread")) {
      add("edge", "Comedy and horror take turns making the same scene funny and unsettling.", 0.9);
    }
  }
  return [...found.values()];
}
