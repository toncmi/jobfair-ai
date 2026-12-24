import { createThaiDoc, PDF_MUTED } from "../pdf/thai-doc";
import { INCOME_DISCLAIMER, LOGO_DISCLAIMER, type BusinessPlan } from "./content";

const JADE = "#0a7558";

export interface KitImages {
  logo?: Buffer;
  ad?: Buffer;
}

/** Brand Starter Kit. Images are optional: a failed one must not lose the rest. */
export function renderBrandKit(
  plan: BusinessPlan,
  images: KitImages,
  categoryName: string,
): Promise<Buffer> {
  const { doc, margin, width, bottom, write, heading, finish } = createThaiDoc(
    `ชุดแบรนด์เริ่มต้น ${plan.brandName}`,
  );

  if (images.logo) {
    const top = doc.y;
    doc.image(images.logo, margin, top, { fit: [132, 132] });
    doc.y = top + 140;
  }
  write(plan.brandName, { font: "display", size: 30, lineGap: 4 });
  write(plan.slogan, { font: "textBold", size: 15, lineGap: 2 });
  write(categoryName, { size: 12, color: PDF_MUTED });

  heading("แนวคิดธุรกิจ", JADE);
  write(plan.concept);

  if (images.ad) {
    const adHeight = (width * 9) / 16;
    if (doc.y + adHeight + 40 > bottom) doc.addPage();
    doc.y += 12;
    const top = doc.y;
    doc.image(images.ad, margin, top, { fit: [width, adHeight], align: "center" });
    doc.y = top + adHeight + 8;
  }

  heading("ช่องทางการขาย", JADE);
  for (const channel of plan.salesChannels) {
    write(channel.name, { font: "textBold", lineGap: 0 });
    write(channel.reason, { color: PDF_MUTED, lineGap: 2 });
    doc.y += 5;
  }

  heading("แผนการตลาดเบื้องต้น", JADE);
  plan.marketingSteps.forEach((step, index) => {
    write(`${index + 1}. ${step}`);
    doc.y += 3;
  });

  doc.y += 14;
  if (images.logo) write(LOGO_DISCLAIMER, { size: 10, color: PDF_MUTED });
  write(INCOME_DISCLAIMER, { size: 10, color: PDF_MUTED });

  return finish();
}
