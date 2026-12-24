import { withSessionLock } from "@/lib/session-lock";
import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { videoRequestSchema } from "@/lib/human/content";
import { startVideo } from "@/lib/human/service";
import { requireKiosk } from "@/lib/kiosk-auth";

const body = videoRequestSchema.extend({ sessionId: z.string() });

/** Starts the video and returns its QR code at once: nobody waits at the kiosk. */
export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId, ...input } = await parseBody(request, body);
  return json(await withSessionLock(sessionId, () => startVideo(sessionId, kiosk, input)), 202);
});
