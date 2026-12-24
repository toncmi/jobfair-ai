import { randomBytes } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { ApiError } from "../api";
import { db } from "../db";
import { audit, type Admin } from "./auth";
import { hashPassword } from "./password";

const role = z.enum(["OWNER", "OPERATOR", "VIEWER"]);

export const userCreateSchema = z.object({
  email: z.email().max(120).transform((value) => value.trim().toLowerCase()),
  name: z.string().trim().min(1).max(60),
  role,
});

export const userUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  role: role.optional(),
  disabled: z.boolean().optional(),
  resetPassword: z.literal(true).optional(),
});

const SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  disabled: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

/** A random password the new person changes by asking an owner for a reset. Shown once. */
function temporaryPassword() {
  return randomBytes(12).toString("base64url");
}

export function listUsers() {
  return db.adminUser.findMany({ orderBy: [{ disabled: "asc" }, { createdAt: "asc" }], select: SELECT });
}

export async function createUser(input: z.infer<typeof userCreateSchema>, admin: Admin) {
  const password = temporaryPassword();
  try {
    const user = await db.adminUser.create({
      data: { ...input, passwordHash: await hashPassword(password) },
      select: SELECT,
    });
    await audit(admin.id, "user.create", "admin_user", user.id, { email: user.email, role: user.role });
    return { user, password };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError(409, "EMAIL_TAKEN", "อีเมลนี้มีบัญชีอยู่แล้ว");
    }
    throw error;
  }
}

export async function updateUser(id: string, input: z.infer<typeof userUpdateSchema>, admin: Admin) {
  const user = await db.adminUser.findUnique({ where: { id } }).catch(() => null);
  if (!user) throw new ApiError(404, "NOT_FOUND", "ไม่พบบัญชีนี้");

  const losesOwner =
    user.role === "OWNER" && !user.disabled && ((input.role && input.role !== "OWNER") || input.disabled);
  if (losesOwner) {
    const owners = await db.adminUser.count({ where: { role: "OWNER", disabled: false } });
    if (owners <= 1) {
      throw new ApiError(409, "LAST_OWNER", "ต้องมีเจ้าของระบบที่ใช้งานได้อย่างน้อย 1 บัญชี");
    }
  }
  if (id === admin.id && (input.disabled || (input.role && input.role !== admin.role))) {
    throw new ApiError(409, "SELF_CHANGE", "เปลี่ยนสิทธิ์หรือปิดบัญชีของตัวเองไม่ได้");
  }

  const password = input.resetPassword ? temporaryPassword() : null;
  const updated = await db.adminUser.update({
    where: { id },
    data: {
      name: input.name,
      role: input.role,
      disabled: input.disabled,
      ...(password ? { passwordHash: await hashPassword(password) } : {}),
    },
    select: SELECT,
  });
  // Losing access, or a new password, ends every open session at once.
  if (input.disabled || password || (input.role && input.role !== user.role)) {
    await db.adminSession.deleteMany({ where: { adminUserId: id } });
  }

  const { resetPassword, ...rest } = input;
  if (Object.keys(rest).length > 0) {
    await audit(admin.id, "user.update", "admin_user", id, {
      email: user.email,
      changes: Object.fromEntries(
        Object.entries(rest).map(([key, value]) => [key, { from: user[key as keyof typeof user], to: value }]),
      ),
    });
  }
  if (resetPassword) await audit(admin.id, "user.reset_password", "admin_user", id, { email: user.email });
  return { user: updated, password };
}

export async function listAudit(before?: Date) {
  const rows = await db.auditLog.findMany({
    where: before ? { createdAt: { lt: before } } : undefined,
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { adminUser: { select: { name: true, email: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
    admin: row.adminUser ? row.adminUser.name || row.adminUser.email : null,
  }));
}
