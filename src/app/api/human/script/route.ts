import { withSessionLock } from "@/lib/session-lock";
import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { scriptRequestSchema } from "@/lib/human/content";
import { startScript } from "@/lib/human/service";
import { requireKiosk } from "@/lib/kiosk-auth";

const body = scriptRequestSchema.extend({ sessionId: z.string() });

export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId, ...input } = await parseBody(request, body);
  const job = await withSessionLock(sessionId, () => startScript(sessionId, kiosk, input));
  return json({ jobId: job.id }, 202);
});
