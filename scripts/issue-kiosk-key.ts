import "dotenv/config";
import { db } from "../src/lib/db";
import { generateKioskKey, hashKioskKey } from "../src/lib/kiosk-auth";

/**
 * Issues a new key for a kiosk and invalidates its old one.
 * Usage: npm run kiosk:key -- photo
 * The key is shown once. Only its hash is stored.
 */
async function main() {
  const code = process.argv[2];
  if (!code) throw new Error("Usage: npm run kiosk:key -- <photo|business|interview|human>");

  const key = generateKioskKey();
  const kiosk = await db.kiosk.update({
    where: { code },
    data: { keyHash: hashKioskKey(key) },
  });

  console.log(`Launch URL path for ${kiosk.name}:`);
  console.log(`/kiosk/${kiosk.code}#key=${key}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
