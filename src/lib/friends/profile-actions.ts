"use server";

import { revalidatePath } from "next/cache";
import { sameAccount } from "./account";
import { saveProfileSettings, setProfileSharing } from "./profile-settings";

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
  const token = await setProfileSharing(id, enabled);
  revalidatePath("/friends", "layout");
  revalidatePath("/p/[token]", "layout");
  return { token };
}
