// A solo artist's list can include records billed to their namesake band.
// These are verified, one-way Deezer links. Never infer membership from a
// name prefix or import every side project of a band's members.
const bands = new Map<number, { id: number; name: string }>([
  [5229, { id: 2110, name: "Tom Petty And The Heartbreakers" }],
  [5837, { id: 2281, name: "Bob Seger & The Silver Bullet Band" }],
  [380367, { id: 2039, name: "Joan Jett and the Blackhearts" }],
  [2733, { id: 1634, name: "Elvis Costello & The Attractions" }],
  [10817, { id: 1581, name: "Nick Cave & The Bad Seeds" }],
  [9982, { id: 9999, name: "Gladys Knight & The Pips" }],
]);

export function catalogArtistIds(artistId: number) {
  const band = bands.get(artistId);
  return band ? [artistId, band.id] : [artistId];
}

export function isLeadCredit(artistId: number, primaryArtistId: number) {
  return artistId === primaryArtistId || bands.get(artistId)?.id === primaryArtistId;
}

// Stored songs predate artist IDs. Only use names for presentation, never
// to authorize a live pick or establish a relationship between artists.
export function isBandCredit(artistId: number, primaryArtist: string) {
  return bands.get(artistId)?.name.toLowerCase() === primaryArtist.trim().toLowerCase();
}

// Some adaptations rearrange the original title, changing e.g. "Jane's"
// to "with Jane". Require the entire set of words and four distinct ones.
// This is for searching and preferring lead recordings within ONE catalog.
// It must never be used as a recording ID or to merge users' rankings.
export function alternateTitleKey(title: string): string {
  const words = title.toLowerCase()
    .replace(/\s*[([][^)\]]*[)\]]/g, " ")
    .replace(/\s+-\s+.*$/, "")
    .replace(/[‘’'`]s\b/g, "")
    .replace(/[‘’'`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word && word !== "with");
  return new Set(words).size >= 4 ? words.sort().join(" ") : "";
}
