import { handle, json } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { keepSessionAlive } from "@/lib/sessions";

export const POST = handle(
  async (request, { params }: { params: Promise<{ id: string }> }) => {
    const kiosk = await requireKiosk(request);
    const { id } = await params;
    return json({ expiresAt: await keepSessionAlive(id, kiosk) });
  },
);
