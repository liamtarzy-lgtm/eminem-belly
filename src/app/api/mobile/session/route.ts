import { z } from "zod";
import { mobileValue, redeemMobileCode, revokeMobileSession } from "@/lib/mobile/auth";

const headers = { "Cache-Control": "private, no-store" };
const field = z.string().regex(mobileValue);
const exchange = z.strictObject({ code: field, verifier: field });

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      Number(request.headers.get("content-length")) > 1024) {
    return new Response(null, { status: 400, headers });
  }
  const body = exchange.safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400, headers });
  const token = await redeemMobileCode(body.data.code, body.data.verifier);
  return token
    ? Response.json({ token }, { headers })
    : new Response(null, { status: 401, headers });
}

export async function DELETE(request: Request) {
  await revokeMobileSession(request);
  return new Response(null, { status: 204, headers });
}
