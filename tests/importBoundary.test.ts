import { readdirSync, readFileSync } from "fs";
import { test, expect } from "vitest";

test("sim/ never imports render/ or ui/", () => {
  const violations: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts")) {
        const text = readFileSync(path, "utf8");
        if (/from\s+["'].*\/(render|ui)\//.test(text)) violations.push(path);
      }
    }
  }
  walk("src/sim");
  expect(violations).toEqual([]);
});
