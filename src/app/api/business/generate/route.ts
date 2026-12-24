import { withSessionLock } from "@/lib/session-lock";
import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { brandReviewSchema, businessBriefSchema } from "@/lib/business/content";
import { startBusinessAssets, startBusinessPlan } from "@/lib/business/service";
import { requireKiosk } from "@/lib/kiosk-auth";

/** Text and images are separate requests so wording is checked before images are paid for. */
const body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("plan"), sessionId: z.string(), brief: businessBriefSchema }),
  z.object({ step: z.literal("assets"), sessionId: z.string(), review: brandReviewSchema }),
]);

export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const input = await parseBody(request, body);
  const job =
    input.step === "plan"
      ? await withSessionLock(input.sessionId, () => startBusinessPlan(input.sessionId, kiosk, input.brief))
      : await withSessionLock(input.sessionId, () => startBusinessAssets(input.sessionId, kiosk, input.review));
  return json({ jobId: job.id }, 202);
});
