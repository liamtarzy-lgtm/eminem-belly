import { rankingImage, rankingImageSize } from "./_components/rankingImage";

export const alt = "Song Ranker — rank any artist's songs, head to head";
export const size = rankingImageSize;
export const contentType = "image/png";

export default function OpengraphImage() {
  return rankingImage("Rank any artist’s songs, head to head", "song");
}
