import { SITE_OG_IMAGE } from "@/lib/site";
import { rankingImage } from "./_components/rankingImage";

export const alt = SITE_OG_IMAGE.alt;
export const size = { width: SITE_OG_IMAGE.width, height: SITE_OG_IMAGE.height };
export const contentType = SITE_OG_IMAGE.type;

export default function OpengraphImage() {
  return rankingImage("Rank any artist’s songs, head to head", "song");
}
