import { auth } from "@/auth";
import { NextResponse } from "next/server";

// Every page is public — visitors rank as guests and only sign in to save
// (pages that need an account gate themselves). The proxy just tidies up
// around sign-in.
export default auth((req) => {
  const { nextUrl } = req;
  // Invite links redirect to a clean ranking URL first. Keep the secret
  // out of /claim and let the normal guest handoff run on that ranking.
  if (!req.auth || nextUrl.pathname.startsWith("/invite/")) return;

  // Signed in but still carrying guest rankings: fold them into the account.
  if (req.cookies.has("guest") && nextUrl.pathname !== "/claim") {
    const url = new URL("/claim", nextUrl);
    const next = nextUrl.pathname === "/sign-in" ? "/" : nextUrl.pathname + nextUrl.search;
    if (next !== "/") url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }
  if (nextUrl.pathname === "/sign-in") {
    return NextResponse.redirect(new URL("/", nextUrl));
  }
});

export const config = {
  // Quick rounds are independent of account sign-in and guest list claiming.
  matcher: ["/((?!api/|play(?:/|$)|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
