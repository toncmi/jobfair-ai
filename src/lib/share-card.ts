import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import * as fontkit from "fontkit";
import sharp from "sharp";
import { wrapThai } from "./pdf/thai-doc";

/**
 * Share cards: one 4:5 picture a visitor can post straight to a story or feed.
 * Thai text is drawn by resvg from the bundled TTF files, so the result does not
 * depend on which fonts the server happens to have.
 */

const require = createRequire(import.meta.url);

const FONT_FILES = {
  display: require.resolve("@expo-google-fonts/bai-jamjuree/700Bold/BaiJamjuree_700Bold.ttf"),
  text: require.resolve(
    "@expo-google-fonts/ibm-plex-sans-thai-looped/500Medium/IBMPlexSansThaiLooped_500Medium.ttf",
  ),
};

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
export const CARD_EVENT_NAME = "อาชีพแห่งอนาคต";
export const CARD_MIME = "image/jpeg";

const INK = "#15183a";
const SUN = "#f6b100";
const JADE = "#0a7558";
const WHITE = "#ffffff";
const MARGIN = 64;

type FontRole = keyof typeof FONT_FILES;

interface Face {
  family: string;
  weight: number;
  unitsPerEm: number;
  measure(text: string): number;
}

let faces: Record<FontRole, Face> | null = null;

function loadFaces() {
  if (faces) return faces;
  const open = (file: string): Face => {
    const font = fontkit.openSync(file) as fontkit.Font;
    return {
      // resvg matches the typographic family plus weight, as a browser would:
      // "IBM Plex Sans Thai Looped" at 500, not "… Looped Medium".
      family: font.getName("preferredFamily") ?? font.familyName,
      weight: font["OS/2"].usWeightClass,
      unitsPerEm: font.unitsPerEm,
      measure: (text) => font.layout(text).advanceWidth,
    };
  };
  faces = { display: open(FONT_FILES.display), text: open(FONT_FILES.text) };
  return faces;
}

function width(role: FontRole, text: string, size: number) {
  const face = loadFaces()[role];
  return (face.measure(text) / face.unitsPerEm) * size;
}

function escapeXml(text: string) {
  return text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

interface Block {
  lines: string[];
  size: number;
}

/**
 * The largest size at which the text fits in the box, on one line if it can,
 * otherwise broken at Thai word boundaries. The last resort cuts the text short.
 */
export function fitText(
  role: FontRole,
  text: string,
  maxWidth: number,
  options: { maxSize: number; minSize: number; maxLines: number; lineHeight: number; maxHeight: number },
): Block {
  const clean = text.replace(/\s+/g, " ").trim();
  for (let size = options.maxSize; size >= options.minSize; size -= 2) {
    const lines = wrapThai(clean, (line) => width(role, line, size) <= maxWidth);
    if (
      lines.length <= options.maxLines &&
      lines.every((line) => width(role, line, size) <= maxWidth) &&
      lines.length * size * options.lineHeight <= options.maxHeight
    ) {
      return { lines, size };
    }
  }
  const size = options.minSize;
  const all = wrapThai(clean, (line) => width(role, `${line}…`, size) <= maxWidth);
  const lines = all.slice(0, options.maxLines);
  if (all.length > lines.length) lines[lines.length - 1] = `${lines[lines.length - 1]}…`;
  return { lines, size };
}

function textLines(
  role: FontRole,
  block: Block,
  x: number,
  firstBaseline: number,
  lineHeight: number,
  fill: string,
  extra = "",
) {
  const { family, weight } = loadFaces()[role];
  return block.lines
    .map(
      (line, index) =>
        `<text x="${x}" y="${(firstBaseline + index * block.size * lineHeight).toFixed(1)}" font-family="${family}" font-weight="${weight}" font-size="${block.size}" fill="${fill}"${extra}>${escapeXml(line)}</text>`,
    )
    .join("");
}

function line(role: FontRole, text: string, x: number, baseline: number, size: number, fill: string, extra = "") {
  return textLines(role, { lines: [text], size }, x, baseline, 1, fill, extra);
}

/**
 * The tear line of the kiosk's ticket: a row of punched holes across the card,
 * with a half-round notch cut into each edge.
 */
function perforation(y: number, holeColor: string) {
  const holes: string[] = [];
  for (let x = 58; x <= CARD_WIDTH - 58; x += 26) {
    holes.push(`<circle cx="${x}" cy="${y}" r="5" fill="${holeColor}"/>`);
  }
  return `${holes.join("")}<circle cx="0" cy="${y}" r="24" fill="${INK}"/><circle cx="${CARD_WIDTH}" cy="${y}" r="24" fill="${INK}"/>`;
}

/**
 * Fills the box, cropping what does not fit. "upper" keeps the top five percent of the
 * overflow above the box: a portrait's head sits high in the frame, and a crop
 * guessed from salient detail tends to keep the cockpit and lose the face.
 */
async function fitImage(image: Buffer, boxWidth: number, boxHeight: number, focus: "upper" | "centre") {
  const source = sharp(image).rotate();
  const meta = await source.metadata();
  // Orientations 5 to 8 are turned a quarter, so width and height swap once rotated.
  const turned = (meta.orientation ?? 1) >= 5;
  const width = (turned ? meta.height : meta.width) ?? boxWidth;
  const height = (turned ? meta.width : meta.height) ?? boxHeight;
  const scaledHeight = Math.round((height * boxWidth) / width);
  const pipeline =
    focus === "upper" && scaledHeight > boxHeight
      ? source.resize(boxWidth, scaledHeight).extract({
          left: 0,
          top: Math.round((scaledHeight - boxHeight) * 0.05),
          width: boxWidth,
          height: boxHeight,
        })
      : source.resize(boxWidth, boxHeight, { fit: "cover", position: "centre" });
  const fitted = await pipeline.png().toBuffer();
  return `data:image/png;base64,${fitted.toString("base64")}`;
}

function rasterize(svg: string) {
  return new Resvg(svg, {
    font: {
      fontFiles: Object.values(FONT_FILES),
      loadSystemFonts: false,
      defaultFontFamily: loadFaces().text.family,
    },
    fitTo: { mode: "original" },
  })
    .render()
    .asPng();
}

async function render(svg: string) {
  return sharp(rasterize(svg)).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

function frame(body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">${body}</svg>`;
}

const NAVY = "#061630";
const CYAN = "#50ecff";
const ORGANIZER = "โดย สำนักงานจัดหางานจังหวัดเชียงใหม่";

function thaiOutline(text: string, x: number, baseline: number, size: number, fill: string) {
  const font = fontkit.openSync(FONT_FILES.display) as fontkit.Font;
  const run = font.layout(text);
  const scale = size / font.unitsPerEm;
  let pen = 0;
  const paths = run.glyphs.map((glyph, index) => {
    const pos = run.positions[index]!;
    const path = `<path transform="translate(${pen + pos.xOffset} ${pos.yOffset})" d="${glyph.path.toSVG()}"/>`;
    pen += pos.xAdvance;
    return path;
  });
  return `<g transform="translate(${x} ${baseline}) scale(${scale} ${-scale})" fill="${fill}">${paths.join("")}</g>`;
}

function eventImprint(bottom: number) {
  const yearX = MARGIN + width("display", "Job Fair", 76) + 20;
  return `<g transform="translate(0 ${bottom - 210})">
    <path d="M64 0H1016" stroke="#a1e6ff" stroke-opacity=".45" stroke-width="2"/>
    <path d="M64 0H181" stroke="${CYAN}" stroke-width="6"/>
    ${line("display", "Job Fair", MARGIN, 94, 76, WHITE)}
    ${line("display", "2027", yearX, 94, 76, CYAN)}
    ${thaiOutline(ORGANIZER, MARGIN, 158, 34, "#e3f4ff")}
    <g fill="none" stroke="${CYAN}" stroke-linejoin="round" stroke-linecap="round">
      <path d="M792 142L862 69L899 108L950 49L1016 142" stroke-width="5"/>
      <path d="M834 142L862 113L889 142L950 81L992 142" stroke-width="3" opacity=".55"/>
      <circle cx="901" cy="49" r="10" fill="${CYAN}"/>
    </g>
  </g>`;
}

function shade(y: number, height: number) {
  return `<defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="100%">
    <stop stop-color="${NAVY}" stop-opacity="0"/>
    <stop offset=".5" stop-color="${NAVY}" stop-opacity=".72"/>
    <stop offset="1" stop-color="${NAVY}"/>
  </linearGradient></defs>
  <rect y="${y}" width="${CARD_WIDTH}" height="${height}" fill="url(#shade)"/>`;
}

export async function brandPortrait(image: Buffer) {
  const { width: originalWidth } = await sharp(image).metadata();
  const w = Math.max(CARD_WIDTH, Math.ceil(originalWidth / 3) * 3);
  const h = w * 4 / 3;
  const footer = rasterize(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1080 1440">
    ${shade(1090, 230)}
    <rect y="1320" width="1080" height="120" fill="${NAVY}"/>
    ${eventImprint(1440)}
  </svg>`);
  return sharp(image).rotate().resize(w, h, { position: "north" })
    .composite([{ input: footer }]).png().toBuffer();
}

export async function renderPortraitCard(input: { portrait: Buffer; careerName: string }) {
  const name = fitText("display", input.careerName, CARD_WIDTH - MARGIN * 2, {
    maxSize: 100, minSize: 48, maxLines: 2, lineHeight: 1.12, maxHeight: 172,
  });
  const baseline = 1100 - name.size * 0.28 - (name.lines.length - 1) * name.size * 1.12;
  const labelY = baseline - name.size - 8;
  // Crop above the imprint on the 3:4 portrait, including on retry.
  const photo = await fitImage(input.portrait, CARD_WIDTH, 995, "upper");
  return render(frame([
    `<rect width="1080" height="1350" fill="${NAVY}"/>`,
    `<image width="1080" height="995" href="${photo}"/>`,
    shade(705, 290),
    line("text", "ฉันในอาชีพ", MARGIN, labelY, 34, CYAN),
    textLines("display", name, MARGIN, baseline, 1.12, WHITE),
    line("text", "ภาพนี้สร้างด้วย AI", 1016, labelY, 24, "#cde2ff", ' text-anchor="end"'),
    eventImprint(CARD_HEIGHT),
  ].join("")));
}

const AD_BOTTOM = 810;
const LOGO_SIZE = 248;
/** Where the event footer begins; the signboard is centred in the space above it. */
const FOOTER_TOP = 1215;

/** Station 2: the advert above, the shop's signboard below. */
export async function renderBusinessCard(input: {
  ad: Buffer;
  logo: Buffer;
  shopName: string;
  slogan: string;
  categoryName: string;
}) {
  const [ad, logo] = await Promise.all([
    fitImage(input.ad, CARD_WIDTH, AD_BOTTOM, "centre"),
    fitImage(input.logo, LOGO_SIZE - 32, LOGO_SIZE - 32, "centre"),
  ]);
  const logoTop = Math.round(AD_BOTTOM + (FOOTER_TOP - AD_BOTTOM - LOGO_SIZE) / 2);
  const textX = MARGIN + LOGO_SIZE + 44;
  const textWidth = CARD_WIDTH - MARGIN - textX;

  const name = fitText("display", input.shopName, textWidth, {
    maxSize: 92,
    minSize: 48,
    maxLines: 2,
    lineHeight: 1.06,
    maxHeight: 200,
  });
  const slogan = fitText("text", input.slogan, textWidth, {
    maxSize: 32,
    minSize: 26,
    maxLines: 2,
    lineHeight: 1.4,
    maxHeight: 96,
  });
  const nameBaseline = logoTop + 52 + name.size * 0.82;
  const sloganBaseline = nameBaseline + (name.lines.length - 1) * name.size * 1.06 + 30 + slogan.size;

  return render(
    frame(
      [
        `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${JADE}"/>`,
        `<image x="0" y="0" width="${CARD_WIDTH}" height="${AD_BOTTOM}" href="${ad}"/>`,
        perforation(AD_BOTTOM, JADE),
        `<rect x="${MARGIN}" y="${logoTop}" width="${LOGO_SIZE}" height="${LOGO_SIZE}" rx="18" fill="${WHITE}"/>`,
        `<image x="${MARGIN + 16}" y="${logoTop + 16}" width="${LOGO_SIZE - 32}" height="${LOGO_SIZE - 32}" href="${logo}"/>`,
        line("text", input.categoryName, textX, logoTop + 30, 26, WHITE, ` fill-opacity="0.78"`),
        textLines("display", name, textX - 3, nameBaseline, 1.06, WHITE),
        textLines("text", slogan, textX, sloganBaseline, 1.4, WHITE),
        line("display", CARD_EVENT_NAME, MARGIN, 1262, 34, SUN),
        line("text", "ร้านนี้เป็นไอเดียต้นแบบ ภาพและโลโก้สร้างด้วย AI", MARGIN, 1306, 24, WHITE, ` fill-opacity="0.78"`),
      ].join(""),
    ),
  );
}
