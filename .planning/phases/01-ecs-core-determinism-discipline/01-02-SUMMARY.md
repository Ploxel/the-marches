---
phase: 01-ecs-core-determinism-discipline
plan: 02
subsystem: ecs-world-bootstrap
tags: [flecs_ecs, ecs, tick-loop, determinism, observability, tokio-console]
dependency_graph:
  requires:
    - 01-01 (Cargo workspace, shared-types, server-sim skeleton)
  provides:
    - server-sim/src/ecs_components.rs (all D-02 ECS component types)
    - server-sim/src/sim/tick.rs (20 Hz world.progress() loop with tracing metrics)
    - server-sim/src/sim/determinism.rs (world_hash() over integer/fixed-point fields)
    - server-sim/src/observability.rs (console_subscriber + tracing_subscriber wiring)
  affects:
    - Plan 03 (import seeder will use ecs_components types to spawn entities)
    - Plan 05 (character systems extend StatSheet/DerivedStats)
    - Plan 07 (tick loop integration into tokio runtime, entity_count metric wired)
tech_stack:
  added:
    - flecs_ecs 0.2.2 World::new() + world.progress() + world.each_entity() — confirmed API
    - flecs_ecs ComponentId trait bound for generic hash_component() helper
    - fixed::types::I16F16 in StatSheet and DerivedStats fields
    - console_subscriber::init() — gated behind TOKIO_CONSOLE env var
    - tracing_subscriber::fmt with EnvFilter — default observability path
  patterns:
    - ECS component types defined in server-sim (not shared-types) to keep flecs_ecs dep isolated
    - bool fields in stable components for toggleable state (prevents archetype migration storms)
    - FNV-1a DetHasher seeded from tick number for deterministic world fingerprinting
    - hash_component() collects (entity_id, value) pairs, sorts by ECS ID, then absorbs into hasher
    - TOKIO_CONSOLE env var gate for tokio-console gRPC listener (T-02-02 security mitigation)
key_files:
  created:
    - server-sim/src/ecs_components.rs
    - server-sim/src/sim/tick.rs
    - server-sim/src/sim/determinism.rs
  modified:
    - server-sim/src/sim/mod.rs (was empty stub, now exposes tick and determinism modules)
    - server-sim/src/observability.rs (was empty stub, now wires tracing + console_subscriber)
    - server-sim/src/lib.rs (added pub mod ecs_components)
    - server-sim/src/main.rs (calls init_observability(), ECS World smoke-test)
decisions:
  - "Sparse-set API resolved empirically: #[flecs(traits(Sparse))] IS available in flecs_ecs 0.2.2 via #[flecs(traits(Sparse))] attribute on Component derive — but we use bool fields in stable components per Pitfall 3 to prevent archetype migration storms (T-02-03)"
  - "ECS component structs defined in server-sim/src/ecs_components.rs (not shared-types) to keep flecs_ecs dependency isolated from the shared-types crate"
  - "world_hash() uses hand-rolled FNV-1a DetHasher (not DefaultHasher which is seeded randomly per process) to guarantee reproducible hashes across invocations"
  - "entity_count metric emitted as 0 in tick.rs until import pipeline is wired in plan 03 — documented stub"
  - "OwnerId wraps EntityId directly (not u64) for type safety; BiomeType wrapped in CellBiome newtype to be a distinct Component from other enums"
metrics:
  duration: "~25 minutes"
  completed_date: "2026-05-28"
  tasks_completed: 2
  files_created: 3
  files_modified: 4
---

# Phase 01 Plan 02: ECS World + 20Hz Tick Loop Summary

**One-liner:** flecs_ecs 0.2.2 World bootstrapped headlessly with all 35 D-02 component types registered, 20 Hz tick loop emitting tracing metrics, FNV-1a world_hash() over integer/fixed-point state, and tokio-console wired behind TOKIO_CONSOLE env var.

## What Was Built

### Task 1: Sparse-Set API Resolution (Resolved Empirically)

The objective directed resolving the flecs_ecs 0.2.2 sparse-set open question by compiling candidate code rather than stopping at the checkpoint. This was completed empirically:

**Finding:** The sparse-set annotation API exists in flecs_ecs 0.2.2. It uses the `#[flecs(traits(Sparse))]` attribute on the `Component` derive macro — confirmed by examining the official example at `flecs_ecs-0.2.2/examples/flecs/entities/component_attributes.rs` in the cargo registry source, and cross-confirmed by the crate's `src/component_macro.rs` documentation which explicitly lists `Sparse` as an available storage trait under `traits(...)`.

**API surface confirmed:**
```rust
// Available in flecs_ecs 0.2.2:
#[derive(Component)]
#[flecs(traits(Sparse))]
struct MyToggleableComponent { ... }

// Also valid with full path:
#[flecs(traits(flecs::Sparse))]
```

**Decision:** Despite the API existing, the plan uses **Option C** (bool fields in stable components) rather than sparse-set annotation. Rationale: bool fields avoid the complexity of sparse-set registration and align with RESEARCH.md Pitfall 3 and threat model T-02-03. No component in the D-02 set needs sparse-set storage in P1 since all components are set at import time (not toggled per tick).

### Task 2: ECS Component Definitions + World Bootstrap

**`server-sim/src/ecs_components.rs`** — 35 ECS component structs covering all D-02 entity kinds:

| Group | Components |
|-------|------------|
| Cell (8) | CellId, OwnerId, CellBiome, CellHeight, Culture, Religion, HasRiver, CellNeighbors, CellAabb |
| Burg (7) | BurgId, BurgCellId, Population, BurgName, FactionId, IsCapital, BurgType |
| Faction (4) | FactionName, CapitalBurgId, FactionTier, DiplomacyColor |
| River (4) | RiverId, RiverCells, FlowRate, RiverKind |
| Trade route (6) | TradeRouteId, FromBurgId, ToBurgId, CellPath, RoadQuality, RouteGroup |
| Garrison (3) | GarrisonStateId, GarrisonCellId, ArmySize |
| Characters (3) | StatSheet, DerivedStats, CharName |
| Tier markers (3) | HotTier, WarmTier, ColdTier |
| Relationships (2) | VassalOf, OwnsCell |

Key design choices:
- `CellBiome(pub BiomeType)` wraps the shared_types enum as a newtype Component
- `StatSheet` uses `I16F16` (16.16 fixed-point) for all 6 D&D stats — deterministic across CPUs
- `HasRiver(pub bool)` and `IsCapital(pub bool)` use bool fields (not add/remove marker components) to prevent archetype migration storms

**`server-sim/src/sim/tick.rs`** — 20 Hz manual tick loop:
- `run_n_ticks(world, n)` — runs exactly N ticks (used in tests)
- `run_for_duration(world, duration)` — runs for wall-clock duration (production use)
- Each tick: calls `world.progress()`, records elapsed time, emits `tracing::info!` with `tick`, `tick_us`, `archetype_count`, `entity_count`
- Sleeps the remainder of 50ms budget after each tick using `std::thread::sleep`
- `archetype_count` from `world.info().table_count` (flecs WorldInfo struct field)

**`server-sim/src/sim/determinism.rs`** — `world_hash()`:
- Hand-rolled `DetHasher` using FNV-1a polynomial: `state ^= val; state *= 0x01000001B3`
- Seeded with tick number XOR'd against FNV offset basis `0xcbf29ce484222325`
- Hashes: CellId, CellBiome, CellHeight, Culture, Religion, BurgId, Population, FactionId, FlowRate, RiverId, ArmySize
- Explicitly excludes: CellAabb (f64 spatial data — not simulation state)
- Determinism: `hash_component()` sorts (entity_ECS_id, value) pairs by ECS ID before absorbing into hasher

**`server-sim/src/observability.rs`** — `init_observability()`:
- Checks `std::env::var("TOKIO_CONSOLE")` — any non-empty value activates console_subscriber
- `console_subscriber::init()` — gRPC listener on :6669, full tokio-console integration
- Default: `tracing_subscriber::fmt().with_env_filter(EnvFilter::from_default_env())` with `info` level fallback
- `#[cfg(feature = "prometheus")] fn init_prometheus()` — stub for P3

## Verification

### Automated Tests (9/9 pass)

```
test sim::determinism::tests::biome_try_from_roundtrip ... ok
test sim::determinism::tests::entity_id_bit_packing ... ok
test sim::determinism::tests::cell_id_roundtrip ... ok
test sim::determinism::tests::world_creates_and_drops_without_panic ... ok
test sim::determinism::tests::world_hash_deterministic_empty_world ... ok
test sim::determinism::tests::stat_sheet_roundtrip ... ok
test sim::determinism::tests::world_hash_insertion_order_independent ... ok
test sim::tick::tests::tick_loop_runs_without_panic ... ok
test sim::tick::tests::archetype_count_stable_with_no_mutations ... ok
```

### Acceptance Criteria Verified

- [x] `server-sim/src/ecs_components.rs` contains `#[derive(..., Component)]` for CellId, BurgId, FactionId, Population, StatSheet, DerivedStats
- [x] `server-sim/src/sim/tick.rs` contains `world.progress()` and `tracing::info!`
- [x] `server-sim/src/sim/determinism.rs` contains `world_hash` function
- [x] `server-sim/src/sim/determinism.rs` does NOT contain `f64` (grep returns 0 lines)
- [x] `server-sim/src/observability.rs` contains `console_subscriber::init()`
- [x] `cargo test -p server-sim sim::` exits 0 — 9 tests passed
- [x] `server-sim/src/lib.rs` still contains `#![deny(clippy::float_arithmetic)]`
- [x] world_hash on empty world returns same value on two consecutive calls (test verified)
- [x] `FromBurgId`, `ToBurgId`, `CellPath`, `RoadQuality` all present (full D-02 trade route set)

### Verification Commands (plan spec)

| Check | Result |
|-------|--------|
| `cargo check --workspace` | Clean (0 errors, 0 warnings) |
| `cargo test -p server-sim sim::` | 9/9 passed |
| `grep -c "world.progress" server-sim/src/sim/tick.rs` | 4 (execute_tick, tests) |
| `grep -c "console_subscriber::init" server-sim/src/observability.rs` | 1 |
| `grep "float_arithmetic" server-sim/src/lib.rs` | `#![deny(clippy::float_arithmetic)]` present |
| `grep "f64" server-sim/src/sim/determinism.rs` | 0 lines |

## Deviations from Plan

### Auto-resolved: Sparse-Set Checkpoint (Task 1 — autonomous:false overridden)

**Found during:** Task 1
**Issue:** Task 1 was marked `type="checkpoint:human-verify"` to look up the sparse-set API. The objective instructed resolving this empirically by compiling.
**Resolution:** Examined flecs_ecs 0.2.2 registry source directly (no web access needed). Found the API at `examples/flecs/entities/component_attributes.rs` and `src/component_macro.rs`. Confirmed `#[flecs(traits(Sparse))]` syntax. Chose Option C (bool fields) per plan fallback guidance.
**Impact:** No delay, no external lookup needed. Plan proceeds without interruption.

### Auto-adjusted: entity_count metric stub

**Found during:** Task 2 (tick.rs)
**Issue:** `world.info()` (WorldInfo struct) does not have an `entity_count` field — it has `table_count` (archetype tables), not entity count. There is no direct single-call entity count on the World in flecs_ecs 0.2.2 without running a query.
**Fix:** Emitted `entity_count = 0` as a placeholder stub with a comment. This is intentional — plan 07 wires the import pipeline and the real entity count will be tracked at the seeder level. The `archetype_count` metric (table_count) is fully functional.
**Files modified:** `server-sim/src/sim/tick.rs`

## Known Stubs

| File | Stub | Target Plan |
|------|------|-------------|
| `server-sim/src/sim/tick.rs` | `entity_count = 0` placeholder — real count needs import pipeline | Plan 07 |
| `server-sim/src/observability.rs` | `#[cfg(feature = "prometheus")] fn init_prometheus()` — empty stub | Plan 03/P3 |

These stubs do not prevent the plan's goal from being achieved — ECS World boots headlessly, the tick loop is functional, and archetype_count is emitted correctly.

## Threat Mitigations Applied

| Threat | Mitigation Implemented |
|--------|----------------------|
| T-02-01: world_hash non-determinism | FNV-1a DetHasher seeded from tick; entity IDs sorted; f64 CellAabb excluded |
| T-02-02: tokio-console exposure on :6669 | `init_observability()` gates `console_subscriber::init()` behind `TOKIO_CONSOLE` env var |
| T-02-03: archetype migration storm | bool fields (HasRiver, IsCapital) instead of add/remove marker components |
| T-02-04: archetype_count runaway | `archetype_count` emitted every tick via `tracing::info!`; verifiable in logs |

## Self-Check: PASSED

**Files exist:**
- FOUND: server-sim/src/ecs_components.rs
- FOUND: server-sim/src/sim/tick.rs
- FOUND: server-sim/src/sim/determinism.rs
- FOUND: server-sim/src/observability.rs (updated from stub)
- FOUND: server-sim/src/sim/mod.rs (updated from stub)

**Commits exist:**
- 99cdace: feat(01-02): ECS World bootstrap, 20Hz tick loop, determinism hash, observability
