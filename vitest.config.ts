import path from "path";
import { defineConfig } from "vitest/config";

/**
 * Minimal Vitest config for the unit tests under tests/. Mirrors the
 * tsconfig `@/*` path alias so tests can import `@/lib/...` exactly like
 * the application code does.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
    },
  },
});
