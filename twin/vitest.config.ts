import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Self-contained test bindings (no wrangler file, so the AI binding never needs a login).
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        main: "./src/index.ts",
        miniflare: {
          compatibilityDate: "2026-12-13",
          d1Databases: ["DB"],
          bindings: {
            TEST_MIGRATIONS: migrations,
            CHAT_PROVIDER: "fake",
            CHAT_MODEL: "fake:primary",
            CHAT_STANDBY_MODEL: "fake:standby",
            DEMO_CAP_NEURONS: "1500",
            CHECK_RESERVE_NEURONS: "30",
            VISITOR_DAILY_LIMIT: "10",
            VISITOR_KEY_SECRET: "test-secret-not-real",
            TURNSTILE_SECRET: "test-turnstile-not-real",
            CHECK_KEY: "test-check-key-not-real",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"], include: ["test/**/*.test.ts"] },
  };
});
