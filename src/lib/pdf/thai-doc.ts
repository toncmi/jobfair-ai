import { createRequire } from "node:module";
import PDFDocument from "pdfkit";

const require = createRequire(import.meta.url);

const FONTS = {
  display: require.resolve("@expo-google-fonts/bai-jamjuree/700Bold/BaiJamjuree_700Bold.ttf"),
  text: require.resolve(
    "@expo-google-fonts/ibm-plex-sans-thai-looped/400Regular/IBMPlexSansThaiLooped_400Regular.ttf",
  ),
  textBold: require.resolve(
    "@expo-google-fonts/ibm-plex-sans-thai-looped/600SemiBold/IBMPlexSansThaiLooped_600SemiBold.ttf",
  ),
};

export const PDF_INK = "#15183a";
export const PDF_MUTED = "#4a4e70";
const PAGE_MARGIN = 54;

/**
 * Thai has no spaces between words, and PDFKit only wraps at spaces. Lines are
 * broken here at real word boundaries, then drawn one by one.
 */
export function wrapThai(text: string, fits: (line: string) => boolean) {
  const segments = new Intl.Segmenter("th", { granularity: "word" }).segment(text);
  const lines: string[] = [];
  let line = "";
  for (const { segment } of segments) {
    if (line && !fits(line + segment)) {
      lines.push(line.trimEnd());
      line = segment.trimStart();
    } else {
      line += segment;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

export interface WriteOptions {
  font?: "display" | "text" | "textBold";
  size?: number;
  color?: string;
  lineGap?: number;
  indent?: number;
}

/** An A4 document with Thai fonts and correct line breaking. */
export function createThaiDoc(title: string) {
  const doc = new PDFDocument({ size: "A4", margin: PAGE_MARGIN, info: { Title: title } });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc.registerFont("display", FONTS.display);
  doc.registerFont("text", FONTS.text);
  doc.registerFont("textBold", FONTS.textBold);

  const margin = PAGE_MARGIN;
  const width = doc.page.width - PAGE_MARGIN * 2;
  const bottom = doc.page.height - PAGE_MARGIN;

  const write = (value: string, options: WriteOptions = {}) => {
    const { font = "text", size = 12, color = PDF_INK, lineGap = 3, indent = 0 } = options;
    doc.font(font).fontSize(size).fillColor(color);
    const lineHeight = doc.currentLineHeight(true) + lineGap;
    const lines = wrapThai(value, (line) => doc.widthOfString(line) <= width - indent);
    for (const line of lines) {
      if (doc.y + lineHeight > bottom) doc.addPage();
      const y = doc.y;
      doc.text(line, PAGE_MARGIN + indent, y, { lineBreak: false });
      // With lineBreak off, PDFKit leaves the cursor where it was.
      doc.y = y + lineHeight;
    }
  };

  const heading = (value: string, color: string) => {
    if (doc.y + 80 > bottom) doc.addPage();
    doc.y += 16;
    write(value, { font: "display", size: 17, color, lineGap: 4 });
  };

  const finish = () => {
    doc.end();
    return done;
  };

  return { doc, margin, width, bottom, write, heading, finish };
}
