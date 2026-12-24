import { ApiError, handle, json, readBody } from "@/lib/api";
import { requireKiosk } from "@/lib/kiosk-auth";
import { MAX_PHOTO_BYTES, savePhoto } from "@/lib/photo/service";

const TOO_LARGE = new ApiError(413, "BODY_TOO_LARGE", "ไฟล์ภาพมีขนาดใหญ่เกินไป");

/** Takes the raw image as the body, and the session id in the query string. */
export const POST = handle(async (request) => {
  const kiosk = await requireKiosk(request);
  const sessionId = request.nextUrl.searchParams.get("sessionId") ?? "";

  const data = await readBody(request, MAX_PHOTO_BYTES, TOO_LARGE);

  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  const { id } = await savePhoto(sessionId, kiosk, data, contentType);
  return json({ photoId: id }, 201);
});
