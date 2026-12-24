import { createServer, request, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { BlockList } from "node:net";
import { findDownloadBundle } from "../../src/lib/artifacts";
import { redis } from "../../src/lib/redis";
import { enforceRateLimit } from "../../src/lib/rate-limit";
import { env } from "../../src/lib/env";

function page(res: ServerResponse, title: string, body: string, pending = false) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  ${pending ? '<meta http-equiv="refresh" content="5">' : ""}<title>Job Fair 2027</title>
  <style>body{margin:0 auto;padding:20px;max-width:460px;text-align:center;background:#07162f;color:white;font:17px system-ui}
  b{color:#5eedff;letter-spacing:2px}h1{font-size:25px;margin:12px 0}video{display:block;margin:auto;max-height:54dvh;max-width:100%;border-radius:16px}
  a,button{display:block;box-sizing:border-box;font:inherit;margin:14px auto;width:100%;padding:12px;border-radius:14px;color:#04172f;background:#4deafa;text-decoration:none;border:none}button,summary{color:#ffcece;background:none;cursor:pointer}p{color:#cce3ff;font-size:15px}</style>
  <b>JOB FAIR 2027</b><h1>${title}</h1>${body}</html>`);
}

// Only token-scoped local video links are reachable over Wi-Fi. No Next dev server or admin access.
export async function startReceiver() {
  const entries = Object.entries(networkInterfaces()).filter(([name]) =>
    process.env.PRESENTER_INTERFACE
      ? name === process.env.PRESENTER_INTERFACE
      : /wi-fi|wifi|ethernet|wlan/i.test(name) && !/virtual|vethernet/i.test(name),
  );
  const iface = entries
    .sort(([a], [b]) => Number(/wi-fi|wifi|wlan/i.test(b)) - Number(/wi-fi|wifi|wlan/i.test(a)))
    .flatMap(([, items]) => items ?? [])
    .find(
      (a) =>
        a.family === "IPv4" && !a.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
    );
  if (!iface?.cidr) throw Error("No private LAN. Set PRESENTER_INTERFACE to your Wi-Fi adapter.");
  const allowed = new BlockList();
  allowed.addSubnet(iface.address, Number(iface.cidr.split("/")[1]));
  const host = iface.address + ":3910";
  const origin = process.env.PRESENTER_PUBLIC_URL || "http://" + host;
  const publicHost = new URL(origin).host;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'",
    );
    const ip = req.socket.remoteAddress;
    if(req.url==="/health"&&req.method==="GET") return page(res,"เชื่อมต่อจุดรับวิดีโอได้แล้ว","<p>Job Fair 2027 · บูธ 03</p>");
    const match = /^\/r\/([A-Za-z0-9_-]{43})(?:\/(play|download|erase))?$/.exec(req.url ?? "");
    const viaTunnel = !!process.env.PRESENTER_PUBLIC_URL && ip === iface.address && req.headers.host === publicHost;
    if (!ip || (!allowed.check(ip) && !viaTunnel) || (req.headers.host !== host && !viaTunnel) || !match) {
      res.writeHead(404).end();
      return;
    }
    const [, token, action] = match;
    const erase = action === "erase";
    if (!token || (erase ? req.method !== "POST" || req.headers.origin !== origin : req.method !== "GET")) {
      res.writeHead(403).end();
      return;
    }
    try {
      await enforceRateLimit("presenter-lan:" + ip, 120, 60_000);
      const result = await findDownloadBundle(token);
      if (
        !result ||
        (result.state === "ready" &&
          (result.main.label !== "video" ||
            (result.main.job?.output as { renderer?: string } | null)?.renderer !== "local"))
      ) {
        res.statusCode = 404;
        return page(res, "ลิงก์หมดอายุหรือถูกลบแล้ว", "");
      }
      if (result.state === "pending")
        return page(res, "กำลังสร้างวิดีโอ", "<p>รอสักครู่ หน้านี้จะอัปเดตเองทุก 5 วินาที</p>", true);
      if (result.state === "failed")
        return page(res, "สร้างวิดีโอไม่สำเร็จ", "<p>โปรดแจ้งเจ้าหน้าที่บูธ 03</p>");
      if (!action) {
        const expires = result.main.expiresAt.toLocaleString("th-TH", { timeZone: "Asia/Bangkok" });
        return page(
          res,
          "วิดีโอพิธีกรของคุณ",
          `<video playsinline controls preload="metadata" src="/r/${token}/play"></video>
          <a download="JobFair-2027.mp4" href="/r/${token}/download">ดาวน์โหลดวิดีโอ MP4</a>
          <p>พิธีกรการ์ตูนและเสียงสังเคราะห์<br>ดาวน์โหลดก่อนออกจาก Wi-Fi ของงาน<br>หมดอายุ ${expires}</p>
          <details><summary>ลบผลงาน</summary><form method="post" action="/r/${token}/erase"><button>ยืนยันลบถาวร</button></form></details>`,
        );
      }
      const headers: Record<string, string> = { [env().CLIENT_IP_HEADER]: ip };
      if (action === "play" && req.headers.range) headers.range = req.headers.range;
      if (erase) headers.origin = new URL(env().PUBLIC_BASE_URL).origin;
      const upstream = request(
        {
          hostname: "127.0.0.1",
          port: 3900,
          method: req.method,
          path: "/api/artifacts/" + token + (erase ? "/erase" : ""),
          headers,
        },
        (stream) => {
          res.statusCode = stream.statusCode ?? 502;
          if (erase || ![200, 206].includes(res.statusCode)) {
            stream.resume();
            return page(res, erase && res.statusCode === 200 ? "ลบผลงานแล้ว" : "ไม่สามารถดำเนินการได้", "");
          }
          for (const key of ["content-type", "content-length", "content-range", "accept-ranges"]) {
            const value = stream.headers[key];
            if (value) res.setHeader(key, value);
          }
          if (action === "download")
            res.setHeader("Content-Disposition", 'attachment; filename="JobFair-2027.mp4"');
          stream.on("error", () => res.destroy()).pipe(res);
        },
      );
      upstream.on("error", () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      res.on("close", () => upstream.destroy());
      upstream.end();
    } catch {
      res.writeHead(503).end();
    }
  });
  await new Promise<void>((ok, fail) => server.once("error", fail).listen(3910, iface.address, ok));
  const beat = () => redis().set("presenter:receiver", origin, "EX", 30);
  await beat();
  setInterval(() => beat().catch(() => console.warn("Receiver heartbeat unavailable")), 10000).unref();
  console.log("Local video receiver ready", origin);
}
