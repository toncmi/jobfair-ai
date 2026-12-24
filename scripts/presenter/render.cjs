const { Resvg } = require("@resvg/resvg-js"),
  { spawn, execFileSync } = require("child_process"),
  { once } = require("events");
const wav = "speech.wav",
  font = require.resolve("@expo-google-fonts/bai-jamjuree/700Bold/BaiJamjuree_700Bold.ttf");
const fs = require("node:fs"),
  face = require("fontkit").openSync(font);
const mint = process.argv[2] === "mint",
  preview = process.argv[3] === "preview";
const escape = (t) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const fits = (t) => (face.layout(t).advanceWidth * 51) / face.unitsPerEm <= 586;
const text = preview
  ? "ตัวอย่าง"
  : fs
      .readFileSync("script.txt", "utf8")
      .replace(/[\p{Cc}\p{Cf}]/gu, " ")
      .trim();
// Prefer a pause between pages. Wrap long phrases at Thai word boundaries.
const pages = [];
for (const phrase of text.split(/\s+/u)) {
  const lines = [];
  let line = "";
  function append(segment) {
    if (!fits(line + segment) && line) {
      lines.push(line);
      line = "";
    }
    line += segment;
  }
  for (const { segment } of new Intl.Segmenter("th", { granularity: "word" }).segment(phrase)) {
    if (fits(segment)) append(segment);
    else for (const { segment: g } of new Intl.Segmenter("th").segment(segment)) append(g);
  }
  if (line) lines.push(line);
  for (let i = 0; i < lines.length; i += 2) {
    const prev = pages.at(-1);
    if (prev && !prev[1] && !lines[i + 1]) prev[1] = lines[i];
    else pages.push([lines[i], lines[i + 1] || ""]);
  }
}
const length = pages.flat().join("").length;
const pcm = preview
  ? Buffer.alloc(1280)
  : execFileSync(
      "ffmpeg",
      ["-loglevel", "error", "-i", wav, "-t", "60", "-ar", "16000", "-ac", "1", "-f", "s16le", "-"],
      { maxBuffer: 2100000, windowsHide: true },
    );
if (pcm.length < 1280 || pcm.length >= 1920000) throw Error("Speech duration outside limit");
const out = preview
  ? null
  : spawn(
      "ffmpeg",
      [
        "-y",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        "720x1280",
        "-r",
        "25",
        "-i",
        "-",
        "-i",
        wav,
        "-vf",
        "format=yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "16",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        "-threads",
        "3",
        "result.mp4",
      ],
      { windowsHide: true, stdio: ["pipe", "inherit", "inherit"] },
    );
function power(f) {
  let s = 0;
  for (let i = f * 1280; i < (f + 1) * 1280 && i + 1 < pcm.length && i >= 0; i += 2)
    s += pcm.readInt16LE(i) ** 2;
  return Math.min(1, Math.sqrt(s / 640) / 3900);
}
const label = (t, y, size, color = "white") =>
  `<text x="360" y="${y}" font-size="${size}" fill="${color}" font-family="Bai Jamjuree" font-weight="700" text-anchor="middle">${escape(t)}</text>`;
const outline = (text, y, size, color = "white") => {
  const run = face.layout(text);
  const scale = size / face.unitsPerEm;
  let pen = 0;
  const paths = run.glyphs.map((glyph, i) => {
    const position = run.positions[i];
    const path = `<path transform="translate(${pen + position.xOffset} ${position.yOffset})" d="${glyph.path.toSVG()}"/>`;
    pen += position.xAdvance;
    return path;
  });
  return `<g transform="translate(${360 - (pen * scale) / 2} ${y}) scale(${scale} ${-scale})" fill="${color}">${paths.join("")}</g>`;
};
(async () => {
  for (let f = 0; f < Math.ceil(pcm.length / 1280); f++) {
    let t = f / 25,
      amp = power(f),
      m = amp * 44,
      blink = Math.abs((t % 2.7) - 1.6),
      eye = Math.min(20, 2 + blink * 170);
    let pos = ((f * 1280) / pcm.length) * length;
    const [a, b] = pages.find(([l, r]) => (pos -= l.length + r.length) < 0) || pages.at(-1);
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280">
<defs><radialGradient id="sky"><stop stop-color="#136aaa"/><stop offset="1" stop-color="#061532"/></radialGradient><linearGradient id="coat" x2="0" y2="1"><stop stop-color="#3460aa"/><stop offset="1" stop-color="#11265b"/></linearGradient></defs>
<rect width="720" height="1280" fill="url(#sky)"/>
<g fill="none" stroke="#51edff" stroke-width="2"><circle cx="360" cy="542" r="308" opacity=".3"/><circle cx="360" cy="542" r="322" stroke-dasharray="140 24 4 24" stroke-dashoffset="${-t * 46}"/><circle cx="360" cy="542" r="340" opacity=".4" stroke-dasharray="2 14" stroke-dashoffset="${t * 8}"/></g>
${label("Job Fair 2027", 106, 66, "#64f4ff")}${outline("สำนักงานจัดหางานจังหวัดเชียงใหม่", 175, 26)}
<path fill="url(#coat)" d="M80 878Q90 720 273 702H447Q630 720 640 878Z"/>
<path fill="#eaf9ff" d="M263 714L360 871L457 714L409 680H311Z"/>
<path fill="#16ccdf" d="M330 766L360 728L390 766L373 784L400 876H320L347 784Z"/>
<path fill="#d98864" d="M302 608H418V702L360 749L302 702Z"/>
<g transform="translate(0 ${6 * Math.sin(t * 4) + amp * 3}) rotate(${2 * Math.sin(t * 2)} 360 510)">
<ellipse cx="360" cy="432" rx="189" ry="174" fill="#0b1025"/>
<g fill="#ed976f"><ellipse cx="189" cy="527" rx="37" ry="48"/><ellipse cx="531" cy="527" rx="37" ry="48"/></g>
<path fill="#ffc090" d="M197 459Q192 313 360 310Q523 310 523 459V541Q520 648 410 681Q360 700 310 681Q200 648 197 541Z"/>
<path fill="#101934" d="M195 519Q118 321 275 279Q333 216 445 250L498 234L482 270Q596 307 522 509L504 419Q457 407 425 347Q350 414 211 419Z"/>
<path fill="#26365d" d="M212 378Q247 265 411 276Q292 296 212 378"/>
<g stroke="#392239" stroke-width="12" stroke-linecap="round" fill="none"><path d="M252 460Q280 444 310 457M410 457Q440 444 468 460"/></g>
${[283, 437].map((x) => `<ellipse cx="${x}" cy="501" rx="15" ry="${eye}" fill="#1b1930"/><circle cx="${x + 4}" cy="493" r="${eye > 12 ? 4 : 0}" fill="white"/><ellipse cx="${x}" cy="507" rx="66" ry="51" stroke="#273456" stroke-width="8" fill="none"/>`).join("")}
<path d="M349 503Q360 496 371 503" stroke="#273456" stroke-width="7" fill="none"/>
<path d="M350 551Q360 559 371 551" fill="none" stroke="#d57956" stroke-width="6" stroke-linecap="round"/>
<path d="M309 583Q360 602 411 583Q360 ${605 + m * 2} 309 583" fill="#621f31" stroke="#621f31" stroke-width="4" stroke-linejoin="round"/>
<path d="M318 588Q360 602 402 588Q360 621 318 588" fill="white" opacity="${Math.min(1, amp * 4)}"/>
</g>
<rect x="30" y="866" width="660" height="350" rx="38" fill="#081a39" stroke="#297ca0" stroke-width="2"/>
${Array.from({ length: 31 }, (_, j) => {
  let h = 5 + power(f - Math.abs(j - 15)) * 42;
  return `<rect x="${177 + j * 12}" y="${922 - h / 2}" width="6" height="${h}" rx="3" fill="#45eafa"/>`;
}).join("")}
${label(a, 1020, 51)}${label(b, 1104, 51, "#5eeeff")}${label("พิธีกรการ์ตูน  •  เสียงสังเคราะห์", 1180, 25, "#b3cadf")}
</svg>`;
    if (mint)
      svg = svg
        .replaceAll("#136aaa", "#008576")
        .replaceAll("#3460aa", "#108d84")
        .replaceAll("#11265b", "#053745")
        .replaceAll("#101934", "#412032")
        .replaceAll("#26365d", "#713748")
        .replace('rx="66" ry="51"', 'rx="58" ry="56"')
        .replaceAll('stroke="#273456"', 'stroke="#803833"');
    if (preview)
      svg = svg.replace('width="720" height="1280"', 'width="540" height="720" viewBox="60 178 600 800"');
    const frame = new Resvg(svg, { font: { fontFiles: [font], loadSystemFonts: false } }).render();
    if (preview) {
      fs.writeFileSync("public/avatars/local-" + process.argv[2] + ".png", frame.asPng());
      return;
    }
    const pixels = frame.pixels;
    if (!out.stdin.write(pixels)) await once(out.stdin, "drain");
  }
  out.stdin.end();
  if ((await once(out, "close"))[0] !== 0) throw Error("Encoding failed");
})().catch(() => {
  out?.kill();
  process.exitCode = 1;
});
