import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node", // sim/ has zero DOM imports — no jsdom needed, keeps tests fast
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000, // v0.5: whole-world runs over 33k casillas take seconds
  },
});
