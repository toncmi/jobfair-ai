import { withSessionLock } from "@/lib/session-lock";
import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { interviewSetupSchema } from "@/lib/interview/content";
import { publicInterviewer } from "@/lib/interview/interviewer";
import { startInterview } from "@/lib/interview/service";
import { requireKiosk } from "@/lib/kiosk-auth";

const body = z.object({
  sessionId: z.string(),
  setup: interviewSetupSchema,
});

export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId, setup } = await parseBody(request, body);
  const job = await withSessionLock(sessionId, () => startInterview(sessionId, kiosk, setup));
  return json({ jobId: job.id, interviewer: publicInterviewer(sessionId) }, 202);
});
