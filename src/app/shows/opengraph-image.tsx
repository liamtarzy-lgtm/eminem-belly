import { SITE_NAME } from "@/lib/site";
import { rankingImage, rankingImageSize } from "../_components/rankingImage";

const tagline = "Rank your favorite TV shows, head to head";
export const alt = `${SITE_NAME} — ${tagline}`;
export const size = rankingImageSize;
export const contentType = "image/png";

export default function OpengraphImage() {
  return rankingImage(tagline, "show");
}
