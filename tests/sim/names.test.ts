import { describe, expect, test } from "vitest";
import { LANGUAGES } from "../../src/sim/names/languages";
import { fullName, givenName, houseName, motto, placeName, uniqueNames } from "../../src/sim/names/names";

describe("name generators", () => {
  test("the same seed always gives the same name", () => {
    for (const l of LANGUAGES) {
      expect(givenName(l.id, "male", 42)).toBe(givenName(l.id, "male", 42));
      expect(placeName(l.id, 7)).toEqual(placeName(l.id, 7));
      expect(fullName(l.id, "female", 9)).toBe(fullName(l.id, "female", 9));
      expect(motto(l.id, 3)).toBe(motto(l.id, 3));
    }
  });

  test("names are varied, well formed and never spell a slur", () => {
    for (const l of LANGUAGES) {
      for (const gender of ["male", "female"] as const) {
        const names = Array.from({ length: 300 }, (_, i) => givenName(l.id, gender, i * 97 + 1));
        expect(new Set(names).size).toBeGreaterThan(150); // many different names
        for (const n of names) {
          expect(n).toMatch(/^[A-Z][a-z]+$/);
          expect(n).not.toMatch(/(.)\1\1|[^aeiouy]{4}/i);
        }
      }
      const places = Array.from({ length: 200 }, (_, i) => placeName(l.id, i).name);
      expect(new Set(places).size).toBeGreaterThan(60);
      for (const p of places) expect(p).not.toMatch(/fuck|shit|cunt|nig|rape|nazi/i);
      expect(houseName(l.id, 5).length).toBeGreaterThan(3);
      expect(motto(l.id, 5)).not.toMatch(/[{}]/);
    }
  });

  test("uniqueNames never repeats", () => {
    const list = uniqueNames((s) => placeName("marcher", s).name, 1, 120);
    expect(new Set(list).size).toBe(list.length);
  });
});
