---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: executing
last_updated: "2026-06-04T05:08:19.961Z"
last_activity: 2026-06-03 -- Phase 03.2 execution started
progress:
  total_phases: 9
  completed_phases: 3
  total_plans: 27
  completed_plans: 23
  percent: 33
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-05-27)

**Core value:** A persistent feudal world that simulates millions of entities believably, where every fief, contract, and battle has weight because it persists — and where being offline doesn't mean being absent.
**Current focus:** Phase 03.2 — micro-view-depth-1-1-cell-fidelity-exact-voronoi-cell-geomet

## Current Position

Phase: 03.2 (micro-view-depth-1-1-cell-fidelity-exact-voronoi-cell-geomet) — EXECUTING
Plan: 1 of 4
Status: Executing Phase 03.2
Last activity: 2026-06-03 -- Phase 03.2 execution started

Progress: [████████░░] 75%

## Performance Metrics

**Velocity:**

- Total plans completed: 16
- Average duration: ~18 min
- Total execution time: ~55 min

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1. ECS Core + Determinism Discipline | 3 | ~55 min | ~18 min |
| 2. Network + Lockstep + Client Bootstrap | 0 | — | — |
| 3. Open-World Streaming Infrastructure | 0 | — | — |
| 4. Tactical Scale | 0 | — | — |
| 5. Territorial Sovereignty + Fief Economy | 0 | — | — |
| 6. Geopolitical Contracts + Async + Magic + DM | 0 | — | — |
| 7. Massification + Launch Polish | 0 | — | — |
| 1 | 4 | - | - |
| 02 | 4 | - | - |
| 03 | 4 | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: — (no data yet)

*Updated after each plan completion*
| Phase 03 P03 | 35 | 2 tasks | 4 files |
| Phase 03 P02 | 90 | 4 tasks | 10 files |

## Accumulated Context

### Roadmap Evolution

- Phase 03.2 inserted after Phase 03.1: Micro-View Depth (1:1 Cell Fidelity) — giga-expansion of the micro layer
- Phase 4 edited: Expanded scope: + advanced movement, inventory system, character health/wounds (was combat-only)

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Roadmap: 7 phases (not 6) per SUMMARY.md §6.2 — open-world streaming infrastructure gets its own phase between Network and Tactical.
- P1 lands the *design* of two-phase entity handoff tokens, hot/warm/cold stratification, and the R-Tree + flat-grid + k-d tree complementary spatial layering — even though multi-worker scale is P7.
- Voronoi is two systems: Azgaar cells as world topology vs centroid spatial-hashing as worker clustering.
- EntityId token [shard_id:u16][gen:u16][seq:u32] packed into u64 is frozen (D-09) — implemented in shared-types/src/entity_id.rs.
- flecs_ecs pinned to =0.2.2 exact — fallback trigger (>48h build breakage or >5% regression vs bevy_ecs 0.17) documented in server-sim/README.md.
- Per-crate lint attributes preferred over global RUSTFLAGS (.cargo/config.toml is documentation-only).
- rand_chacha 0.3 is a deliberate older pin (compatible with rand 0.8 ecosystem).
- usvg intentionally absent from server-sim — SVG is client-only per D-04.
- Sparse-set API in flecs_ecs 0.2.2 resolved: #[flecs(traits(Sparse))] IS available but bool fields in stable components used instead (Pitfall 3 / T-02-03 — prevents archetype migration storms).
- ECS component types defined in server-sim/src/ecs_components.rs (not shared-types) to keep flecs_ecs dep isolated.
- world_hash() uses hand-rolled FNV-1a DetHasher (not DefaultHasher which is seeded randomly) for reproducible deterministic fingerprints.
- entity_count metric in tick.rs is 0 placeholder until import pipeline is wired in plan 03/07.
- Bigram (2-gram) chain chosen over trigram for name generator — better generativity on small corpora (109-265 names per base).
- SC-5 uniqueness threshold (9800/10000) achievable within 50k attempt budget; naively 10k sequential produces only 89% unique due to small corpora (Goblin: 109 training names).
- Corpus extracted from Eryndor Full 2026-05-28-07-06.json (updated map re-export vs plan's 2026-05-27 reference).
- postcard 1.1.3 chosen over bincode for wire serialization (bincode unmaintained since late 2025; postcard has stable wire format + active maintenance).
- Two unidirectional quinn streams per client: client→server ingress + server→client egress (avoids bidirectional half-close complexity).
- gdext unsafe impl ExtensionLibrary isolated to mod entry with #[allow(unsafe_code)] — crate-wide deny(unsafe_code) preserved.
- MAX_FRAME_LEN=4096 bytes (T-02-02 OOM guard), INGRESS_QUEUE_CAPACITY=64 (T-02-03 DoS mitigation).
- .cargo/config.toml http.check-revoke=false required for dev machine schannel SSL revocation issue (same root cause as [ASSUMED] tags in research).
- entity_flecs_ids map added to NetworkState — bridges logical EntityId (shared-types) to raw flecs u64; flecs auto-assigns entity IDs that don't match our packed EntityId.0 values.
- run_for_duration_net added as separate function (backward compat with run_for_n_ticks SC-3 gate preserved).
- D-17 exploit prevention: tokio::select! cancel branch explicitly empty — home_cell teleport fires ONLY in sleep(30s) branch.
- gdext 0.5 AsArg pattern: pass &Gd<T> (reference) not Gd<T> (owned) to set_mesh/add_child/set_multimesh.
- Camera2D.make_current() requires is_inside_tree() — call after add_child(), not before.
- GDScript cannot read pub Rust fields — expose via #[func] getter methods.
- VarArray (Array<Variant>) is the correct type for ArrayMesh surface arrays in gdext 0.5.
- cells_export module produces cells.bin (postcard Vec<CellExport>) for client geometry — non-fatal at server startup.
- SVG overlay deferred: no Eryndor SVG file in repository; TextureRect omitted from MacroView.tscn.
- Replay file format: postcard length-prefixed frames + FNV-1a world_hash footer (D-18) — binary, not JSON, for size efficiency.
- run_ingress extended with client_id + optional ReplayRecorderHandle — None disables recording without changing call site in default server path.
- world_hash.txt written as 16-char zero-padded hex for unambiguous cross-platform string equality in CI compare job (not decimal).
- CI compare uses shell string equality — avoids platform-specific numeric parsing edge cases.
- QEMU fallback (uraimo/run-on-arch-action@v2) documented in YAML comment per D-19 — prefer native ubuntu-24.04-arm runners.
- create_seeded_world ignores seed in P2 (world starts empty; seed reserved for P3+ random entity placement).
- Azgaar Routes GeoJSON uses "group" property (not "type") for route categorization — groups are "roads", "searoutes", "trails".
- CellEntry PartialEq hand-implemented by cell_id only (not derived) to allow rstar::remove() to work after owner field changes.
- geo = 0.28 approved (georust org, same ecosystem as geo-types) and added to server-sim/Cargo.toml.
- MICRO_ZOOM_THRESHOLD=1.5 canonical (UI-SPEC Tier 3); LOD_WORLD_MAX=0.20; hysteresis exit micro at 1.2 (1.5*0.8).
- nearest_cell O(n) linear scan preserved P3 — WARNING G test confirms 851us on 45k entries (< 50ms SC-1 budget); P4 replaces with client-side centroid k-d tree.
- ManifestRequest routed via existing action channel (not dedicated channel) in P3; server-side routing is 03-02 Task 4 BLOCKER D.
- BorderLines is a P3 placeholder Node2D — full ownership-border rendering via delta-event tracking is P4 enhancement.

### Pending Todos

[From .planning/todos/pending/ — ideas captured during sessions]

- **Dynamic map updates (2 paths):** (1) re-export from Azgaar → re-import into running game; (2) in-app admin mode to edit world at macro scale. Admin-mode editing → fits P6 (DM/GM gated API). Re-import + re-runnable importer → DEFERRED (decided 2026-05-28: keep P1 importer one-shot for now).
- **Azgaar as OPTIONAL/swappable map source (design intent, deferred):** Long-term, Azgaar should be one map source among possibly others — not a hardwired dependency. The world model should stay decoupled from Azgaar specifics so the entire map layout can be changed/replaced in future versions. NOTE: P1 plan 01-03 already parses into a source-agnostic `ParsedWorld` intermediate struct (then 01-04 seeds ECS from it) — that intermediate is the natural seam for plugging in alternate map sources later. Softens CLAUDE.md's "Azgaar is the single source of truth" → "Azgaar is the current/default source." Revisit when alternate-source or admin-edit features are actually built (P3/P6).
- **Two game modes confirmed:** Strategy (macro chit/token layer) + RPG (micro tactical cell). Already the Macro↔Micro zoom spine in ROADMAP.
- **Minimalist visuals (scope guardrail):** dots/tokens at macro, small character portrait in a character tab — NO big sprites. Reinforces locked 2D token/chit aesthetic; deliberate counter to pitfall #1 (scope creep) and #24 (minimalism-reads-cheap). Applies to client phases P2 (bootstrap) and P4 (tactical).

### Blockers/Concerns

[Issues that affect future work]

- None blocking P1 start. Open Scalar 1:1 tensions are resolved on a per-phase basis as captured in ROADMAP.md preamble and per-phase Notes.

## Deferred Items

Items acknowledged and carried forward from previous milestone close:

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| *(none)* | | | |

## Session Continuity

Last session: 2026-06-04T05:08:19.953Z
Stopped at: Phase 03.2 wave 5 (03.2-05 visual richness) planned + verified — ready to execute
Resume file: .planning/phases/03.2-micro-view-depth-1-1-cell-fidelity-exact-voronoi-cell-geomet/03.2-05-PLAN.md
Next step: /gsd-execute-phase 03.1
