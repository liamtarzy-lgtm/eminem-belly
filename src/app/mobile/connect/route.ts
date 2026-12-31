import { auth } from "@/auth";
import { SITE_URL } from "@/lib/site";
import { issueMobileCode, mobileValue } from "@/lib/mobile/auth";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
};

function handoff(request: Request) {
  const { searchParams } = new URL(request.url);
  const state = searchParams.get("state");
  const challenge = searchParams.get("challenge");
  if (!state || !challenge || !mobileValue.test(state) || !mobileValue.test(challenge)) return null;
  return { state, challenge };
}

function invalid() {
  return new Response("Please close this page and sign in from the SongRanker iPhone app.", {
    status: 400, headers,
  });
}

function escapeHTML(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export async function GET(request: Request) {
  const params = handoff(request);
  if (!params) return invalid();
  const user = (await auth())?.user;
  const from = "/mobile/connect?" + new URLSearchParams(params);
  if (!user?.id) {
    return new Response(null, {
      status: 303, headers: { ...headers, Location: "/sign-in?" + new URLSearchParams({ from }) },
    });
  }

  // A deliberate tap confirms which of the browser's accounts is being
  // connected. No third-party scripts or cookies are sent to the native app.
  return new Response(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect your iPhone · SongRanker</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101014;color:#fafafa;display:grid;min-height:100svh;place-items:center;font:17px/1.45 system-ui}
main{max-width:430px;padding:28px;text-align:center}h1{font-size:30px;letter-spacing:-1px;line-height:1.15}
b{font-size:20px;letter-spacing:-.7px}b span{color:#ff6666}p{color:#bfbfc8}strong{overflow-wrap:anywhere;color:white}
button{border:0;border-radius:30px;width:100%;font:inherit;font-weight:700;background:#ff6666;color:#140909;padding:15px;cursor:pointer}
small{display:block;margin-top:18px;color:#aaaab5}
</style></head>
<body><main><b>Song <span>·</span> Ranker</b><h1>Sync your song rankings?</h1>
<p>Signed in as <strong>${escapeHTML(user.email ?? user.name ?? "SongRanker user")}</strong></p>
<p>SongRanker on this iPhone can view your song lists and save your picks to this account. Guest lists stay on your phone.</p>
<form method="post" action="${escapeHTML(from)}">
<input type="hidden" name="account" value="${escapeHTML(user.id)}">
<button type="submit">Continue to SongRanker</button></form>
<small>Only continue if you started this sign-in on your iPhone. Close this window to cancel.</small>
</main></body></html>`, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}

export async function POST(request: Request) {
  const params = handoff(request);
  const origin = request.headers.get("origin");
  // Next normalizes the loopback address to localhost in request.url.
  // Check the browser's actual Host and never trust a forwarded origin.
  const local = !process.env.VERCEL && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? "");
  if (!params || !origin || (!local && origin !== SITE_URL) ||
      new URL(origin).host !== request.headers.get("host") ||
      request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") {
    return invalid();
  }
  const user = (await auth())?.user;
  if (!user?.id || (await request.formData()).get("account") !== user.id) return invalid();
  const code = await issueMobileCode(user.id, params.challenge);
  if (!code) return invalid();
  const callback = new URL("com.songranker.ios://auth");
  callback.search = new URLSearchParams({ code, state: params.state }).toString();
  return new Response(null, { status: 303, headers: { ...headers, Location: callback.href } });
}
