import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { CARD_HEIGHT, CARD_WIDTH, brandPortrait, fitText, renderBusinessCard, renderPortraitCard } from "@/lib/share-card";

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#6688aa" } }).png().toBuffer();

describe("share cards", () => {
  it("embeds the event footer in the downloaded portrait without changing the face area", async () => {
    const portrait = await brandPortrait(await picture(1080, 1440));
    const meta = await sharp(portrait).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1080, 1440, "png"]);
    const pixel = (top: number) => sharp(portrait)
      .extract({ left: 90, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    expect([...(await pixel(500))]).toEqual([102, 136, 170]);
    expect([...(await pixel(1230))]).toEqual([80, 236, 255]);
    expect([...(await pixel(1430))]).toEqual([6, 22, 48]);
  });

  it("draws the portrait card as a 4:5 JPEG", async () => {
    const card = await renderPortraitCard({ portrait: await picture(768, 1024), careerName: "นักบิน" });
    const meta = await sharp(card).metadata();
    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual([CARD_WIDTH, CARD_HEIGHT]);
  });

  it("draws the business card from a wide advert and a square logo", async () => {
    const card = await renderBusinessCard({
      ad: await picture(1280, 720),
      logo: await picture(512, 512),
      shopName: "ร้านซ่อมจักรยานไฟฟ้าและสกู๊ตเตอร์รักษ์โลก",
      slogan: "ซ่อมไว เปลี่ยนแบตได้ทันที รับประกันงานซ่อมทุกชิ้นนานหกเดือนเต็ม",
      categoryName: "บริการ",
    });
    const meta = await sharp(card).metadata();
    expect([meta.width, meta.height]).toEqual([CARD_WIDTH, CARD_HEIGHT]);
  });

  it("keeps a short career on one large line", () => {
    const block = fitText("display", "นักบิน", 952, { maxSize: 128, minSize: 56, maxLines: 2, lineHeight: 1.08, maxHeight: 190 });
    expect(block).toEqual({ lines: ["นักบิน"], size: 128 });
  });

  it("breaks a long Thai career at a word boundary, not mid-word", () => {
    const block = fitText("display", "นักวิทยาศาสตร์ข้อมูลด้านสภาพภูมิอากาศ", 952, {
      maxSize: 128,
      minSize: 56,
      maxLines: 2,
      lineHeight: 1.08,
      maxHeight: 190,
    });
    expect(block.lines).toHaveLength(2);
    expect(block.lines.join("")).toBe("นักวิทยาศาสตร์ข้อมูลด้านสภาพภูมิอากาศ");
    expect(block.lines[1]!.startsWith("สภาพ")).toBe(true);
  });

  it("cuts text that cannot fit even at the smallest size, and says so", () => {
    const block = fitText("display", "ยาวมาก".repeat(40), 400, {
      maxSize: 60,
      minSize: 48,
      maxLines: 2,
      lineHeight: 1.1,
      maxHeight: 200,
    });
    expect(block.lines).toHaveLength(2);
    expect(block.lines[1]!.endsWith("…")).toBe(true);
  });
});
