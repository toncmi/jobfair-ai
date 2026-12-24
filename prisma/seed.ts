import "dotenv/config";
import { ACTIVITIES } from "../src/lib/activities";
import { db } from "../src/lib/db";
import { CAREERS, careerImagePath } from "../src/lib/photo/careers";

/** Fictional presenters generated with ChatGPT for this project, voiced by HeyGen. */
const AVATARS = [
  {
    name: "พิธีกรชาย",
    imagePath: "/avatars/presenter-a.jpg",
    voiceId: "3097f9a8fd3b4340b6bbe913177b378f",
    licenseNote:
      "บุคคลสมมติ สร้างด้วย ChatGPT สำหรับโครงการนี้ เสียง Orus ของ HeyGen ต้องตรวจเงื่อนไขการใช้งานภาพและเสียงก่อนเปิดใช้",
  },
  {
    name: "พิธีกรหญิง",
    imagePath: "/avatars/presenter-b.jpg",
    voiceId: "80441555167a467e967ab9487d844a30",
    licenseNote:
      "บุคคลสมมติ สร้างด้วย ChatGPT สำหรับโครงการนี้ เสียง Kore ของ HeyGen ต้องตรวจเงื่อนไขการใช้งานภาพและเสียงก่อนเปิดใช้",
  },
];

const BUSINESSES = [
  ["coffee-shop", "ร้านกาแฟ"],
  ["restaurant", "ร้านอาหาร"],
  ["bakery", "เบเกอรี่"],
  ["clothing-store", "ร้านเสื้อผ้า"],
  ["beauty", "ธุรกิจความงาม"],
  ["agricultural-products", "สินค้าเกษตร"],
  ["community-products", "สินค้าชุมชน"],
  ["online-store", "ร้านค้าออนไลน์"],
  ["services", "ธุรกิจบริการ"],
] as const;

/** Safe to re-run: never overwrites keys or admin-edited values. */
async function main() {
  for (const activity of Object.values(ACTIVITIES)) {
    const kiosk = await db.kiosk.upsert({
      where: { code: activity.code },
      update: {},
      create: {
        code: activity.code,
        name: activity.stationName,
        stationNumber: activity.stationNumber,
        activity: activity.dbActivity,
      },
    });
    await db.kioskConfig.upsert({
      where: { kioskId: kiosk.id },
      update: {},
      create: { kioskId: kiosk.id },
    });
  }

  for (const [sortOrder, career] of CAREERS.entries()) {
    const { slug, nameTh, description, promptHint, tagline, emerging } = career;
    const skills = [...career.skills];
    const imagePath = careerImagePath(slug);
    await db.careerCategory.upsert({
      where: { slug },
      update: {},
      create: { slug, nameTh, description, skills, promptHint, tagline, imagePath, emerging, sortOrder },
    });
    // Rows from before this content existed get it. Admin-written text is kept.
    await db.careerCategory.updateMany({
      where: { slug, description: null },
      data: { description, skills, promptHint },
    });
    // Rows from before the career cards get their picture, and a prompt matching it.
    await db.careerCategory.updateMany({
      where: { slug, imagePath: null },
      data: { tagline, imagePath, emerging, promptHint },
    });
  }

  for (const [sortOrder, [slug, nameTh]] of BUSINESSES.entries()) {
    await db.businessCategory.upsert({
      where: { slug },
      update: {},
      create: { slug, nameTh, sortOrder },
    });
  }

  // Rights are not confirmed by seeding. Staff confirm them before an avatar is offered.
  for (const [sortOrder, avatar] of AVATARS.entries()) {
    const existing = await db.avatarPreset.findFirst({ where: { imagePath: avatar.imagePath } });
    if (!existing) {
      await db.avatarPreset.create({ data: { ...avatar, sortOrder, enabled: true, licenseVerified: false } });
    }
  }

  console.log(
    `Seeded ${Object.keys(ACTIVITIES).length} kiosks, ${CAREERS.length} careers, ${BUSINESSES.length} business categories`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
