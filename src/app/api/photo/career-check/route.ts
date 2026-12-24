import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { checkCustomCareer, MAX_CAREER_TEXT_LENGTH } from "@/lib/photo/custom-career";
import { withSessionLock } from "@/lib/session-lock";

const body = z.object({ sessionId: z.string(), text: z.string().max(MAX_CAREER_TEXT_LENGTH * 2) });

/** Checks a career the visitor said or typed, and returns it written up for the portrait. */
export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId, text } = await parseBody(request, body);
  return json(await withSessionLock(sessionId, () => checkCustomCareer(sessionId, kiosk, text)));
});
