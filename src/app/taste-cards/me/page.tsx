import { redirect } from "next/navigation";
import { tasteCardPath } from "@/lib/friends/links";
import { requireAccountId } from "@/lib/session";

// A bookmarkable entry point that follows the signed-in account.
export default async function MyTasteCardPage() {
  redirect(tasteCardPath(await requireAccountId("/taste-cards/me")));
}
