import { SITE_NAME, SITE_OG_IMAGE } from "@/lib/site";
import { rankingImage } from "../_components/rankingImage";

const tagline = "Rank your favorite TV shows, head to head";
export const alt = `${SITE_NAME} — ${tagline}`;
export const size = { width: SITE_OG_IMAGE.width, height: SITE_OG_IMAGE.height };
export const contentType = SITE_OG_IMAGE.type;

export default function OpengraphImage() {
  return rankingImage(tagline, "show");
}
