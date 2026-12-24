// Original slideshow of local UI evidence. Requires Chrome and ffmpeg.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

async function main() {
  const playwrightPath = process.env.JOBFAIR_PLAYWRIGHT_PATH;
  if (!playwrightPath) throw new Error("Set JOBFAIR_PLAYWRIGHT_PATH to an installed playwright-core folder");
  const { chromium } = require(playwrightPath);
  const root = path.resolve(__dirname, "..");
  const work = path.join(root, "claudedocs/staging/promo");
  fs.mkdirSync(work, { recursive: true });
  const scenes = [
    ["01", "ค้นพบประสบการณ์ AI เพื่ออาชีพ", "home-1366.png"],
    ["02", "ซ้อมสัมภาษณ์ เพิ่มความมั่นใจ", "interview-question.png"],
    ["03", "เขียนบทให้พิธีกรดิจิทัล", "review-long.png"],
  ];
  const font = fs.readFileSync(path.join(root, "node_modules/@expo-google-fonts/bai-jamjuree/700Bold/BaiJamjuree_700Bold.ttf")).toString("base64");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    for (const [index, title, file] of scenes) {
      const image = fs.readFileSync(path.join(root, "claudedocs/screens", file)).toString("base64");
      await page.setContent(`<style>@font-face{font-family:thai;src:url(data:font/ttf;base64,${font})}*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at top right,#173b70,#071133 70%);color:white;font-family:thai}header{display:flex;justify-content:space-between;margin:30px 55px 0;color:#56eaff;font-size:18px}h1{font-size:38px;margin:14px 55px}img{display:block;width:1060px;height:510px;object-fit:contain;margin:auto;border:1px solid #35dff780;border-radius:18px}footer{margin:15px 55px;font-size:14px;color:#b9cce9}</style><header><span>JOB FAIR 2570 · CHIANG MAI</span><span>BOOTH ${index}</span></header><h1>${title}</h1><img src="data:image/png;base64,${image}"><footer>ภาพสาธิตจากระบบ · ผลงานและคำตอบใช้ข้อมูลตัวอย่าง · ผลงานส่วนบุคคลสร้างเมื่อผู้เข้าร่วมเลือกใช้งาน</footer>`);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(work, index + ".png") });
    }
  } finally { await browser.close(); }
  for (const [index] of scenes) {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-loop", "1", "-i", path.join(work, index + ".png"), "-t", "5", "-vf", "fade=t=in:st=0:d=0.35,fade=t=out:st=4.65:d=0.35", "-r", "24", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(work, index + ".mp4")]);
  }
  fs.writeFileSync(path.join(work, "list.txt"), scenes.map(([index]) => "file '" + index + ".mp4'").join("\n"));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(work, "list.txt"), "-c", "copy", "-movflags", "+faststart", path.join(root, "public/jobfair-booths-demo.mp4")]);
  fs.copyFileSync(path.join(work, "01.png"), path.join(root, "public/jobfair-booths-demo.png"));
  console.log("Created public/jobfair-booths-demo.mp4 and poster");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
