// Debug runs (not part of `npm test`): long simulations with consistency checks, save/load over years,
// growth of saved data, edge cases. Run: npx vitest run --config vitest.debug.config.ts [file]
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["tools/debug/**/*.debug.test.ts"], testTimeout: 3_600_000 },
});
