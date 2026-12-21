import type { ScreenTitle } from "./types";

// Season anthologies only. A list of IDs avoids splitting ordinary sitcoms,
// continuing dramas, or unrelated shows with the same name. Entries are in
// season-number order, with premiere years checked against Cinemeta.
// Poster paths and story names sourced from TVmaze (https://www.tvmaze.com/api, CC BY-SA).
type Season = [year: number, poster: string | null, story?: string];
type Anthology = { name: string; seasons: Season[] };
const anthologies: Record<string, Anthology> = {
  tt5673782: {
    name: "Genius",
    seasons: [
      [2017, "164/411639", "Einstein"],
      [2018, "500/1250760", "Picasso"],
      [2021, "397/993884", "Aretha"],
      [2024, "500/1252059", "MLK/X"],
    ],
  },
  tt2802850: {
    name: "Fargo",
    seasons: [
      [2014, "392/980945"],
      [2015, "392/980946"],
      [2017, "392/980947"],
      [2020, "392/980948"],
      [2023, "473/1182840"],
    ],
  },
  tt13207736: {
    name: "Monster",
    seasons: [
      [2022, "429/1074599", "Jeffrey Dahmer"],
      [2024, "534/1335465", "The Menendez Brothers"],
      [2025, "584/1461917", "Ed Gein"],
      [2026, "641/1604670", "Lizzie Borden"],
    ],
  },
  tt2356777: {
    name: "True Detective",
    seasons: [
      [2014, "13/34831"],
      [2015, "13/34830"],
      [2019, "238/595443"],
      [2024, "490/1226751", "Night Country"],
    ],
  },
  tt13406094: {
    name: "The White Lotus",
    seasons: [
      [2021, "418/1045436", "Hawaii"],
      [2022, "428/1071963", "Sicily"],
      [2025, "554/1385131", "Thailand"],
    ],
  },
  tt2788432: {
    name: "American Crime Story",
    seasons: [
      [2016, "162/406838", "The People v. O.J. Simpson"],
      [2018, "162/406840", "The Assassination of Gianni Versace"],
      [2021, "356/890453", "Impeachment"],
    ],
  },
  tt1844624: {
    name: "American Horror Story",
    seasons: [
      [2011, "24/60351", "Murder House"],
      [2012, "24/60353", "Asylum"],
      [2013, "24/60354", "Coven"],
      [2014, "393/983561", "Freak Show"],
      [2015, "172/430877", "Hotel"],
      [2016, "173/432891", "Roanoke"],
      [2017, "393/983564", "Cult"],
      [2018, "393/983563", "Apocalypse"],
      [2019, "211/529821", "1984"],
      [2021, "346/866963", "Double Feature"],
      [2022, "427/1067807", "NYC"],
      [2023, "473/1183641", "Delicate"],
      [2026, "636/1591620"],
    ],
  },
  tt1984119: {
    name: "Feud",
    seasons: [
      [2017, "102/257278", "Bette and Joan"],
      [2024, "490/1227266", "Capote vs. The Swans"],
    ],
  },
  tt2708480: {
    name: "The Terror",
    seasons: [
      [2018, "183/457742"],
      [2019, "211/528521", "Infamy"],
      [2026, null, "Devil in Silver"],
    ],
  },
  tt6048596: {
    name: "The Sinner",
    seasons: [
      [2017, "380/951306", "Cora"],
      [2018, "380/951307", "Julian"],
      [2020, "380/951305", "Jamie"],
      [2021, "380/951309", "Percy"],
    ],
  },
  tt5618256: {
    name: "Manhunt",
    seasons: [
      [2017, null, "Unabomber"],
      [2020, null, "Deadly Games"],
    ],
  },
};

export function baseScreenId(id: string) {
  return id.split(":", 1)[0];
}

export function isScreenId(value: string) {
  return /^tt\d{7,10}(?::s[1-9]\d{0,2})?$/.test(value);
}

export function anthologyFor(id: string) {
  if (!isScreenId(id)) return undefined;
  return anthologies[baseScreenId(id)];
}

// A list can contain the whole series or one or more of its seasons.
// Season keys never become external catalog IDs or poster URLs.
export function seasonOptions(item: ScreenTitle): ScreenTitle[] {
  const series = anthologyFor(item.id);
  if (!series) return [];
  const id = baseScreenId(item.id);
  const base = {
    id,
    title: series.name,
    genres: item.genres,
    year: series.seasons[0][0],
    poster: item.id === id ? item.poster : `https://images.metahub.space/poster/small/${id}/img`,
  };
  return [
    base,
    ...series.seasons.map(([year, poster, story], index) => {
      const season = index + 1;
      return {
        ...base,
        poster: poster
          ? `https://static.tvmaze.com/uploads/images/medium_portrait/${poster}.jpg`
          : null,
        id: `${id}:s${season}`,
        title: [series.name, `Season ${season}`, story].filter(Boolean).join(" · "),
        year,
      };
    }),
  ];
}

// A search like "Fargo S2" or "Monsters season 1" should lead to the
// parent picker, even if the catalog only indexes the original series name.
export function anthologySearch(query: string) {
  const term = query
    .trim()
    .toLowerCase()
    .replace(/\s+(?:s|season\s*)\d+$/i, "")
    .replace(/\s*:\s*/, " ");
  return Object.entries(anthologies).find(([, series]) => {
    const name = series.name.toLowerCase();
    return (
      term === name ||
      (name === "monster" && term === "monsters") ||
      series.seasons.some(([, , story]) => story && term === `${name} ${story.toLowerCase()}`)
    );
  })?.[0];
}
