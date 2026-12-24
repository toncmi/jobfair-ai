import { handle, json } from "@/lib/api";
import { getReport } from "@/lib/interview/service";
import { requireKiosk } from "@/lib/kiosk-auth";

export const dynamic = "force-dynamic";

/** The id is the session id: a report belongs to its open session on its own kiosk. */
export const GET = handle(
  async (request, { params }: { params: Promise<{ id: string }> }) => {
    const kiosk = await requireKiosk(request);
    const { id } = await params;
    return json(await getReport(id, kiosk));
  },
);
