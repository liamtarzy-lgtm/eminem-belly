"use server";

import { revalidatePath } from "next/cache";
import { sameAccount } from "./account";
import { saveProfileSettings, setProfileSharing } from "./profile-settings";
import { getVisibility, isScope, setVisibility, type VisibilityScope } from "./visibility";

const stale = { error: "Your account changed. Refresh and try again." };

export async function saveProfileAction(accountId: string, form: FormData) {
  const id = await sameAccount(accountId);
  if (!id || !(form instanceof FormData)) return stale;
  const result = await saveProfileSettings(id, form);
  if ("ok" in result) revalidatePath("/", "layout");
  return result;
}

export async function shareProfileAction(accountId: string, enabled: boolean) {
  const id = await sameAccount(accountId);
  if (!id || typeof enabled !== "boolean") return stale;
  if (enabled && (await getVisibility(id, "profile")).profile !== "unlisted") {
    return { error: "Profile visibility changed. Refresh and try again." };
  }
  const token = await setProfileSharing(id, enabled);
  revalidatePath("/friends", "layout");
  revalidatePath("/p/[token]", "layout");
  return { token };
}

export async function changeVisibilityAction(accountId: string, scope: VisibilityScope, makePublic: boolean) {
  const id = await sameAccount(accountId);
  if (!id || typeof makePublic !== "boolean" || !isScope(scope)) return stale;
  if (!await setVisibility(id, scope, makePublic ? "public" : "private")) {
    return { error: "Check your profile visibility and refresh this page." };
  }
  revalidatePath("/", "layout");
  return { ok: true as const };
}
