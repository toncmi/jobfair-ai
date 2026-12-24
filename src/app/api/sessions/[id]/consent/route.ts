import { z } from "zod";
import { handle, json, parseBody } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { recordConsent } from "@/lib/sessions";

const body = z.object({
  accepted: z.boolean(),
  policyVersion: z.string().min(1).max(32),
});

export const POST = handle(
  async (request, { params }: { params: Promise<{ id: string }> }) => {
    const kiosk = await requireKiosk(request);
    const { id } = await params;
    const input = await parseBody(request, body);
    return json(await recordConsent(id, kiosk, input));
  },
);
