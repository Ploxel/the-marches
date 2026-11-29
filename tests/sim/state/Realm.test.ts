import { describe, expect, it } from "vitest";
import { Registry } from "../../../src/sim/state/EntityId";
import { createRealmWithRuler } from "../../../src/sim/state/components/Realm";

describe("createRealmWithRuler", () => {
  it("issues distinct ids with no collision across two realms", () => {
    const registry = new Registry();

    const first = createRealmWithRuler(registry, 0x0072b2);
    const second = createRealmWithRuler(registry, 0xd55e00);

    const ids = [
      first.realm.id,
      first.realm.ownerCharacterId,
      second.realm.id,
      second.realm.ownerCharacterId,
    ];

    expect(new Set(ids).size).toBe(4);
  });

  it("links the realm's ownerCharacterId to its Ruler's id", () => {
    const registry = new Registry();

    const { realm, ruler } = createRealmWithRuler(registry, 0x0072b2);

    expect(realm.ownerCharacterId).toBe(ruler.id);
    expect(ruler.realmId).toBe(realm.id);
  });
});
