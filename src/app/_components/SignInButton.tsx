import { signIn } from "@/auth";
import { signInReturnPath } from "@/lib/site";
import { pagePath } from "@/lib/analytics/events";

/**
 * "Continue with Google". After sign-in the visitor passes through /claim,
 * which moves anything they ranked as a guest onto their account.
 */
export function SignInButton({
  next,
  label = "Continue with Google",
  primary = false,
}: {
  /** where to land afterwards (path) */
  next?: string;
  label?: string;
  primary?: boolean;
}) {
  const safeNext = signInReturnPath(next);
  return (
    <form
      data-google-login={pagePath(safeNext?.split("?")[0] ?? "/")}
      action={async () => {
        "use server";
        await signIn("google", {
          redirectTo: safeNext ? `/claim?login=1&next=${encodeURIComponent(safeNext)}` : "/claim?login=1",
        });
      }}
      className="w-full"
    >
      <button
        type="submit"
        className={
          primary
            ? "w-full rounded-lg bg-(--accent) px-4 py-3 font-semibold text-white hover:bg-(--accent-soft)"
            : "w-full rounded-lg border border-(--border) bg-(--surface) px-4 py-3 font-medium hover:border-(--accent) hover:bg-(--surface-2)"
        }
      >
        {label}
      </button>
      <p className="mx-auto mt-3 max-w-sm text-center text-xs leading-relaxed text-neutral-400">
        New profiles and lists are public by default and can appear in search with your name and photo.
        You can make either private.
      </p>
    </form>
  );
}
