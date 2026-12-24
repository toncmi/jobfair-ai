import { readFileSync } from "node:fs";
import { z } from "zod";
import { MAX_SCRIPT_LENGTH, ruleCheckScript, TOPICS } from "./human/content";
import { POSITIONS, LEVELS } from "./interview/content";
import { CAREERS } from "./photo/careers";

const safe = z.string().trim().min(1).refine(s => !ruleCheckScript(s));
const schema = z.object({
  status: z.literal("pending_staff_review"),
  scenes: z.record(z.string(), z.string().regex(/^[a-z ,'-]{5,120}$/i)),
  scripts: z.record(z.string(), safe.refine(s => s.length <= MAX_SCRIPT_LENGTH)),
  questions: z.record(z.string(), z.array(safe.refine(s => s.length <= 200)).length(5)),
}).strict();

export const groupKeys = POSITIONS.flatMap(p => LEVELS.map(l => p.id + "/" + l.id));
export function validatePack(input: unknown) {
  const pack = schema.parse(input);
  function check(values: Record<string, unknown>, keys: string[]) {
    if (Object.keys(values).length !== keys.length || keys.some(k => !Object.hasOwn(values,k)))
      throw Error("Incomplete booth content");
  }
  check(pack.scenes, CAREERS.map(c => c.slug));
  check(pack.scripts, TOPICS.map(t => t.id));
  check(pack.questions, groupKeys);
  const all = Object.values(pack.questions).flat();
  if (new Set(all).size !== all.length) throw Error("Duplicate questions");
  return pack;
}

export function localPack() {
  if (process.env.NODE_ENV !== "development" || process.env.JOBFAIR_LOCAL_PACK !== "1") return;
  try {
    if (!["127.0.0.1","localhost","[::1]"].includes(new URL(process.env.DATABASE_URL ?? "").hostname)) return;
    return validatePack(JSON.parse(readFileSync("claudedocs/staging/booths.local.json","utf8")));
  } catch {
    console.warn("Local booth pack unavailable, using standard content");
    return;
  }
}

export function portraitHint(career: {slug:string; promptHint:string|null; nameTh:string}) {
  const scene = localPack()?.scenes[career.slug];
  return (career.promptHint ?? career.nameTh) + (typeof scene === "string" ? ", " + scene : "");
}
