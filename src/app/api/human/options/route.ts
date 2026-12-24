import { LOCAL_PRESENTER } from "@/lib/activities";
import { localPack } from "@/lib/local-pack";
import { handle, json } from "@/lib/api";
import { TOPICS } from "@/lib/human/content";
import { usableAvatars } from "@/lib/human/service";
import { requireKiosk } from "@/lib/kiosk-auth";

export const dynamic = "force-dynamic";

/** No presenters with confirmed image rights means the activity is shown as closed. */
export const GET = handle(async (request) => {
  await requireKiosk(request);
  const scripts = localPack()?.scripts;
  const topics = scripts ? TOPICS.map(t => ({ ...t, example: LOCAL_PRESENTER ? scripts[t.id]?.replaceAll("ค่ะ", "ครับ") : scripts[t.id] })) : TOPICS;
  return json({ avatars: await usableAvatars(), topics });
});
