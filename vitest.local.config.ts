import { defineConfig } from "vitest/config";

// Hand-run probes and benchmarks (`*.local.test.ts`), excluded from the normal suite:
//   npx vitest run -c vitest.local.config.ts tests/sim/perf534.local.test.ts --silent=false
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.local.test.ts"],
    testTimeout: 900_000,
  },
});
