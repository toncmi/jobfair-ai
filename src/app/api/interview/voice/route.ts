import { withSessionLock } from "@/lib/session-lock";
import { ApiError, handle, json, readBody } from "@/lib/api";
import { MAX_VOICE_BYTES, submitVoice } from "@/lib/interview/service";
import { requireKiosk } from "@/lib/kiosk-auth";

const TOO_LARGE = new ApiError(413, "BODY_TOO_LARGE", "ไฟล์เสียงมีขนาดใหญ่เกินไป");

/** Takes a WAV file as the body. Session and question are in the query string. */
export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const sessionId = request.nextUrl.searchParams.get("sessionId") ?? "";
  const position = Number(request.nextUrl.searchParams.get("position"));

  const data = await readBody(request, MAX_VOICE_BYTES, TOO_LARGE);

  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  const job = await withSessionLock(sessionId, () => submitVoice(sessionId, kiosk, position, data, contentType));
  return json({ jobId: job.id }, 202);
});
