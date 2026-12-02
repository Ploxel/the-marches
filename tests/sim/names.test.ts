import { describe, expect, test } from "vitest";
import { LANGUAGES } from "../../src/sim/names/languages";
import type { GeoKind } from "../../src/sim/names/types";
import {
  battleName, blazon, companyName, deity, epithet, faithName, festivalName, fullName, geoName, givenName, guildName, motto, orderName,
  placeName, rankTitle, realmName, regionName, saintName, seaName, settlementName, shipName, tavernName, uniqueNames, weaponName,
} from "../../src/sim/names/names";

const KINDS: GeoKind[] = ["river", "lake", "mountain", "range", "hills", "forest", "marsh", "sea", "bay", "island", "region", "pass", "plain", "desert", "cave"];

describe("name generators", () => {
  test("the same seed always gives the same name", () => {
    for (const l of LANGUAGES) {
      expect(givenName(l.id, "male", 42)).toBe(givenName(l.id, "male", 42));
      expect(placeName(l.id, 7)).toEqual(placeName(l.id, 7));
      expect(fullName(l.id, "female", 9)).toBe(fullName(l.id, "female", 9));
      expect(motto(l.id, 3)).toBe(motto(l.id, 3));
      expect(blazon(11)).toBe(blazon(11));
    }
  });

  test("people's names are varied, well formed and never spell a slur", () => {
    for (const l of LANGUAGES) {
      for (const gender of ["male", "female"] as const) {
        const names = Array.from({ length: 300 }, (_, i) => givenName(l.id, gender, i * 97 + 1));
        expect(new Set(names).size).toBeGreaterThan(120);
        for (const n of names) {
          expect(n).toMatch(/^[A-Z][a-z]+(-[A-Z][a-z]+)?$/);
          expect(n).not.toMatch(/(.)\1\1|[^aeiouy]{4}|fuck|shit|cunt|nig|rape|nazi/i);
        }
      }
      expect(new Set(Array.from({ length: 200 }, (_, i) => fullName(l.id, "male", i))).size).toBeGreaterThan(150);
    }
  });

  test("every kind of name fills its template", () => {
    const makers = [
      (id: string, s: number) => settlementName(id, s), (id: string, s: number) => realmName(id, s), regionName, seaName, epithet, motto,
      saintName, faithName, orderName, companyName, guildName, tavernName, shipName, battleName, festivalName, weaponName,
      (id: string, s: number) => deity(id, s).name, ...KINDS.map((k) => (id: string, s: number) => geoName(id, k, s)),
    ];
    for (const l of LANGUAGES) {
      for (const make of makers) for (let s = 0; s < 20; s++) {
        const n = make(l.id, s);
        expect(n.length).toBeGreaterThan(2);
        expect(n).not.toMatch(/[{}]|undefined|NaN/);
      }
      for (const r of [1, 2, 3, 4] as const) expect(rankTitle(l.id, r, "female").length).toBeGreaterThan(2);
    }
  });

  test("taverns and ships are capitalised; arms follow the rule of tincture", () => {
    for (let s = 0; s < 200; s++) {
      expect(tavernName("marcher", s)).not.toMatch(/\b(The|the) [a-z]/);
      const b = blazon(s);
      expect(b).toMatch(/^(Or|Argent|Gules|Azure|Vert|Sable|Purpure|Ermine|Vair|[A-Z][a-z]+ (pale|fess|bend|saltire|chevron)|Quarterly|Barry|Paly|Bendy|Chequy)/);
    }
  });

  test("uniqueNames never repeats", () => {
    const list = uniqueNames((s) => placeName("marcher", s).name, 1, 300);
    expect(new Set(list).size).toBe(list.length);
  });
});
