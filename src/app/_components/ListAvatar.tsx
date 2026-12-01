// Thumbnail for a ranking list. An artist list shows the artist; the
// cross-artist "All songs" list shows a collage of the artists you rank,
// the way a music app builds a playlist cover.

const SIZES = {
  xs: { box: "h-4 w-4", text: "text-[9px]" },
  sm: { box: "h-6 w-6", text: "text-[11px]" },
} as const;

export function ListAvatar({
  pictures,
  label,
  collage = false,
  size = "sm",
}: {
  /** one picture for an artist; every ranked artist's picture for All */
  pictures: string[];
  label: string;
  collage?: boolean;
  size?: keyof typeof SIZES;
}) {
  const s = SIZES[size];
  if (pictures.length === 0) {
    return (
      <span
        className={`flex ${s.box} ${s.text} shrink-0 items-center justify-center bg-(--accent) font-bold text-white ${
          collage ? "rounded-[5px]" : "rounded-full"
        }`}
      >
        {collage ? "♪" : label.slice(0, 1)}
      </span>
    );
  }
  if (!collage || pictures.length === 1) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={pictures[0]}
        alt=""
        className={`${s.box} shrink-0 object-cover ${collage ? "rounded-[5px]" : "rounded-full"}`}
      />
    );
  }
  // 2–3 artists: side by side. 4+: a 2×2 grid of the first four.
  const tiles = pictures.length >= 4 ? pictures.slice(0, 4) : pictures.slice(0, 2);
  return (
    <span
      className={`grid ${s.box} shrink-0 grid-cols-2 overflow-hidden rounded-[5px] ${
        tiles.length === 4 ? "grid-rows-2" : "grid-rows-1"
      }`}
    >
      {tiles.map((src) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} alt="" className="h-full w-full object-cover" />
      ))}
    </span>
  );
}
