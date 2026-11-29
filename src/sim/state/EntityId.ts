// Branded string type for stable entity identity across the sim.
// Single source of truth for issuing new IDs — never construct an EntityId
// by hand elsewhere (per 01-RESEARCH.md Pattern 4: Registry-based stable EntityIds).

export type EntityId = string & { readonly __brand: "EntityId" };

export class Registry {
  private counter = 0;

  issue(): EntityId {
    const id = `e${this.counter}`;
    this.counter++;
    return id as EntityId;
  }
}
