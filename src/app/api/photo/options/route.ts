import { handle, json } from "@/lib/api";
import { db } from "@/lib/db";
import { requireKiosk } from "@/lib/kiosk-auth";

export const dynamic = "force-dynamic";

export const GET = handle(async (request) => {
  await requireKiosk(request);
  const careers = await db.careerCategory.findMany({
    where: { enabled: true },
    orderBy: { sortOrder: "asc" },
    select: { id: true, nameTh: true, tagline: true, imagePath: true, emerging: true },
  });
  return json({ careers });
});
