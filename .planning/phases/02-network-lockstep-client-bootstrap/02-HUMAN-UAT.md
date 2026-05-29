---
status: partial
phase: 02-network-lockstep-client-bootstrap
source: [02-VERIFICATION.md]
started: 2026-05-29T00:00:00Z
updated: 2026-05-29T00:00:00Z
---

## Current Test

[testing — gap closure 02-05 in progress for Test 1; Test 2 awaiting user run]

## Tests

### 1. Two-player live token rendering (end-to-end lockstep pipeline)
expected: With the server running and two Godot clients connected, each player sees the other's token move in real time. The full path QUIC ingress → tick loop → AOI fanout → egress → NetClient → MacroView is wired in code; live entity registration from connect events is a documented `main.rs` stub (entity_flecs_ids / egress_senders empty at boot), so this needs a live two-player session to prove end-to-end.
result: issue (severity: major) — runtime test surfaced 4 blockers in the live-demo glue that unit tests/CI did not cover (no real TLS server bring-up). Routed to gap-closure plan 02-05. Blockers: (1) rustls 0.23 panics on QUIC server start — no CryptoProvider installed (server.rs/net_client.rs); (2) server only serves ~1s — main.rs run_for_duration_net(Duration::from_secs(1)) then returns, needs persistent loop; (3) client never calls connect_to_server() — no scene/script invokes it; (4) no entity registration on connect — NetworkState maps initialized empty in main.rs, no per-client token spawned.

### 2. Godot 4.5 Macro view visual render (45,118-cell continent + GPU tokens)
expected: Launching the Godot project with the gdext DLL loaded renders the Eryndor Voronoi cell map (fan-triangulated ArrayMesh) as a top-down 2D minimalist token/chit view, with GPU-instanced colored circle tokens (MultiMeshInstance2D), camera pan/zoom, and HUD. Requires a GPU + Godot 4.5 GUI session (headless smoke test already passes: extension loads without errors).
result: pass — user confirmed the continent renders correctly with proper biomes and 16:9 aspect, and panning works. Required follow-up fixes during UAT: (a) res://cells.bin discovery + project icon; (b) cell-mesh coordinate normalization (raw GeoJSON verts were off-screen ×WORLD_SCALE); (c) HUD mouse_filter=IGNORE + keyboard pan (HUD ate mouse input); (d) uniform aspect-preserving scale + camera framing (square-stretch fixed); (e) Azgaar canonical 13-biome palette (ice/tundra/taiga). Remaining visual polish (rivers, ice-cap detail, interior seas, future globe view) captured as todos — not blockers.

### 3. Multi-arch (x86 + ARM) byte-identical replay CI
expected: On push to GitHub, `.github/workflows/replay-determinism.yml` runs the replay_determinism gate on both `ubuntu-latest` (x86) and `ubuntu-24.04-arm`, and the compare job confirms identical world_hash across both arches (hard `exit 1` on DESYNC). Workflow YAML is verified correct locally (matrix entries present, per-arch cache key, compare job); the cross-arch byte-identical proof requires an actual GitHub Actions run.
result: pass — Initially failed (run #26632369611, ARM build blocker in flecs_ecs 0.2.2 c_char/aarch64). Root-caused and fixed via debug session `flecs-aarch64-build`: added `[patch.crates-io]` pointing flecs_ecs/flecs_ecs_sys/flecs_ecs_derive to upstream fix rev e7464a8f (Flecs-Rust #286), preserving the `=0.2.2` pin. RE-VERIFIED GREEN: CI run **26633164901** — all three jobs passed (ubuntu-latest x86 build+test, ubuntu-24.04-arm build+test, and the compare job asserting BYTE-IDENTICAL world_hash across x86 ↔ ARM). Phase 2 criterion #3 met on real ARM hardware.

## Summary

total: 3
passed: 2
issues: 1
pending: 0
skipped: 0
blocked: 0
note: "Test 1 (two-player live) issue resolved by plan 02-05; awaiting user's two-client GUI confirmation. Tests 2 & 3 passed."

## Gaps

### GAP — flecs_ecs 0.2.2 does not build on aarch64 (blocks Phase 2 criterion #3)
status: resolved (debug session flecs-aarch64-build; [patch.crates-io]→rev e7464a8f; CI run 26633164901 green)
source: GitHub Actions run 26632369611 (replay-determinism, ARM job)
detail: `flecs_ecs_sys 0.2.1` pre-generated bindings assume `c_char = i8`; on aarch64 `c_char = u8`, so `flecs_ecs 0.2.2` fails to compile (`error[E0308]` at addons/module/world.rs:42). The x86 build path is unaffected. Until the ECS dependency builds on ARM, the byte-identical x86+ARM replay gate cannot run end-to-end.
candidate fixes:
  1. Regenerate flecs_ecs_sys bindings per-target at build time (install libclang in CI + enable the sys crate's bindgen/regenerate path if available) — keeps =0.2.2 pin.
  2. Bump flecs_ecs to a version whose bindings use `core::ffi::c_char` (arch-correct) — conflicts with the CLAUDE.md `=0.2.2` exact pin; needs a determinism re-baseline.
  3. Invoke the documented flecs_ecs→bevy_ecs fallback trigger (CLAUDE.md §6 / ROADMAP P1 note) — heaviest; only if upstream has no ARM fix.
recommended: open a `/gsd-debug` session (persistent state) to pursue fix #1 first.

### GAP — live two-player demo glue not wired + map path hardcoded (→ plan 02-05, gap_closure)
status: resolved (plan 02-05 committed; all 4 blockers fixed: rustls ring provider, persistent server, client auto-connect, per-client entity spawn+ownership; map auto-detection added. Verified: workspace tests pass, replay determinism unchanged, server listening on UDP 7777 with no panic, Godot headless clean. Awaiting user's two-player GUI confirmation.)
truth: "Two Godot clients connect to a running server and each sees the other's token spawn and move in real time."
blockers: rustls CryptoProvider panic; server serves only ~1s; client never auto-connects; no per-client entity registration on connect.
extra: main.rs hardcodes dated Azgaar map filenames (broke after 2026-05-29 re-export) — replace with auto-detection of the most recent Mapa/ export by filename/date.
plan: 02-05-PLAN.md

### Deferred (not a gap — tracked for later)
- **CLIENT-09 SVG parchment borders:** Intentionally deferred in plan 02-03 — no Eryndor SVG file exists in the repository. The client overlay infrastructure is present; revisit when an SVG export is added (Phase 3 or when Azgaar SVG is exported).
