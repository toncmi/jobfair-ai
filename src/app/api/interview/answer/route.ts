import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { saveAnswer } from "@/lib/interview/service";
import { requireKiosk } from "@/lib/kiosk-auth";

const body = z.object({
  sessionId: z.string(),
  position: z.number().int().min(0).max(7),
  transcript: z.string().max(6000).optional(),
  skipped: z.boolean(),
});

export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId, ...input } = await parseBody(request, body);
  await saveAnswer(sessionId, kiosk, input);
  return json({ ok: true });
});
