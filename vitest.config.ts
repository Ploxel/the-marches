import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node", // sim/ has zero DOM imports — no jsdom needed, keeps tests fast
    include: ["tests/**/*.test.ts"],
  },
});
