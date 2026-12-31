import { getImageProps } from "next/image";
import type { Kind } from "@/lib/analytics/events";

export type TasteCardData = {
  type: string;
  description: string;
  assisted: boolean;
  note?: string;
  matched?: boolean;
  label?: string;
  total: number;
  picks: { title: string; credit: string; image: string | null }[];
};
type Ink = { paper: string; ink: string; flare: string; sticker: string; label: string };
const colors: Record<Kind, Ink> = {
  shows: { paper: "#baa8ff", ink: "#17143f", flare: "#6441ff", sticker: "#e5ff62", label: "#17143f" },
  movies: { paper: "#ff713f", ink: "#270f20", flare: "#ffd440", sticker: "#391245", label: "#ffebaf" },
  songs: { paper: "#79eed3", ink: "#09263b", flare: "#2692ff", sticker: "#fcff68", label: "#0a3550" },
  books: { paper: "#ffaacc", ink: "#471035", flare: "#ff486c", sticker: "#fff598", label: "#471035" },
};
export function palettes(kind: Kind) {
  return [
    { name: "Pop", ...colors[kind] },
    { name: "Midnight", paper: "#13111e", ink: "#fff9eb", flare: "#7049ff", sticker: "#ff684b", label: "#120e19" },
    { name: "Print", paper: "#fbefcf", ink: "#182442", flare: "#ff7951", sticker: "#213cce", label: "#fff9db" },
  ];
}

export const category = { shows: "TV", movies: "Movie", songs: "Music", books: "Reader" };
const W = 1080, H = 1350;
type Ctx = CanvasRenderingContext2D;
type Cover = HTMLImageElement | null;

async function loadCover(url: string | null): Promise<Cover> {
  if (!url || !url.startsWith("https://")) return null;
  try {
    // Let the same image allowlist and optimizer that serve the site resolve
    // each cover. A cross-origin image would prevent exporting the canvas.
    const { props } = getImageProps({ src: url, alt: "", width: 192, height: 288 });
    if (new URL(props.src, location.origin).origin !== location.origin) return null;
    const image = new Image();
    image.referrerPolicy = "no-referrer";
    image.src = props.src;
    const loaded = await Promise.race([
      image.decode().then(() => true),
      new Promise<boolean>(resolve => setTimeout(() => resolve(false), 4000)),
    ]);
    return loaded && image.naturalWidth > 8 && image.naturalHeight > 8 ? image : null;
  } catch {
    return null;
  }
}

export async function prepare(data: TasteCardData) {
  const [covers] = await Promise.all([Promise.all(data.picks.map(p => loadCover(p.image))), document.fonts.ready]);
  return { data, covers };
}

function font(c: Ctx, size: number, weight = 700, spacing = 0) {
  c.font = weight + " " + size + "px " + getComputedStyle(document.body).fontFamily;
  c.letterSpacing = spacing + "px";
}

function fit(c: Ctx, text: string, maxWidth: number) {
  if (c.measureText(text).width <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length && c.measureText(chars.join("") + "…").width > maxWidth) chars.pop();
  return chars.join("").trimEnd() + "…";
}

function wrap(c: Ctx, text: string, width: number) {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last && c.measureText(last + " " + word).width <= width) lines[lines.length - 1] += " " + word;
    else lines.push(word);
  }
  return lines;
}

function burst(c: Ctx, x: number, y: number, r: number, points: number, color: string, inset = 0.86) {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const theta = i * Math.PI / points;
    const radius = r * (i % 2 ? inset : 1);
    c.lineTo(x + Math.sin(theta) * radius, y - Math.cos(theta) * radius);
  }
  c.closePath();
  c.fillStyle = color;
  c.fill();
}

function headline(c: Ctx, name: string) {
  const words = name.trim().toUpperCase().split(/\s+/);
  font(c, 150, 900, -8);
  const width = (s: string) => c.measureText(s).width;
  let lines = [words.join(" ")];
  if (words.length > 1) {
    // Balance by rendered width. "The" stays attached to its noun.
    let best = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
      const diff = Math.abs(width(a) - width(b));
      if (diff < best) { lines = [a, b]; best = diff; }
    }
  }
  const size = Math.min(157, Math.floor(150 * 958 / Math.max(...lines.map(width))));
  font(c, size, 900, -size * 0.053);
  c.textAlign = "center";
  lines.forEach((s, i) => c.fillText(s, W / 2, 273 + (i - (lines.length - 1) / 2) * size * 0.87, 960));
}

// Original, deterministic typographic sleeves keep the collage intact when
// an edition lacks cover art or its catalog is unavailable.
function sleeve(c: Ctx, item: TasteCardData["picks"][number], i: number, w: number, h: number, offset: number) {
  const [bg, mark, ink] = [
    ["#1a1743", "#5640bf", "#ffefbe"], ["#ef412f", "#a9173a", "#fff3b0"],
    ["#34604d", "#16362c", "#fff3bd"], ["#f9c84a", "#f39628", "#1c1434"],
    ["#3186ed", "#0e53bf", "#ffffec"],
  ][i % 5];
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(w * 0.5, h * 0.38);
  c.rotate(i / 5);
  for (let j = 0; j < 12; j++) {
    c.beginPath();
    c.ellipse(0, -w * 0.31, w * 0.09, w * 0.36, 0, 0, Math.PI * 2);
    c.fillStyle = mark;
    c.fill();
    c.rotate(Math.PI / 6);
  }
  burst(c, 0, 0, w * 0.14, 4, ink, 0.25);
  c.restore();
  c.fillStyle = ink;
  c.textAlign = "center";
  const center = w * (0.5 + Math.sign(offset) * (w === h ? 0.135 : 0.075));
  const column = w * (offset === 0 ? 0.88 : w === h ? 0.52 : 0.71);
  c.font = "bold italic " + Math.round(w * (offset ? 0.108 : 0.133)) + "px Georgia,serif";
  c.letterSpacing = "-1px";
  const lines = wrap(c, item.title, column);
  lines.slice(0, 3).forEach((line, j) => {
    const text = j === 2 && lines.length > 3 ? line + "…" : line;
    c.fillText(fit(c, text, column), center, h * 0.73 + (j - (Math.min(lines.length, 3) - 1) / 2) * w * 0.13);
  });
  font(c, w * 0.052, 700, 1);
  c.fillText(fit(c, item.credit.toUpperCase(), column), center, h * 0.94);
}

function collage(c: Ctx, data: TasteCardData, covers: Cover[], square: boolean) {
  // Furthest covers first, with the favorite in front. Keep ties unnumbered.
  const positions = [0, -1, 1, -2, 2];
  for (let i = covers.length - 1; i >= 0; i--) {
    const offset = covers.length === 2 ? (i === 0 ? -0.48 : 0.48) : positions[i], d = Math.abs(offset);
    const w = square ? 404 - d * 46 : 304 - d * 31;
    const h = square ? w : w * 1.46;
    const gap = covers.length < 4 ? 254 : 197;
    c.save();
    c.translate(W / 2 + offset * gap, 677 + 14 * d);
    c.rotate(offset * 0.154 - 0.035);
    c.translate(-w / 2, -h / 2);
    c.shadowColor = "#13072570";
    c.shadowOffsetY = 14;
    c.shadowBlur = 26;
    c.fillStyle = "#fff8e6";
    c.beginPath();
    c.roundRect(-6, -6, w + 12, h + 12, 12);
    c.fill();
    c.shadowColor = "transparent";
    c.beginPath();
    c.roundRect(0, 0, w, h, 7);
    c.clip();
    const image = covers[i];
    if (image) {
      const scale = Math.max(w / image.width, h / image.height);
      const iw = image.width * scale, ih = image.height * scale;
      c.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
    } else sleeve(c, data.picks[i], i, w, h, offset);
    c.restore();
  }
}

export function drawCard(kind: Kind, {data, covers}: Awaited<ReturnType<typeof prepare>>, palette: number) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas unavailable");
  const {paper, ink, flare, sticker, label} = palettes(kind)[palette];
  c.fillStyle = paper;
  c.fillRect(0, 0, W, H);
  c.textBaseline = "middle";

  // A ribbon of angled loops picks up the arc of the covers.
  c.strokeStyle = flare;
  c.lineWidth = 7;
  for (let i = 0; i < 32; i++) {
    c.beginPath();
    c.ellipse(540, 672, 858 - i * 3, 126 + 2.2 * i, -0.22 + 0.014 * i, 0, Math.PI * 2);
    c.stroke();
  }
  c.fillStyle = ink;
  for (let i = 0; i < 3; i++) c.fillRect(62 + i * 14, 74 - i * 10, 10, 18 + i * 10);
  font(c, 43, 850, -2);
  c.fillText("SongRanker", 115, 73);
  const heading = kind === "songs" && data.label && data.label !== "Music"
    ? data.label.toUpperCase() + " FAN"
    : "MY " + category[kind].toUpperCase() + " TYPE";
  font(c, 27, 770, 1.8);
  c.textAlign = "right";
  c.fillText(fit(c, heading, 570), 1018, 75);
  headline(c, data.type);
  collage(c, data, covers, kind === "songs");

  c.save();
  c.translate(902, 506);
  c.rotate(0.15);
  burst(c, 0, 0, 106, 18, sticker);
  c.fillStyle = label;
  c.textAlign = "center";
  font(c, 60, 900, -2);
  c.fillText(String(data.total), 0, -13, 142);
  font(c, 20, 850, 1.6);
  c.fillText("RANKED", 0, 31);
  c.restore();
  burst(c, 168, 455, 49, 4, ink, 0.18);
  burst(c, 102, 480, 19, 4, ink, 0.21);
  c.fillStyle = ink;
  c.textAlign = "center";
  let size = 46;
  font(c, size, 620, -1.25);
  while (size > 32 && wrap(c, data.description, 916).length > 3) font(c, --size, 620, -0.8);
  const lines = wrap(c, data.description, 916);
  lines.slice(0, 3).forEach((line, i) => {
    c.fillText(fit(c, line, 916), W / 2, 1035 + (i - (Math.min(lines.length, 3) - 1) / 2) * size * 1.12);
  });

  font(c, 31, 750, -0.4);
  let names = data.picks.map(p => p.title);
  let titleSize = 31;
  while (titleSize > 25 && c.measureText(names.join("  ✦  ")).width > 952) font(c, --titleSize, 750, -0.4);
  while (names.length > 2 && c.measureText(names.join("  ✦  ")).width > 952) names = names.slice(0, -1);
  const titles = names.map(n => fit(c, n, names.length === 1 ? 952 : 450)).join("  ✦  ");
  c.fillText(titles, W / 2, 1170, 955);
  c.fillRect(62, 1222, 956, 2);
  c.textAlign = "left";
  font(c, 31, 800, -0.8);
  c.fillText("What’s your type?", 62, 1282);
  c.textAlign = "right";
  font(c, 29, 660, -0.5);
  c.fillText("songranker.com" + (kind === "songs" ? "" : "/" + kind), 1018, 1282);
  if (data.picks.some(p => p.image?.startsWith("https://static.tvmaze.com/"))) {
    font(c, 17, 550);
    c.fillText("Season art via TVmaze", 1018, 1315);
  }
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) reject(new Error("Image unavailable"));
      else resolve(new File([blob], "songranker-" + kind + ".png", {type: "image/png"}));
      canvas.width = canvas.height = 1;
    }, "image/png");
  });
}
