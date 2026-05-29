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
result: ISSUE — Run #26632369611 (push to Ploxel/the-marches, 2026-05-29). Workflow triggered correctly and BOTH arch jobs started. The ARM job (ubuntu-24.04-arm) FAILED at "Build server-sim (release)" with exit 101 BEFORE reaching the replay test; the x86 job was cancelled by fail-fast. NOT a determinism mismatch — a dependency portability blocker: `flecs_ecs 0.2.2` / `flecs_ecs_sys 0.2.1` ship pre-generated FFI bindings that assume `c_char = i8` (x86), but on aarch64 `c_char = u8`, so the crate's own code fails to compile (`error[E0308] mismatched types: expected *const u8, found *const i8` at flecs_ecs-0.2.2/src/addons/module/world.rs:42). The multi-arch determinism gate works; the ECS dependency does not build on ARM. Criterion #3 is therefore a CONFIRMED GAP, not just pending.

## Summary

total: 3
passed: 0
issues: 1
pending: 2
skipped: 0
blocked: 0

## Gaps

### GAP — flecs_ecs 0.2.2 does not build on aarch64 (blocks Phase 2 criterion #3)
status: open
source: GitHub Actions run 26632369611 (replay-determinism, ARM job)
detail: `flecs_ecs_sys 0.2.1` pre-generated bindings assume `c_char = i8`; on aarch64 `c_char = u8`, so `flecs_ecs 0.2.2` fails to compile (`error[E0308]` at addons/module/world.rs:42). The x86 build path is unaffected. Until the ECS dependency builds on ARM, the byte-identical x86+ARM replay gate cannot run end-to-end.
candidate fixes:
  1. Regenerate flecs_ecs_sys bindings per-target at build time (install libclang in CI + enable the sys crate's bindgen/regenerate path if available) — keeps =0.2.2 pin.
  2. Bump flecs_ecs to a version whose bindings use `core::ffi::c_char` (arch-correct) — conflicts with the CLAUDE.md `=0.2.2` exact pin; needs a determinism re-baseline.
  3. Invoke the documented flecs_ecs→bevy_ecs fallback trigger (CLAUDE.md §6 / ROADMAP P1 note) — heaviest; only if upstream has no ARM fix.
recommended: open a `/gsd-debug` session (persistent state) to pursue fix #1 first.

### Deferred (not a gap — tracked for later)
- **CLIENT-09 SVG parchment borders:** Intentionally deferred in plan 02-03 — no Eryndor SVG file exists in the repository. The client overlay infrastructure is present; revisit when an SVG export is added (Phase 3 or when Azgaar SVG is exported).
