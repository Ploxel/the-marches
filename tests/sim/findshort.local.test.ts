import { test } from "vitest";
import { LANGUAGES } from "../../src/sim/names/languages";
import * as N from "../../src/sim/names/names";
test("short", () => {
  const makers: Record<string, (id: string, s: number) => string> = { settle: (i, s) => N.settlementName(i, s), realm: (i, s) => N.realmName(i, s), region: N.regionName, sea: N.seaName, epithet: N.epithet, motto: N.motto, saint: N.saintName, faith: N.faithName, order: N.orderName, company: N.companyName, guild: N.guildName, tavern: N.tavernName, ship: N.shipName, battle: N.battleName, festival: N.festivalName, weapon: N.weaponName, god: (i, s) => N.deity(i, s).name };
  for (const l of LANGUAGES) for (const [k, f] of Object.entries(makers)) for (let s = 0; s < 20; s++) { const n = f(l.id, s); if (n.length <= 2) console.log("SHORT", l.id, k, s, JSON.stringify(n)); }
  for (const l of LANGUAGES) for (const g of ["male", "female"] as const) { const set = new Set(Array.from({ length: 300 }, (_, i) => N.givenName(l.id, g, i * 97 + 1))); if (set.size <= 150) console.log("LOWVAR", l.id, g, set.size); }
});
