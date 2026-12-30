import "server-only";
import { songKey } from "@/lib/deezer";

// Editorial tags, keyed by Deezer artist ID. Match whole song titles only.
// Leaving an unfamiliar track untagged lets the general list patterns take over.
type Style = {
  type: string;
  description: string;
  label: string;
  titles: string[];
};

const styles: Record<number, Style[]> = {
  13: [ // Eminem
    {
      type: "Gym junkie",
      description: "You go for Eminem in comeback mode. These are the tracks that get you through one more rep.",
      label: "Pump-up anthem",
      titles: [
        "Lose Yourself", "Till I Collapse", "Not Afraid", "Survival", "Phenomenal",
        "Cinderella Man", "Higher", "Kings Never Die", "Soldier", "Venom", "8 Mile",
        "Rabbit Run", "Guts Over Fear", "Won't Back Down", "No Love", "Fight Music",
        "Never Enough", "Go to Sleep", "Almost Famous", "Beautiful Pain", "Legacy",
      ],
    },
    {
      type: "Slim Shady loyalist",
      description: "You like Eminem with a smirk. The outrageous characters and punchlines win you over.",
      label: "Shady humor",
      titles: [
        "The Real Slim Shady", "Without Me", "My Name Is", "Just Lose It", "We Made You",
        "Houdini", "Ass Like That", "Role Model", "My Dad's Gone Crazy", "Business",
        "Purple Pills", "FACK", "Rain Man", "Brand New Dance", "Big Weenie", "I'm Back",
        "The Kids", "My Band", "My Mom", "Guilty Conscience", "As the World Turns",
        "My Fault", "Cum on Everybody", "Under the Influence", "Brain Damage", "So Far!",
      ],
    },
    {
      type: "Marshall at heart",
      description: "You lean toward the storyteller. Family, regret and the cost of fame come through in your picks.",
      label: "Personal stories",
      titles: [
        "Stan", "Mockingbird", "When I'm Gone", "Beautiful", "Headlights", "Hailie's Song",
        "Cleanin' Out My Closet", "Darkness", "Rock Bottom", "Sing for the Moment", "Temporary",
        "Somebody Save Me", "Like Toy Soldiers", "Déjà Vu", "Going Through Changes", "Bad Guy",
        "The Way I Am", "Walk on Water", "If I Had", "Castle", "Arose", "Difficult", "Space Bound",
        "Love the Way You Lie", "River", "Marshall Mathers", "Say Goodbye Hollywood", "Leaving Heaven",
        "You're Never Over", "The Monster", "In Your Head", "Talkin' 2 Myself", "Stepping Stone",
      ],
    },
    {
      type: "Bar for bar",
      description: "You like hearing Eminem show off. Speed, tight rhyme patterns and battle verses put these tracks near the top.",
      label: "Technical rapping",
      titles: [
        "Rap God", "Godzilla", "Killshot", "Fuel", "The Ringer", "Lucky You", "Tobey", "Kamikaze",
        "Not Alike", "Fall", "You Gon' Learn", "Infinite", "Zeus", "Alfred's Theme", "Book of Rhymes",
        "Gnat", "Greatest", "Groundhog Day", "Evil Twin", "Stay Wide Awake", "The Sauce", "Bully",
      ],
    },
  ],
  1: [ // The Beatles
    {
      type: "Psychedelic explorer",
      description: "You love it when the Beatles get strange. Dreamlike images and studio experiments pull you in.",
      label: "Psychedelia",
      titles: [
        "Lucy in the Sky with Diamonds", "Strawberry Fields Forever", "I Am the Walrus",
        "Tomorrow Never Knows", "A Day in the Life", "Within You Without You", "Rain",
        "Blue Jay Way", "Being for the Benefit of Mr. Kite!", "Because", "I'm Only Sleeping",
        "Magical Mystery Tour", "She Said She Said", "Across the Universe", "Dear Prudence",
        "It's All Too Much", "Yellow Submarine", "Penny Lane", "The Fool on the Hill",
        "Sgt. Pepper's Lonely Hearts Club Band", "Norwegian Wood", "Happiness Is a Warm Gun",
      ],
    },
    {
      type: "Beatlemania romantic",
      description: "You’re here for the love songs. A sweet harmony and a chorus you can sing back are hard to beat.",
      label: "Love songs",
      titles: [
        "I Want to Hold Your Hand", "She Loves You", "Love Me Do", "Can't Buy Me Love",
        "All My Loving", "Eight Days a Week", "Here, There and Everywhere", "Something",
        "And I Love Her", "I Saw Her Standing There", "Please Please Me", "Michelle", "If I Fell",
        "I Will", "From Me to You", "All You Need Is Love", "Girl", "When I'm Sixty Four",
        "I Feel Fine", "Do You Want to Know a Secret", "Till There Was You", "Oh! Darling",
        "A Hard Day's Night", "I Should Have Known Better", "Things We Said Today",
      ],
    },
    {
      type: "Guitar devotee",
      description: "You want the Beatles turned up. The riffs and the rough edges stand out in your ranking.",
      label: "Rock & roll",
      titles: [
        "Come Together", "Helter Skelter", "Revolution", "Get Back", "Twist and Shout",
        "Back in the U.S.S.R.", "I Want You", "While My Guitar Gently Weeps", "Drive My Car",
        "Day Tripper", "Taxman", "Hey Bulldog", "Paperback Writer", "Yer Blues",
        "Ticket to Ride", "Don't Let Me Down", "The End", "I've Got a Feeling",
      ],
    },
    {
      type: "Sentimental soul",
      description: "The quieter, wistful Beatles songs stick with you. Your favorites make room for a little nostalgia.",
      label: "Reflective melodies",
      titles: [
        "Yesterday", "Let It Be", "In My Life", "Blackbird", "Golden Slumbers",
        "Now and Then", "The Long and Winding Road", "Here Comes the Sun", "Hey Jude",
        "Eleanor Rigby", "Julia", "She's Leaving Home", "For No One", "Nowhere Man",
        "You've Got to Hide Your Love Away", "I'll Follow the Sun", "Two of Us",
      ],
    },
  ],
  13864157: [ // Dominic Fike
    {
      type: "Dance floor regular",
      description: "You like Dominic Fike in party mode. A bouncing groove and a big hook carry your favorites.",
      label: "Party picks",
      titles: [
        "3 Nights", "Three Nights", "Phone Numbers", "Mona Lisa", "Chicken Tenders", "Frisky",
        "Vampire", "Why", "Babydoll", "Dancing in the Courthouse", "Ant Pile", "Bodies",
        "Westcoast Collective", "She Wants My Money", "Double Negative", "Sick",
      ],
    },
    {
      type: "Late-night confidant",
      description: "You go for the moments when Dominic Fike lets his guard down. The personal stories stay with you.",
      label: "Candid songs",
      titles: [
        "Dark", "Elliot's Song", "4x4", "Florida", "Sunburn", "Rollerblades", "King of Everything",
        "Good Game", "What Kinda Woman", "Think Fast", "Pasture Child", "Joe Blazey", "Socks",
        "Açaí Bowl", "How Much Is Weed?", "Hey Blondie", "1.23.23", "Bowie Box",
      ],
    },
    {
      type: "Studio experimenter",
      description: "You lean toward Dominic Fike’s playful vocal effects. Warped voices, layers and abrupt switches catch your ear.",
      label: "Vocal experiments",
      titles: [
        "Mama's Boy", "Wurli", "Superstar Sh*t", "Superstar Shit", "Politics & Violence",
        "10x Stronger", "Cancel Me", "Falling Asleep", "Come Here", "What's for Dinner?",
      ],
    },
  ],
};

export function fanStyles(artistId: number) {
  const tags = new Map<string, Style>();
  for (const style of styles[artistId] ?? []) {
    for (const title of style.titles) tags.set(songKey(title), style);
  }
  return tags;
}
