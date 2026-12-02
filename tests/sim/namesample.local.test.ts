import { test } from "vitest";
import { givenName, motto, familyName, geoName } from "../../src/sim/names/names";
test("sample", () => {
  for (const id of ["marcher", "fenfolk", "dwarven", "halfling", "elven", "goblin", "sandborn"]) {
    const g = (gen: "male" | "female") => Array.from({ length: 14 }, (_, i) => givenName(id, gen, (i * 2654435761 + 99) >>> 0)).join(", ");
    console.log(`== ${id}\n M: ${g("male")}\n F: ${g("female")}\n Fam: ${Array.from({ length: 10 }, (_, i) => familyName(id, "male", i * 7777 + 3)).join(", ")}\n Geo: ${Array.from({ length: 6 }, (_, i) => geoName(id, "river", i * 31)).join(", ")}\n Mottos: ${Array.from({ length: 6 }, (_, i) => motto(id, i * 131 + 5)).join(" | ")}`);
  }
});
