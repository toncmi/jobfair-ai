import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, handle, parseBody } from "@/lib/api";
import { limitLoginAttempts, login, setAdminCookie } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().trim().min(3).max(120),
  password: z.string().min(1).max(200),
});

export const POST = handle(async (request) => {
  const ip = clientIp(request);
  // Refuse a flood before reading any body.
  await limitLoginAttempts(ip);
  const { email, password } = await parseBody(request, schema);
  const { token, expiresAt } = await login(email, password, ip);
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  setAdminCookie(response, token, expiresAt);
  return response;
});
