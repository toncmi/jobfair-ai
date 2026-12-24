import path from "node:path";
import { defineConfig } from "vitest/config";

const TEST_DATABASE_URL = "postgresql://jobfair:jobfair_dev@127.0.0.1:55432/jobfair_test";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Integration tests share one test database.
    fileParallelism: false,
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      REDIS_URL: "redis://127.0.0.1:56379/1",
      KIOSK_COOKIE_SECRET: "test-only-secret-test-only-secret-test-only",
      STORAGE_DIR: path.resolve(import.meta.dirname, "storage/test"),
      // Tests must never spend real credit, whatever .env contains.
      OPENROUTER_API_KEY: "test-key",
      OPENROUTER_BASE_URL: "http://127.0.0.1:9/unreachable",
      PUBLIC_BASE_URL: "https://kiosk.test",
    },
  },
});
