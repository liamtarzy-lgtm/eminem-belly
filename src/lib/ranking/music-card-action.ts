"use server";

import { db } from "@/db";
import { getCurrentList } from "@/lib/lists";
import { getViewer } from "@/lib/session";
import { cachedCatalog, sampleFor } from "./fan-service";
import { fanTarget, fanType } from "./fan-type";
import { minimumMusicPicks, musicCard, type MusicCard } from "./music-card";
import { getRanking, withDisplayRanks } from "./queries";

export async function getMusicCard(): Promise<MusicCard | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return null;
  const list = await getCurrentList();
  const rows = withDisplayRanks(await getRanking(viewer.userId, list.key));
  if (rows.length < minimumMusicPicks) return null;
  if (list.kind === "all") return musicCard(rows);

  // Match the artist page's unlock and sampling rules. Opening a card
  // may read an existing analysis but never triggers a model request.
  const id = list.artist.deezerArtistId;
  const sample = list.curated && rows.length < fanTarget(0) ? [] : await sampleFor(id);
  const catalog = rows.length >= fanTarget(sample.length) ? await cachedCatalog(db.$client, id) : null;
  return musicCard(rows, list.artist, fanType(list.artist, rows, sample, catalog));
}
