import type { Intent } from "./Intent";

// Simple `kind === "..."` runtime type-guard helpers used by
// CommandProcessor.resolve() for exhaustive narrowing over the Intent union
// (01-RESEARCH.md Pattern 1). These are intentionally trivial — the real
// validation (adjacency, ownership, commitPct range) lives in
// CommandProcessor, not here; these guards only narrow the discriminant.

export function isBroadAttack(
  i: Intent,
): i is Extract<Intent, { kind: "BroadAttack" }> {
  return i.kind === "BroadAttack";
}

export function isDirectedOffensive(
  i: Intent,
): i is Extract<Intent, { kind: "DirectedOffensive" }> {
  return i.kind === "DirectedOffensive";
}

export function isSetAttitudeContact(
  i: Intent,
): i is Extract<Intent, { kind: "SetAttitudeContact" }> {
  return i.kind === "SetAttitudeContact";
}
