import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { startPortrait } from "@/lib/photo/service";
import { withSessionLock } from "@/lib/session-lock";

/** The career is either one from the list or one the visitor named and the check approved. */
const body = z.union([
  z.object({ sessionId: z.string(), careerId: z.uuid() }).strict(),
  z.object({ sessionId: z.string(), customCareerId: z.uuid() }).strict(),
]);

export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId, ...choice } = await parseBody(request, body);
  const job = await withSessionLock(sessionId, () => startPortrait(sessionId, kiosk, choice));
  return json({ jobId: job.id }, 202);
});
