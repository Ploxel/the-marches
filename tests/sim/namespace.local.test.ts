import { test } from "vitest";
import { LANGUAGES } from "../../src/sim/names/languages";
import { givenName, familyName, motto } from "../../src/sim/names/names";
test("space", () => {
  for (const id of ["marcher", "northfolk", "elven", "dwarven", "orcish", "halfling"]) {
    const m = new Set<string>(), f = new Set<string>(), fam = new Set<string>(), mo = new Set<string>();
    for (let i = 0; i < 300000; i++) { const s = (i * 2654435761) >>> 0; m.add(givenName(id, "male", s)); if (i < 150000) { f.add(givenName(id, "female", s)); fam.add(familyName(id, "male", s)); mo.add(motto(id, s)); } }
    console.log(id, "men", m.size, "women", f.size, "families", fam.size, "mottos", mo.size);
  }
  void LANGUAGES;
}, 600000);
