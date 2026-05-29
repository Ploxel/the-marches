---
status: partial
phase: 02-network-lockstep-client-bootstrap
source: [02-VERIFICATION.md]
started: 2026-05-29T00:00:00Z
updated: 2026-05-29T00:00:00Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Two-player live token rendering (end-to-end lockstep pipeline)
expected: With the server running and two Godot clients connected, each player sees the other's token move in real time. The full path QUIC ingress → tick loop → AOI fanout → egress → NetClient → MacroView is wired in code; live entity registration from connect events is a documented `main.rs` stub (entity_flecs_ids / egress_senders empty at boot), so this needs a live two-player session to prove end-to-end.
result: [pending]

### 2. Godot 4.5 Macro view visual render (45,118-cell continent + GPU tokens)
expected: Launching the Godot project with the gdext DLL loaded renders the Eryndor Voronoi cell map (fan-triangulated ArrayMesh) as a top-down 2D minimalist token/chit view, with GPU-instanced colored circle tokens (MultiMeshInstance2D), camera pan/zoom, and HUD. Requires a GPU + Godot 4.5 GUI session (headless smoke test already passes: extension loads without errors).
result: [pending]

### 3. Multi-arch (x86 + ARM) byte-identical replay CI
expected: On push to GitHub, `.github/workflows/replay-determinism.yml` runs the replay_determinism gate on both `ubuntu-latest` (x86) and `ubuntu-24.04-arm`, and the compare job confirms identical world_hash across both arches (hard `exit 1` on DESYNC). Workflow YAML is verified correct locally (matrix entries present, per-arch cache key, compare job); the cross-arch byte-identical proof requires an actual GitHub Actions run.
result: [pending]

## Summary

total: 3
passed: 0
issues: 0
pending: 3
skipped: 0
blocked: 0

## Gaps

### Deferred (not a gap — tracked for later)
- **CLIENT-09 SVG parchment borders:** Intentionally deferred in plan 02-03 — no Eryndor SVG file exists in the repository. The client overlay infrastructure is present; revisit when an SVG export is added (Phase 3 or when Azgaar SVG is exported).
