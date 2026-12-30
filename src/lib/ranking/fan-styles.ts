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
      description: "You like the moment a verse turns into a pep talk. There’s a defiant streak in the songs you put at the top.",
      label: "Pump-up anthem",
      titles: [
        "Lose Yourself", "Till I Collapse", "Not Afraid", "Survival", "Phenomenal",
        "Cinderella Man", "Higher", "Kings Never Die", "Soldier", "Venom", "8 Mile",
        "Rabbit Run", "Guts Over Fear", "Won't Back Down", "No Love",
        "Never Enough", "Go to Sleep", "Almost Famous", "Beautiful Pain", "Legacy",
        "Believe", "Detroit Vs. Everybody", "Fight Music", "Welcome 2 Detroit",
      ],
    },
    {
      type: "Slim Shady loyalist",
      description: "You like hearing him slip into character. A ridiculous voice, a straight-faced setup and one last jab make the verse for you.",
      label: "Shady humor",
      titles: [
        "The Real Slim Shady", "Without Me", "My Name Is", "Just Lose It", "We Made You",
        "Houdini", "Ass Like That", "Role Model", "My Dad's Gone Crazy", "Business",
        "Purple Pills", "FACK", "Rain Man", "Brand New Dance", "Big Weenie", "I'm Back",
        "The Kids", "My Band", "My Mom", "Guilty Conscience", "As the World Turns",
        "My Fault", "Cum on Everybody", "Under the Influence", "Brain Damage", "So Far!",
        "Just Don't Give a Fuck", "Still Don't Give a Fuck", "Drug Ballad", "Who Knew",
        "Insane", "Bagpipes from Baghdad", "Must Be the Ganja", "Old Time's Sake",
        "Berzerk", "Love Game", "So Much Better", "Framed", "Heat", "Remind Me",
        "Little Engine", "Those Kinda Nights", "Marsh", "Stepdad", "Tone Deaf",
        "Evil", "Lucifer", "Antichrist", "Road Rage", "Guilty Conscience 2", "Trouble",
      ],
    },
    {
      type: "Marshall at heart",
      description: "You listen for the story behind the voice. Your picks put you right in the middle of a difficult memory, a private argument or an uncomfortable confession.",
      label: "Personal stories",
      titles: [
        "Stan", "Mockingbird", "When I'm Gone", "Beautiful", "Headlights", "Hailie's Song",
        "Cleanin' Out My Closet", "Darkness", "Rock Bottom", "Sing for the Moment", "Temporary",
        "Somebody Save Me", "Like Toy Soldiers", "Déjà Vu", "Going Through Changes", "Bad Guy",
        "The Way I Am", "Walk on Water", "If I Had", "Castle", "Arose", "Difficult", "Space Bound",
        "Love the Way You Lie", "River", "Marshall Mathers", "Say Goodbye Hollywood", "Leaving Heaven",
        "You're Never Over", "The Monster", "In Your Head", "Talkin' 2 Myself", "Stepping Stone",
        "Kim", "97 Bonnie & Clyde", "Yellow Brick Road", "Crazy in Love", "Fine Line",
        "Careful What You Wish For", "My Darling", "25 to Life", "Love You More",
        "Stronger Than I Was", "Bad Husband", "Tragic Endings", "Need Me", "Nowhere Fast",
        "Normal", "Good Guy", "Nice Guy", "In Too Deep", "Never Love Again", "Farewell",
        "Black Magic", "Guns Blazing", "Favorite Bitch",
      ],
    },
    {
      type: "Bar for bar",
      description: "You like verses that reward a second listen. A rhyme runs across several lines, then a punchline gives the whole setup a second meaning.",
      label: "Technical rapping",
      titles: [
        "Rap God", "Godzilla", "Killshot", "Fuel", "The Ringer", "Lucky You", "Tobey", "Kamikaze",
        "Not Alike", "Fall", "You Gon' Learn", "Infinite", "Zeus", "Alfred's Theme", "Book of Rhymes",
        "Gnat", "Greatest", "Groundhog Day", "Evil Twin", "Stay Wide Awake", "The Sauce", "Bully",
        "Any Man", "Bad Meets Evil", "Criminal", "Bitch Please II",
        "White America", "Square Dance", "Say What You Say",
        "Evil Deeds", "Bump Heads", "No Apologies", "Hell Breaks Loose", "3 a.m.", "Same Song & Dance",
        "Underground", "Music Box", "Buffalo Bill", "Taking My Ball", "Drop the Bomb on 'Em",
        "Ridaz", "So Bad", "Session One", "Despicable", "The Warning",
        "Cold Wind Blows", "Untitled", "On Fire", "Seduction",
        "Rhyme or Reason", "Brainless", "Baby", "Wicked Ways", "Don't Front", "Asshole",
        "SHADYXV", "Right for Me", "Psychopath Killer",
        "Campaign Speech", "Chloraseptic", "Offended",
        "Unaccommodating", "Premonition", "Yah Yah", "Lock It Up", "I Will", "Killer",
        "These Demons", "Discombobulated", "From the D 2 the LBC", "The King and I",
        "Doomsday Pt. 2", "Renaissance", "Habits", "Bad One", "Head Honcho",
        "Like My Shit", "Kyrie & Luka", "Fast Lane", "All I Think About", "Raw",
        "Caterpillar", "Friday Night Cypher", "Renegade", "Homicide", "Forever",
        "Patiently Waiting", "Best Friend", "Medicine Man", "Speedom", "Majesty",
        "Forgot About Dre", "Realest", "Lord Above", "The Adventures of Moon Man & Slim Shady",
      ],
    },
  ],
  1: [ // The Beatles
    {
      type: "Psychedelic explorer",
      description: "You like it when the Beatles turn the studio into another instrument. Strange textures and sudden detours give you a reason to listen again.",
      label: "Psychedelia",
      titles: [
        "Lucy in the Sky with Diamonds", "Strawberry Fields Forever", "I Am the Walrus",
        "Tomorrow Never Knows", "A Day in the Life", "Within You Without You", "Rain",
        "Blue Jay Way", "Being for the Benefit of Mr. Kite!", "Because", "I'm Only Sleeping",
        "Magical Mystery Tour", "She Said She Said", "Across the Universe", "Dear Prudence",
        "It's All Too Much", "Yellow Submarine", "Penny Lane", "The Fool on the Hill",
        "Sgt. Pepper's Lonely Hearts Club Band", "Norwegian Wood", "Happiness Is a Warm Gun",
        "Love You To", "Only a Northern Song", "Flying", "Fixing a Hole", "Glass Onion",
        "Long, Long, Long", "I Want to Tell You", "Sun King",
        "Lovely Rita", "Good Morning Good Morning", "The Inner Light", "Revolution 9",
      ],
    },
    {
      type: "Beatlemania romantic",
      description: "Your Beatles sweet spot is the love song. You like a tune you can sing back by the second chorus, especially when the voices come together.",
      label: "Love songs",
      titles: [
        "I Want to Hold Your Hand", "She Loves You", "Love Me Do", "Can't Buy Me Love",
        "All My Loving", "Eight Days a Week", "Here, There and Everywhere", "Something",
        "And I Love Her", "I Saw Her Standing There", "Please Please Me", "Michelle", "If I Fell",
        "I Will", "From Me to You", "All You Need Is Love", "Girl", "When I'm Sixty Four",
        "I Feel Fine", "Do You Want to Know a Secret", "Till There Was You", "Oh! Darling",
        "A Hard Day's Night", "I Should Have Known Better", "Things We Said Today",
        "P.S. I Love You", "It Won't Be Long", "All I've Got to Do", "I Need You",
        "This Boy", "Any Time at All", "You Can't Do That", "I Call Your Name",
        "I've Just Seen a Face", "You're Going to Lose That Girl",
        "Tell Me Why", "I'm Happy Just to Dance with You",
        "We Can Work It Out", "Ob-La-Di, Ob-La-Da", "Don't Pass Me By", "Good Day Sunshine",
      ],
    },
    {
      type: "Guitar devotee",
      description: "You lean toward the sound of a band playing in one room. The riff, the bass line and a rough edge in the vocal do a lot of the work.",
      label: "Rock & roll",
      titles: [
        "Come Together", "Helter Skelter", "Revolution", "Get Back", "Twist and Shout",
        "Back in the U.S.S.R.", "I Want You", "While My Guitar Gently Weeps", "Drive My Car",
        "Day Tripper", "Taxman", "Hey Bulldog", "Paperback Writer", "Yer Blues",
        "Ticket to Ride", "Don't Let Me Down", "The End", "I've Got a Feeling",
        "Roll Over Beethoven", "I Wanna Be Your Man", "Money", "Rock and Roll Music",
        "I'm Down", "Dizzy Miss Lizzy", "The Word", "Think for Yourself", "Run for Your Life",
        "And Your Bird Can Sing", "One After 909", "Birthday",
        "Everybody's Got Something to Hide Except Me and My Monkey", "Savoy Truffle",
        "Lady Madonna", "Why Don't We Do It in the Road?", "I Me Mine", "Dig a Pony",
        "The Ballad of John and Yoko", "Old Brown Shoe", "She Came In Through the Bathroom Window",
        "Carry That Weight", "Polythene Pam", "Revolution 1",
      ],
    },
    {
      type: "Sentimental soul",
      description: "You pick up on the ache in a Beatles melody. A farewell or a half-remembered place can carry a whole song for you.",
      label: "Reflective melodies",
      titles: [
        "Yesterday", "Let It Be", "In My Life", "Blackbird", "Golden Slumbers",
        "Now and Then", "The Long and Winding Road", "Here Comes the Sun", "Hey Jude",
        "Eleanor Rigby", "Julia", "She's Leaving Home", "For No One", "Nowhere Man",
        "You've Got to Hide Your Love Away", "I'll Follow the Sun", "Two of Us",
        "Help!", "I'm a Loser", "If I Needed Someone",
        "No Reply", "There's a Place", "Yes It Is", "It's Only Love", "I'm Looking Through You",
        "You Won't See Me", "Wait", "The Night Before", "I'll Be Back", "I'm So Tired",
        "Mother Nature's Son", "Good Night", "You Never Give Me Your Money", "Free as a Bird",
        "Real Love",
      ],
    },
  ],
  13864157: [ // Dominic Fike
    {
      type: "Dance floor regular",
      description: "You gravitate to the bounce in a Dominic Fike track. You like a groove that gets going early and a hook you can take home.",
      label: "Party picks",
      titles: [
        "3 Nights", "Three Nights", "Phone Numbers", "Mona Lisa", "Chicken Tenders", "Frisky",
        "Vampire", "Why", "Babydoll", "Dancing in the Courthouse", "Ant Pile", "Bodies",
        "Westcoast Collective", "She Wants My Money", "Double Negative", "Sick",
        "Hit Me Up", "Photo ID", "Stop Selling Her Drugs", "White Keys", "Aftermath",
        "All Hands on Deck", "Pangea", "Wallflower", "Squeeze",
      ],
    },
    {
      type: "Late-night confidant",
      description: "You pick out the moments when Dominic Fike lets his guard down. He can make a complicated relationship or a memory of home feel like a conversation.",
      label: "Candid songs",
      titles: [
        "Dark", "Elliot's Song", "4x4", "Florida", "Sunburn", "Rollerblades", "King of Everything",
        "Good Game", "What Kinda Woman", "Think Fast", "Pasture Child", "Joe Blazey", "Socks",
        "Açaí Bowl", "How Much Is Weed?", "Hey Blondie", "1.23.23", "Bowie Box",
        "Love Hangover", "Images of Love", "Smile", "The Kiss of Venus", "Peach", "Misses",
      ],
    },
    {
      type: "Studio experimenter",
      description: "You go for the little surprises in a Dominic Fike recording. A warped vocal, a sudden cut or an unexpected change of pace catches your ear.",
      label: "Vocal experiments",
      titles: [
        "Mama's Boy", "Wurli", "Superstar Sh*t", "Superstar Shit", "Politics & Violence",
        "10x Stronger", "Cancel Me", "Falling Asleep", "Come Here", "What's for Dinner?",
        "Hi Grace", "Coast2coast", "To Say to Say", "Megaman", "THICKRICK",
      ],
    },
  ],
};

export function hasEditorialStyles(artistId: number) {
  return !!styles[artistId]?.length;
}

export function fanStyles(artistId: number) {
  const tags = new Map<string, Style>();
  for (const style of styles[artistId] ?? []) {
    for (const title of style.titles) tags.set(songKey(title), style);
  }
  return tags;
}

// An individual song can have a very different appeal from its headline
// style. For example, both a comeback anthem and a dark story can showcase
// the same rhyme technique. These are listening notes, not audio metrics.
const traits: Record<number, Record<string, string[]>> = {
  13: {
    "intricate wordplay": [
      "Alfred's Theme", "Book of Rhymes", "Fuel", "Groundhog Day", "Don't Front",
      "Baby", "The Ringer", "Not Alike", "Killshot", "Gnat", "Killer", "Lucky You",
      "Fast Lane", "Caterpillar", "Friday Night Cypher", "Rap God", "Evil Twin", "Guilty Conscience 2",
      "Untitled", "On Fire", "Bad One", "Tobey", "Lucifer", "Antichrist", "Houdini",
      "Rhyme or Reason", "Brainless", "Godzilla", "Darkness", "Never Love Again", "25 to Life",
      "You Gon' Learn", "Discombobulated", "These Demons", "Tone Deaf", "Zeus", "Fall",
      "Chloraseptic", "Offended", "Right for Me", "All I Think About", "Doomsday Pt. 2",
      "Greatest", "Homicide", "The King and I", "Role Model", "Criminal", "Bad Meets Evil",
    ],
    "multisyllabic rhymes": [
      "Infinite", "Renegade", "Legacy", "Rabbit Run", "Lose Yourself", "The Way I Am",
      "Till I Collapse", "8 Mile", "Soldier", "Business", "Stay Wide Awake", "Same Song & Dance",
      "3 a.m.", "Music Box", "Underground", "No Love", "Almost Famous", "Fast Lane",
      "Groundhog Day", "Don't Front", "Baby", "Rap God", "Brainless", "Wicked Ways",
      "Evil Twin", "Right for Me", "Caterpillar", "The Ringer", "Not Alike", "Lucky You",
      "Greatest", "Fall", "Friday Night Cypher", "You Gon' Learn", "Godzilla", "Gnat",
      "Book of Rhymes", "Alfred's Theme", "Fuel", "Renaissance", "Habits", "I Will",
    ],
    "rapid-fire verses": [
      "Rap God", "Godzilla", "Gnat", "Lucky You", "Homicide", "Speedom", "Majesty",
      "Offended", "Killer", "Chloraseptic", "Fast Lane", "All I Think About", "Wicked Ways",
    ],
    "beat switches": [
      "The Ringer", "Not Alike", "Bad Guy", "Untouchable", "Gnat", "Discombobulated",
      "Book of Rhymes", "These Demons", "Guilty Conscience 2", "Habits", "Arose",
    ],
    "competitive guest verses": [
      "Renegade", "Caterpillar", "Friday Night Cypher", "Homicide", "Forever", "Patiently Waiting",
      "Best Friend", "Medicine Man", "Speedom", "Majesty", "Forgot About Dre", "Lord Above",
    ],
    "stories with a twist": [
      "Stan", "Bad Guy", "Darkness", "25 to Life", "Never Love Again", "When I'm Gone",
      "Castle", "Arose", "My Darling", "Guilty Conscience", "Guilty Conscience 2", "Framed",
    ],
    "dark humor": [
      "My Name Is", "Role Model", "Guilty Conscience", "As the World Turns", "My Fault",
      "Brain Damage", "I'm Back", "Criminal", "The Kids", "Without Me", "My Dad's Gone Crazy",
      "My Mom", "Insane", "Framed", "Alfred's Theme", "Houdini", "Brand New Dance", "Antichrist",
    ],
    "confessional writing": [
      "Rock Bottom", "If I Had", "Cleanin' Out My Closet", "Hailie's Song", "Mockingbird",
      "When I'm Gone", "Beautiful", "Déjà Vu", "Going Through Changes", "Talkin' 2 Myself",
      "Headlights", "Legacy", "Groundhog Day", "Fine Line", "Walk on Water", "Castle", "Arose",
      "Bad Husband", "Leaving Heaven", "Stepping Stone", "Temporary", "Somebody Save Me",
    ],
    "comeback anthems": [
      "Lose Yourself", "8 Mile", "Rabbit Run", "Till I Collapse", "Not Afraid", "No Love",
      "Cinderella Man", "Survival", "Legacy", "Guts Over Fear", "Phenomenal", "Kings Never Die",
      "Believe", "Higher", "Beautiful Pain",
    ],
  },
  1: {
    "dramatic arrangements": [
      "A Day in the Life", "Eleanor Rigby", "I Want You", "Because", "Oh! Darling",
      "Happiness Is a Warm Gun", "While My Guitar Gently Weeps", "Strawberry Fields Forever",
      "She's Leaving Home", "I Am the Walrus", "Golden Slumbers", "Carry That Weight",
      "The End", "You Never Give Me Your Money", "Hey Jude", "Something", "The Long and Winding Road",
    ],
    "strings and brass": [
      "Yesterday", "Eleanor Rigby", "For No One", "Got to Get You Into My Life", "Penny Lane",
      "A Day in the Life", "She's Leaving Home", "All You Need Is Love", "I Am the Walrus",
      "Strawberry Fields Forever", "Martha My Dear", "Good Night", "Golden Slumbers", "Something",
      "The Long and Winding Road", "Here Comes the Sun",
    ],
    "story songs": [
      "Norwegian Wood", "Eleanor Rigby", "For No One", "A Day in the Life", "She's Leaving Home",
      "Penny Lane", "Rocky Raccoon", "Ob-La-Di, Ob-La-Da", "The Continuing Story of Bungalow Bill",
      "Maxwell's Silver Hammer", "The Ballad of John and Yoko", "Polythene Pam",
    ],
    "stacked harmonies": [
      "This Boy", "Yes It Is", "Nowhere Man", "If I Needed Someone", "If I Fell", "Please Please Me",
      "All My Loving", "She Loves You", "I Want to Hold Your Hand", "You're Going to Lose That Girl",
      "Here, There and Everywhere", "Paperback Writer", "Because", "Sun King", "The End", "Two of Us",
      "With a Little Help from My Friends", "Across the Universe", "Dear Prudence",
    ],
    "studio experiments": [
      "Tomorrow Never Knows", "I'm Only Sleeping", "Rain", "Blue Jay Way", "Strawberry Fields Forever",
      "Lucy in the Sky with Diamonds", "Being for the Benefit of Mr. Kite!", "A Day in the Life",
      "I Am the Walrus", "Across the Universe", "Revolution 9", "I Want You", "Because",
      "It's All Too Much", "Yellow Submarine", "Within You Without You",
    ],
    "bluesy guitar riffs": [
      "Hey Bulldog", "I Want You", "Yer Blues", "Revolution", "Get Back", "Come Together",
      "Day Tripper", "Drive My Car", "Oh! Darling", "Dig a Pony", "I've Got a Feeling", "The End",
      "While My Guitar Gently Weeps", "Don't Let Me Down", "I Feel Fine",
    ],
    "intimate ballads": [
      "Yesterday", "For No One", "Here, There and Everywhere", "Blackbird", "Julia", "I Will",
      "In My Life", "Across the Universe", "Girl", "Michelle", "And I Love Her", "If I Fell",
      "I'll Follow the Sun", "Mother Nature's Son", "Something", "Now and Then",
    ],
  },
  13864157: {
    "bittersweet melodies": [
      "White Keys", "Pasture Child", "Elliot's Song", "Why", "Double Negative", "Babydoll",
      "Rollerblades", "King of Everything", "4x4", "Dark", "Sunburn", "Think Fast", "Wurli",
      "Misses", "Açaí Bowl", "Love Hangover", "Images of Love", "Hey Blondie", "Florida",
    ],
    "guitar-led hooks": [
      "White Keys", "Pasture Child", "Double Negative", "Why", "Babydoll", "Westcoast Collective",
      "She Wants My Money", "Think Fast", "Frisky", "Ant Pile", "Sunburn", "Come Here",
      "Mona Lisa", "Aftermath", "Wallflower", "Squeeze",
    ],
    "stripped-back vocals": [
      "Elliot's Song", "Dark", "4x4", "What Kinda Woman", "Socks", "Rollerblades",
    ],
    "songs about complicated relationships": [
      "3 Nights", "Three Nights", "Babydoll", "Açaí Bowl", "Rollerblades", "Chicken Tenders",
      "Wurli", "Pasture Child", "Elliot's Song", "Hit Me Up", "Love Hangover", "White Keys",
    ],
    "vocal effects": [
      "Mama's Boy", "Superstar Sh*t", "Superstar Shit", "Wurli", "Politics & Violence", "10x Stronger",
    ],
    "laid-back grooves": [
      "3 Nights", "Three Nights", "Phone Numbers", "Hit Me Up", "Love Hangover",
      "Chicken Tenders", "Vampire", "Mona Lisa", "Açaí Bowl", "White Keys",
    ],
    "switches between singing and rapping": [
      "Phone Numbers", "How Much Is Weed?", "Politics & Violence", "Florida", "Sunburn",
      "Cancel Me", "All Hands on Deck", "Pangea",
    ],
    "guest appearances": [
      "Images of Love", "Hit Me Up", "Love Hangover", "Peach", "Photo ID", "The Kiss of Venus",
      "Stop Selling Her Drugs",
    ],
  },
};

export function fanTraits(artistId: number) {
  const tags = new Map<string, string[]>();
  for (const [trait, titles] of Object.entries(traits[artistId] ?? {})) {
    for (const title of titles) {
      const key = songKey(title);
      tags.set(key, [...(tags.get(key) ?? []), trait]);
    }
  }
  return tags;
}
