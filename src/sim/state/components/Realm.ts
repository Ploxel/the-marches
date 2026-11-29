import type { EntityId, Registry } from "../EntityId";
import type { Ruler } from "./Ruler";

export interface Realm {
  id: EntityId;
  // GRID-03 — populated at creation; always references a real Ruler entity,
  // mechanically enforced by createRealmWithRuler below, never left unset.
  ownerCharacterId: EntityId;
  // Numeric hex color (e.g. 0x0072B2) per 01-UI-SPEC.md's Game World Palette.
  color: number;
  gold: number;
  population: number;
  // Committable troop count — beyond 01-RESEARCH.md's example shape, needed
  // for D-06's CK3-style funding implemented in 01-03/01-06.
  army: number;
  // Added in 01-08 (not anticipated by 01-02): human-readable display name,
  // needed for the HUD's attitude list ("{Realm Name}: {signed integer}")
  // and the outcome screen's locked copy ("{Realm Name} reached...").
  // Optional so every pre-01-08 Realm literal (tests, etc.) stays valid with
  // zero edits — mirrors the playerRealmId/matchResult precedent from 01-06.
  name?: string;
}

// The one place GRID-03's invariant ("every Realm has a linked Ruler from
// creation") is enforced mechanically: issues one EntityId for the Realm and
// one for its Ruler, sets ownerCharacterId to the Ruler's id, and returns
// both.
export function createRealmWithRuler(
  registry: Registry,
  color: number,
): { realm: Realm; ruler: Ruler } {
  const realmId = registry.issue();
  const rulerId = registry.issue();
  const ruler: Ruler = { id: rulerId, realmId };
  const realm: Realm = {
    id: realmId,
    ownerCharacterId: ruler.id,
    color,
    gold: 0,
    population: 0,
    army: 0,
  };
  return { realm, ruler };
}
