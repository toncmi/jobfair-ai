import { z } from "zod";
import { ApiError } from "../api";
import { db } from "../db";
import { audit, type Admin } from "./auth";
import { MODEL_FIELDS } from "./labels";

/** OpenRouter model ids look like vendor/model, optionally with a :variant. */
const modelId = z
  .string()
  .trim()
  .max(100)
  .regex(/^$|^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9.\-:]*$/i);

export const stationUpdateSchema = z
  .object({
    enabled: z.boolean(),
    maxGenerationsPerSession: z.number().int().min(1).max(10),
    idleSeconds: z.number().int().min(30).max(600),
    warningSeconds: z.number().int().min(5).max(60),
    retentionHours: z.number().int().min(1).max(720),
    budgetLimitUsd: z.number().min(0).max(100_000).nullable(),
    models: z.object(Object.fromEntries(MODEL_FIELDS.map((field) => [field.key, modelId.optional()]))),
  })
  .refine((value) => value.warningSeconds < value.idleSeconds, { path: ["warningSeconds"] });

export type StationUpdate = z.infer<typeof stationUpdateSchema>;

function view(kiosk: Awaited<ReturnType<typeof load>>) {
  const config = kiosk.config!;
  const stored = (config.modelConfig ?? {}) as Record<string, unknown>;
  return {
    code: kiosk.code,
    name: kiosk.name,
    stationNumber: kiosk.stationNumber,
    activity: kiosk.activity,
    enabled: config.enabled,
    maxGenerationsPerSession: config.maxGenerationsPerSession,
    idleSeconds: config.idleSeconds,
    warningSeconds: config.warningSeconds,
    retentionHours: config.retentionHours,
    budgetLimitUsd: config.budgetLimitUsd === null ? null : Number(config.budgetLimitUsd),
    models: Object.fromEntries(
      MODEL_FIELDS.map((field) => [field.key, typeof stored[field.key] === "string" ? stored[field.key] : ""]),
    ) as Record<string, string>,
    updatedAt: config.updatedAt.toISOString(),
  };
}

async function load(code: string) {
  const kiosk = await db.kiosk.findUnique({ where: { code }, include: { config: true } });
  if (!kiosk?.config) throw new ApiError(404, "NOT_FOUND", "ไม่พบสถานีนี้");
  return kiosk;
}

export async function listStations() {
  const kiosks = await db.kiosk.findMany({ orderBy: { stationNumber: "asc" }, include: { config: true } });
  return kiosks.filter((kiosk) => kiosk.config).map(view);
}

export type StationView = ReturnType<typeof view>;

/** Saves a station's settings. Blank model fields fall back to the built-in default. */
export async function updateStation(code: string, input: StationUpdate, admin: Admin) {
  const before = view(await load(code));

  const models = Object.fromEntries(
    Object.entries(input.models).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
  await db.kioskConfig.update({
    where: { kioskId: (await load(code)).id },
    data: {
      enabled: input.enabled,
      maxGenerationsPerSession: input.maxGenerationsPerSession,
      idleSeconds: input.idleSeconds,
      warningSeconds: input.warningSeconds,
      retentionHours: input.retentionHours,
      budgetLimitUsd: input.budgetLimitUsd,
      modelConfig: models,
    },
  });
  const after = view(await load(code));

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after) as (keyof StationView)[]) {
    if (key === "updatedAt") continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes[key] = { from: before[key], to: after[key] };
    }
  }
  if (Object.keys(changes).length > 0) {
    await audit(admin.id, "station.update", "kiosk", code, { changes });
  }
  return after;
}
