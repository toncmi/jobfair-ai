import "dotenv/config";
import { randomBytes } from "node:crypto";
import { audit } from "../src/lib/admin/auth";
import { hashPassword } from "../src/lib/admin/password";
import { db } from "../src/lib/db";

/**
 * Creates the first owner account, or resets an account's password.
 * Usage: npm run admin:create -- owner@example.com "Display name"
 * A random password is shown once. Only its hash is stored.
 */
async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const name = process.argv[3]?.trim() ?? "";
  if (!email || !email.includes("@")) {
    throw new Error('Usage: npm run admin:create -- <email> "<display name>"');
  }

  const password = randomBytes(12).toString("base64url");
  const passwordHash = await hashPassword(password);
  const user = await db.adminUser.upsert({
    where: { email },
    update: { passwordHash, disabled: false },
    create: { email, name, passwordHash, role: "OWNER" },
  });
  // Any open session for this account ends with the reset.
  await db.adminSession.deleteMany({ where: { adminUserId: user.id } });
  await audit(null, "admin.password_set_by_script", "admin_user", user.id, { email });

  console.log(`Account: ${user.email} (${user.role})`);
  console.log(`Password, shown once: ${password}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
