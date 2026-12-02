import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node", // sim/ has zero DOM imports — no jsdom needed, keeps tests fast
    include: ["tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/*.local.test.ts"], // v0.4.1 (B3): probes and sample writers run only by hand
    testTimeout: 60_000, // v0.5: whole-world runs over 33k casillas take seconds
  },
});
