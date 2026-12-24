import { withSessionLock } from "@/lib/session-lock";
import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { finishInterview } from "@/lib/interview/service";
import { requireKiosk } from "@/lib/kiosk-auth";

const body = z.object({ sessionId: z.string() });

export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId } = await parseBody(request, body);
  const job = await withSessionLock(sessionId, () => finishInterview(sessionId, kiosk));
  return json({ jobId: job.id }, 202);
});
