import { mobileAccount } from "@/lib/mobile/auth";
import { mobileLists, mobileMove, mobilePlay, mobileStandings } from "@/lib/mobile/rankings";
import { StaleComparison } from "@/lib/ranking/engine";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  if (error instanceof StaleComparison) {
    return json({ error: "Your ranking changed. Reload your matchup." }, 409);
  }
  return json({ error: "Rankings are temporarily unavailable." }, 503);
}

export async function GET(request: Request) {
  try {
    const account = await mobileAccount(request);
    if (!account) return json({ error: "Sign in to see your rankings." }, 401);
    const query = new URL(request.url).searchParams;
    const raw = query.get("artistId");
    if (raw === null) {
      const { id, name, email } = account;
      return json({ user: { id, name, email }, lists: await mobileLists(id) });
    }
    if (!/^(0|[1-9]\d*)$/.test(raw) || !Number.isSafeInteger(Number(raw)) || query.getAll("artistId").length > 1) {
      return json({ error: "Invalid artist." }, 400);
    }
    return json({ items: await mobileStandings(account.id, Number(raw)) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const account = await mobileAccount(request);
    if (!account) return json({ error: "Sign in to rank songs." }, 401);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
        Number(request.headers.get("content-length")) > 1024) {
      return json({ error: "Invalid ranking request." }, 400);
    }
    const move = mobileMove.safeParse(await request.json().catch(() => null));
    if (!move.success) return json({ error: "Invalid ranking request." }, 400);
    return json(await mobilePlay(account.id, move.data));
  } catch (error) {
    return failure(error);
  }
}
