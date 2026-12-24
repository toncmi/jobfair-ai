import { handle, json } from "@/lib/api";
import { AUDIENCES, BRAND_STYLES } from "@/lib/business/content";
import { db } from "@/lib/db";
import { requireKiosk } from "@/lib/kiosk-auth";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => {
  await requireKiosk(request);
  const categories = await db.businessCategory.findMany({
    where: { enabled: true },
    orderBy: { sortOrder: "asc" },
    select: { id: true, nameTh: true },
  });
  return json({ categories, audiences: AUDIENCES, styles: BRAND_STYLES });
});
