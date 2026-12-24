import { Redis } from "ioredis";
import { env } from "./env";

const holder = globalThis as unknown as { redis?: Redis };

export const WORKER_HEARTBEAT_KEY = "worker:heartbeat";

export function redis() {
  holder.redis ??= new Redis(env().REDIS_URL, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 2000,
  });
  return holder.redis;
}

/** BullMQ needs its own settings: it blocks on commands and must retry forever. */
export function bullConnection() {
  const url = new URL(env().REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    db: Number(url.pathname.slice(1) || 0),
    maxRetriesPerRequest: null,
  };
}
