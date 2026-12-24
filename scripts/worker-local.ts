import "dotenv/config";
for (const key of ["DATABASE_URL", "REDIS_URL"]) {
  if (!["127.0.0.1","localhost","[::1]"].includes(new URL(process.env[key] ?? "").hostname)) throw Error("Local services only");
}
if (process.env.NODE_ENV === "production") throw Error("Development only");
Object.assign(process.env, { NODE_ENV: "development" });
await import("../src/worker/index");
if (process.env.NEXT_PUBLIC_LOCAL_PRESENTER === "1") {
  const { startReceiver } = await import("./presenter/receiver");
  await startReceiver();
}
