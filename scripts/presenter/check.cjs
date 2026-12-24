const { chromium } = require(process.env.JOBFAIR_PLAYWRIGHT_PATH || "playwright-core");

const { execFileSync } = require("child_process"),
  fs = require("fs"),
  assert = require("node:assert/strict");
const sample = process.argv.includes("--sample");
const dir = "claudedocs/film/";
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const { db } = await import("../../src/lib/db.ts");
  let b = await chromium.launch({ channel: "chrome" }),
    p = await b.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
  try {
    const options = await (
      await fetch("http://127.0.0.1:3900/api/human/options", { headers: { "X-Kiosk": "human" } })
    ).json();
    assert.equal(options.avatars[0].imagePath, "/avatars/local-blue.png");
    p.setDefaultTimeout(26000);
    const wait = (ms) => p.waitForTimeout(ms),
      click = (name) => p.getByRole("button", { name, exact: typeof name === "string" }).click();
    const shot = async (name) => {
      await wait(400);
      await p.screenshot({ path: dir + "booth03-" + name + ".png" });
    };
    await p.goto("http://127.0.0.1:3900/kiosk/human");
    await p.addStyleTag({ content: "nextjs-portal{display:none}" });
    await click("เริ่มสร้างวิดีโอ");
    await p.getByText(/เครื่องที่บูธจะสร้างเสียง/).waitFor();
    await click("ยินยอมและเริ่ม");
    await p.locator(".presenter").first().waitFor();
    await shot("choose");
    await p
      .locator(".presenter")
      .nth(sample ? 1 : 0)
      .click();
    await p
      .locator(".human-choice")
      .nth(sample ? 2 : 3)
      .click();
    await click(/ใช้บทตัวอย่าง/);
    await shot("script");
    if (sample) assert.match(await p.locator(".teleprompter__script").innerText(), /ครับ/);
    const response = p.waitForResponse((r) => r.url().endsWith("/api/human/generate"));
    const start = Date.now();
    await click("สร้างวิดีโอ");
    const r = await response;
    console.log("generate", r.status());
    const { jobId } = await r.json();
    assert(jobId);
    const job = await db.aiJob.findUniqueOrThrow({ where: { id: jobId } });
    assert.equal(job.input.renderer, "local");
    const qr = p.locator(".ticket__qr img");
    await qr.waitFor();
    await wait(700);
    const image = await qr.screenshot();
    const url = execFileSync(
      "python",
      [
        "-c",
        "import sys,cv2,numpy as np;im=cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(),np.uint8),0);print(cv2.QRCodeDetector().detectAndDecode(cv2.resize(im,None,fx=4,fy=4,interpolation=cv2.INTER_NEAREST))[0])",
      ],
      { input: image },
    )
      .toString()
      .trim();
    if (!url) {
      throw Error("QR decode failed");
    }
    assert.equal(new URL(url).port, "3910");
    console.log("QR decoded", new URL(url).origin);
    await p.addStyleTag({ content: ".ticket__qr img{filter:blur(18px)}" });
    await shot("qr");
    await click("จบการใช้งาน");
    const mobile = await b.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      acceptDownloads: true,
    });
    await mobile.goto(url);
    console.log("phone", await mobile.locator("h1").innerText());
    await mobile.locator("video").waitFor({ timeout: 190000 });
    await mobile.locator("video").evaluate((v) => v.play());
    await mobile.waitForTimeout(1050);
    console.log(
      "playback",
      await mobile.locator("video").evaluate((v) => [v.currentTime, v.duration, v.videoWidth, v.videoHeight]),
    );
    assert(
      await mobile
        .locator("video")
        .evaluate((v) => v.currentTime > 0 && v.videoWidth === 720 && v.videoHeight === 1280),
    );
    await mobile.screenshot({ path: dir + "booth03-phone.png" });
    const download = mobile.waitForEvent("download");
    await mobile.locator("a").click();
    await (await download).saveAs(dir + (sample ? "Booth03-JobFair.mp4" : "Booth03-Blue.mp4"));
    const range = await fetch(url + "/play", { headers: { Range: "bytes=0-1023" } });
    assert.equal(range.status, 206);
    assert.equal((await range.arrayBuffer()).byteLength, 1024);
    const result = await db.aiJob.findUnique({ where: { id: jobId } });
    const usage = await db.aiUsage.count({ where: { sessionId: job.sessionId } });
    assert.equal(usage, 0);
    assert.equal(result.externalId, null);
    assert.equal(result.status, "SUCCEEDED");
    console.log(
      "MP4 downloaded",
      fs.statSync(dir + (sample ? "Booth03-JobFair.mp4" : "Booth03-Blue.mp4")).size,
      "bytes, range 206, API calls logged",
      usage,
      "elapsed",
      (Date.now() - start) / 1000,
    );
    if (sample) {
      await require("qrcode").toFile(dir + "Booth03-Sample-QR.png", url, { width: 480, margin: 4 });
      console.log("Sample QR ready", result.finishedAt);
      return;
    }
    mobile.on("response", (res) => {
      if (res.url().endsWith("/erase")) console.log("erase status", res.status());
    });
    await mobile.locator("summary").click();
    await mobile.locator("button").click();
    await mobile.getByText("ลบผลงานแล้ว", { exact: true }).waitFor();
    assert.equal((await fetch(url)).status, 404);
    console.log("erase ok");
  } catch (e) {
    console.log(e.message.replace(/[a-zA-Z0-9_-]{35,}/g, "[hidden]").slice(0, 320));
    console.log((await p.locator("body").innerText()).slice(-240));
    process.exitCode = 1;
  } finally {
    await b.close();
    await db.$disconnect();
  }
})();
