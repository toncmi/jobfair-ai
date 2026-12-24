import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { ApiError, clientIp, handle } from "@/lib/api";
import { findDownloadBundle } from "@/lib/artifacts";
import { db } from "@/lib/db";
import { enforceRateLimit } from "@/lib/rate-limit";
import { readStoredFile, resolveStoragePath } from "@/lib/storage";

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "video/mp4": "mp4",
};

/** Phones only play video from a server that answers byte-range requests. */
async function videoResponse(storagePath: string, range: string | null, filename: string) {
  const file = resolveStoragePath(storagePath);
  const { size } = await stat(file);
  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Content-Disposition": `inline; filename="${filename}"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  };

  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
  if (match && (match[1] || match[2])) {
    let start = match[1] ? Number(match[1]) : size - Number(match[2]);
    let end = match[1] && match[2] ? Number(match[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(stream, { headers: { ...headers, "Content-Length": String(size) } });
}

/** Public by design: the unguessable token is the access control. */
export const GET = handle(
  async (request, { params }: { params: Promise<{ token: string }> }) => {
    await enforceRateLimit(`download:${clientIp(request)}`, 60, 60_000);
    const { token } = await params;

    const expired = new ApiError(404, "LINK_EXPIRED", "ลิงก์นี้หมดอายุแล้ว");
    const bundle = await findDownloadBundle(token);
    if (!bundle) throw expired;
    if (bundle.state === "pending") throw new ApiError(409, "NOT_READY", "ผลงานยังสร้างไม่เสร็จ");
    if (bundle.state === "failed") throw new ApiError(410, "GENERATION_FAILED", "สร้างผลงานไม่สำเร็จ");

    const fileId = request.nextUrl.searchParams.get("file");
    const file = fileId ? bundle.files.find((item) => item.id === fileId) : bundle.main;
    if (!file) throw expired;

    const range = request.headers.get("range");
    // A player fetching later byte ranges is one view, not many downloads.
    if (!range || range.startsWith("bytes=0-")) {
      await db.artifact.update({
        where: { id: file.id },
        data: { downloadCount: { increment: 1 } },
      });
    }

    const name = `${file.label}.${EXTENSIONS[file.mimeType] ?? "bin"}`;
    if (file.mimeType === "video/mp4") return videoResponse(file.storagePath, range, name);

    return new Response(new Uint8Array(await readStoredFile(file.storagePath)), {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  },
);
