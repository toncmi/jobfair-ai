import { execSync } from "node:child_process";
import pg from "pg";

const ADMIN_URL = "postgresql://jobfair:jobfair_dev@127.0.0.1:55432/jobfair";
const TEST_URL = "postgresql://jobfair:jobfair_dev@127.0.0.1:55432/jobfair_test";

/** Creates the test database on first run and applies real migrations to it. */
export default async function setup() {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = 'jobfair_test'");
  if (!rowCount) await client.query("CREATE DATABASE jobfair_test");
  await client.end();

  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: TEST_URL },
    stdio: "pipe",
  });
}
