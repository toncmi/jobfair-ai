import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  KIOSK_COOKIE_SECRET: z.string().min(32),
  STORAGE_DIR: z.string().min(1).default("./storage"),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_BASE_URL: z.url().default("https://openrouter.ai/api/v1"),
  PUBLIC_BASE_URL: z.url().default("http://localhost:3900"),
  NODE_ENV: z.string().default("development"),
  /** Allows local kiosk preview without a station cookie; guarded by development mode and loopback host. */
  KIOSK_DEV_AUTH_BYPASS: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  /** The one header the reverse proxy sets to the caller's address. Clients cannot forge it. */
  CLIENT_IP_HEADER: z.string().min(1).default("x-real-ip"),
  /**
   * Paid AI jobs one kiosk may start, a backstop against a stolen kiosk cookie.
   * A real visitor starts at most about 17 jobs in a five-question interview.
   */
  PAID_JOBS_PER_KIOSK_PER_5_MIN: z.coerce.number().int().min(1).default(40),
  /** A real visit to the video station takes about two minutes. */
  VIDEOS_PER_KIOSK_PER_10_MIN: z.coerce.number().int().min(1).default(8),
});

let cached: z.infer<typeof schema> | undefined;

/** Read lazily so `next build` does not require runtime secrets. */
export function env() {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const names = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
      throw new Error(`Invalid environment variables: ${names}`);
    }
    cached = parsed.data;
  }
  return cached;
}
