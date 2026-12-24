import { handle, json } from "@/lib/api";
import { issueDownloadQr } from "@/lib/artifacts";
import { requireKiosk } from "@/lib/kiosk-auth";

export const POST = handle(
  async (request, { params }: { params: Promise<{ id: string }> }) => {
    const kiosk = await requireKiosk(request);
    const { id } = await params;
    return json(await issueDownloadQr(id, kiosk));
  },
);
