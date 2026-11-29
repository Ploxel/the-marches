import type { EntityId } from "../EntityId";

// Phase 1 stub, intentionally minimal: no traits, no mortality, no name yet.
// Phase 2/3/6 extend this additively (per GRID-03 — every Realm has a
// distinct, linked Ruler entity from creation, even though it carries no
// traits yet).
export interface Ruler {
  id: EntityId;
  realmId: EntityId;
}
