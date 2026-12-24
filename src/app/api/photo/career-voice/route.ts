import { ApiError, handle, json, readBody } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { MAX_CAREER_VOICE_BYTES, transcribeCareer } from "@/lib/photo/custom-career";
import { withSessionLock } from "@/lib/session-lock";

const TOO_LARGE = new ApiError(413, "BODY_TOO_LARGE", "เสียงยาวเกินไป พูดสั้นๆ แค่ชื่ออาชีพ");

/** Takes a short WAV of the visitor saying a career. Returns the text; the audio is not kept. */
export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const sessionId = request.nextUrl.searchParams.get("sessionId") ?? "";
  const audio = await readBody(request, MAX_CAREER_VOICE_BYTES, TOO_LARGE);
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  return json(await withSessionLock(sessionId, () => transcribeCareer(sessionId, kiosk, audio, contentType)));
});
