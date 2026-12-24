import { z } from "zod";
import { handle, parseBody } from "@/lib/api";
import { speakLine, speechLineSchema } from "@/lib/interview/interviewer";
import { requireKiosk } from "@/lib/kiosk-auth";

const body = z.object({ sessionId: z.string(), line: speechLineSchema });

/** The interviewer's voice for a question or a fixed phrase of this session, as MP3. */
export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const { sessionId, line } = await parseBody(request, body);
  const { audio, caption } = await speakLine(sessionId, kiosk, line);
  return new Response(new Uint8Array(audio), {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      // Shown on screen while it plays, for anyone who cannot hear it in the hall.
      "X-Caption": encodeURIComponent(caption),
    },
  });
});
