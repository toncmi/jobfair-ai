import { ApiError, clientIp, handle, json } from "@/lib/api";
import { assertSameOrigin, audit } from "@/lib/admin/auth";
import { findDownloadBundle } from "@/lib/artifacts";
import { eraseSession } from "@/lib/maintenance";
import { enforceRateLimit } from "@/lib/rate-limit";

/** The visitor deletes their own result. The unguessable token is the access control. */
export const POST = handle(async (request, { params }: { params: Promise<{ token: string }> }) => {
  assertSameOrigin(request);
  await enforceRateLimit(`erase:${clientIp(request)}`, 10, 60_000);
  const { token } = await params;

  const bundle = await findDownloadBundle(token);
  if (!bundle || bundle.state !== "ready") {
    throw new ApiError(404, "LINK_EXPIRED", "ลิงก์นี้หมดอายุหรือถูกลบไปแล้ว");
  }
  const sessionId = bundle.main.sessionId;
  const result = await eraseSession(sessionId);
  await audit(null, "visitor.erase", "session", sessionId, result);
  return json({ ok: true });
});
