import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { ApiError } from "../api";
import { db } from "../db";
import { LEVELS, POSITIONS } from "../interview/content";
import { audit, type Admin } from "./auth";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null);
const sortOrder = z.number().int().min(0).max(9999);

const positionIds = POSITIONS.map((item) => item.id) as [string, ...string[]];
const levelIds = LEVELS.map((item) => item.id) as [string, ...string[]];

const careerFields = z.object({
  nameTh: text(60),
  description: optionalText(300),
  skills: z.array(text(60)).max(5),
  // Goes into the image prompt, in English, describing clothes and place.
  promptHint: optionalText(300),
  // Card fields may be left out; an edit without them keeps what is stored.
  tagline: optionalText(40).optional(),
  // Only scenes shipped with the app can be chosen.
  imagePath: z
    .string()
    .regex(/^$|^\/careers\/[a-z0-9-]+\.jpg$/)
    .optional()
    .transform((value) => (value === undefined ? undefined : value || null)),
  emerging: z.boolean().optional(),
  sortOrder,
  enabled: z.boolean(),
});

const businessFields = z.object({
  nameTh: text(60),
  promptHint: optionalText(300),
  sortOrder,
  enabled: z.boolean(),
});

const questionFields = z.object({
  position: z.enum(positionIds),
  level: z.enum(levelIds),
  text: text(200),
  sortOrder,
  enabled: z.boolean(),
});

const avatarFields = z
  .object({
    name: text(40),
    voiceId: z.string().trim().max(64).regex(/^[a-z0-9]*$/i),
    licenseNote: z.string().trim().max(500),
    licenseVerified: z.boolean(),
    sortOrder,
    enabled: z.boolean(),
  })
  // Confirming rights means writing down what was confirmed.
  .refine((value) => !value.licenseVerified || value.licenseNote.length >= 10, {
    path: ["licenseNote"],
  });

export const RESOURCES = {
  careers: careerFields,
  "business-categories": businessFields,
  "interview-questions": questionFields,
  avatars: avatarFields,
} as const;

export type ResourceName = keyof typeof RESOURCES;

/** Ids are UUIDs. Anything else is answered as not found before it reaches the database. */
export function requireId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new ApiError(404, "NOT_FOUND", "ไม่พบรายการนี้");
  return id;
}

export function resourceSchema(name: string) {
  if (!(name in RESOURCES)) throw new ApiError(404, "NOT_FOUND", "ไม่พบรายการนี้");
  return RESOURCES[name as ResourceName];
}

export async function listContent(name: ResourceName) {
  switch (name) {
    case "careers":
      return db.careerCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    case "business-categories":
      return db.businessCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    case "interview-questions":
      return db.interviewQuestion.findMany({
        orderBy: [{ position: "asc" }, { level: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
      });
    case "avatars":
      return db.avatarPreset.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  }
}

/** A short code for new rows. Existing rows keep theirs. */
function newSlug() {
  return `custom-${randomUUID().slice(0, 8)}`;
}

export async function createContent(name: ResourceName, input: unknown, admin: Admin) {
  try {
    return await create(name, input, admin);
  } catch (error) {
    throw notFoundOr(error);
  }
}

async function create(name: ResourceName, input: unknown, admin: Admin) {
  let row: { id: string };
  switch (name) {
    case "careers":
      row = await db.careerCategory.create({
        data: { ...careerFields.parse(input), slug: newSlug() },
      });
      break;
    case "business-categories":
      row = await db.businessCategory.create({
        data: { ...businessFields.parse(input), slug: newSlug() },
      });
      break;
    case "interview-questions":
      row = await db.interviewQuestion.create({ data: questionFields.parse(input) });
      break;
    case "avatars":
      // A presenter needs an image file and a provider voice, added with the deployment.
      throw new ApiError(400, "NOT_SUPPORTED", "เพิ่มพิธีกรใหม่ต้องเพิ่มไฟล์ภาพบนเซิร์ฟเวอร์ก่อน");
  }
  await audit(admin.id, "content.create", name, row.id, { values: input as object });
  return row;
}

function changes(before: Record<string, unknown>, after: Record<string, unknown>) {
  const result: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (["updatedAt", "createdAt"].includes(key)) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      result[key] = { from: before[key], to: after[key] };
    }
  }
  return result;
}

export async function updateContent(name: ResourceName, id: string, input: unknown, admin: Admin) {
  try {
    let before: Record<string, unknown>;
    let after: Record<string, unknown>;
    switch (name) {
      case "careers":
        before = await db.careerCategory.findUniqueOrThrow({ where: { id } });
        after = await db.careerCategory.update({ where: { id }, data: careerFields.parse(input) });
        break;
      case "business-categories":
        before = await db.businessCategory.findUniqueOrThrow({ where: { id } });
        after = await db.businessCategory.update({ where: { id }, data: businessFields.parse(input) });
        break;
      case "interview-questions":
        before = await db.interviewQuestion.findUniqueOrThrow({ where: { id } });
        after = await db.interviewQuestion.update({ where: { id }, data: questionFields.parse(input) });
        break;
      case "avatars":
        before = await db.avatarPreset.findUniqueOrThrow({ where: { id } });
        after = await db.avatarPreset.update({ where: { id }, data: avatarFields.parse(input) });
        break;
    }
    const diff = changes(before, after);
    if (Object.keys(diff).length > 0) {
      await audit(admin.id, "content.update", name, id, {
        label: after.nameTh ?? after.text ?? after.name,
        changes: diff,
      });
    }
    return after;
  } catch (error) {
    throw notFoundOr(error);
  }
}

export async function deleteContent(name: ResourceName, id: string, admin: Admin) {
  try {
    let removed: Record<string, unknown>;
    switch (name) {
      case "careers":
        removed = await db.careerCategory.delete({ where: { id } });
        break;
      case "business-categories":
        removed = await db.businessCategory.delete({ where: { id } });
        break;
      case "interview-questions":
        removed = await db.interviewQuestion.delete({ where: { id } });
        break;
      case "avatars":
        throw new ApiError(400, "NOT_SUPPORTED", "พิธีกรลบไม่ได้ ปิดการใช้งานแทน");
    }
    await audit(admin.id, "content.delete", name, id, { values: removed });
  } catch (error) {
    throw notFoundOr(error);
  }
}

function notFoundOr(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2025", "P2023"].includes(error.code)) {
    return new ApiError(404, "NOT_FOUND", "ไม่พบรายการนี้");
  }
  if (error instanceof z.ZodError) {
    return new ApiError(400, "INVALID_INPUT", "ข้อมูลไม่ครบหรือไม่ถูกต้อง");
  }
  return error;
}
