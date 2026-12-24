import { handle, json } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { createSession } from "@/lib/sessions";

export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const session = await createSession(kiosk);
  return json({ id: session.id, stage: session.stage, expiresAt: session.expiresAt }, 201);
});
