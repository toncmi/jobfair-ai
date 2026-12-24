import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

const holder = globalThis as unknown as { prisma?: PrismaClient };

function create() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** One client per process, including across dev hot reloads. */
export const db = new Proxy({} as PrismaClient, {
  get(_target, property, receiver) {
    holder.prisma ??= create();
    const value = Reflect.get(holder.prisma, property, receiver);
    return typeof value === "function" ? value.bind(holder.prisma) : value;
  },
});
