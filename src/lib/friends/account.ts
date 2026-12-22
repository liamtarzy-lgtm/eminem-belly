import "server-only";
import { getViewer } from "@/lib/session";

// After a sign-in change in another tab, never act on behalf of a different
// account from the one that rendered the page.
export async function sameAccount(expectedId: string) {
  const viewer = await getViewer();
  return viewer && !viewer.isGuest && viewer.userId === expectedId ? viewer.userId : null;
}
