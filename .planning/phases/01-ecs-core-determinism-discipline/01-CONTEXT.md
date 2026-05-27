# Phase 1: ECS Core + Determinism Discipline - Context

**Gathered:** 2026-05-27
**Status:** Ready for planning

<domain>
## Phase Boundary

Establish a deterministic, archetype-clean ECS simulation kernel that loads the Azgaar Eryndor map on first boot and ticks 1,000,000 inert entities reproducibly on a single node — with observability and entity-ID generation tokens designed in from day one.

**What this phase delivers:**
- Azgaar 3-layer import pipeline (JSON + heightmap PNG + GeoJSON cells/rivers + SVG) → ECS entity instantiation
- Single-node ECS server: archetype hygiene, fixed-point math, seeded RNG, BTreeMap/IndexMap determinism
- 1M entity tick benchmark at ≥20 Hz for ≥60 seconds, flat `archetype_count` dashboard
- Byte-identical world hash after 10,000 ticks (single-arch; multi-arch CI deferred to P2)
- Hybrid spatial stack: R-Tree (bounding-box/camera-frustum) + flat-grid AOI hash (O(1) point-update) + kiddo k-d tree (static points)
- Character stat sheets (STR/DEX/CON/INT/WIS/CHA) + ADD→MUL→EXP modifier pipeline + derived attributes
- Markovian name generator (10k unique culture-appropriate names) with UUID-decoupled identity
- Entity-ID generation token SCHEMA designed (ECW not built until P7, but schema must not be retrofitted)
- Server observability: `archetype_count`, entity-count, tick-time dashboards

**Hard stops (not this phase):**
- QUIC lockstep networking (P2)
- Godot client rendering (P2)
- RegionManifest streaming / floating origin (P3)
- Tactical combat, heraldry shader (P4)
- Fief construction, logistics economy (P5)
- Feudal contracts, Home Anchoring offline AI (P6)
- ECW multi-worker cluster scale (P7)

</domain>

<decisions>
## Implementation Decisions

### Azgaar First-Boot Import Scope

- **D-01: Full semantic load.** On first boot, the server reads all Azgaar exports and instantiates the world in full political, geographic, and cultural detail. The world is alive from tick 1. Not just geometry.

- **D-02: Entity types instantiated on first boot:**
  - **Voronoi cells** — ECS entity per cell; components: `CellId`, `OwnerId`, `BiomeType`, `Culture(CultureId)`, `Religion(ReligionId)`, `HasRiver(bool)`, bounding polygon vertices for R-Tree entry
  - **Burgs/cities** — ECS entity per burg; components: `BurgId`, `CellId`, `Population(u32)`, `Culture(CultureId)`, `FactionId`, `BurgName`; individual peasant entities spawn lazily (fief build / recruit event), NOT on first boot
  - **Factions/states** — ECS entity per faction; components: `FactionId`, `FactionName`, `CapitalBurgId`, `TierType` (Kingdom/Duchy/County)
  - **Rivers** — ECS entity per river segment; components: `RiverId`, `CellIds(Vec<CellId>)`, `FlowRate(u16)`, `RiverType`; source: GeoJSON linestrings. Full geographic feature entity (not a cell flag)
  - **Trade routes** — Static edge ECS entities; components: `TradeRouteId`, `FromBurgId`, `ToBurgId`, `CellPath(Vec<CellId>)`, `RoadQuality(u8)`; inert in P1, cart pathfinding uses them in P5
  - **NPC garrison entities** — Azgaar's starting military units instantiate as garrison entities attached to their burg/state; world is militarily alive from tick 1. Stat sheets assigned (CHAR-01..03 applies). Population-sourced NPCs are lazy; military units are explicit.

- **D-03: Culture and religion as ECS components on cells and burgs.** Both `Culture(CultureId)` and `Religion(ReligionId)` are first-class ECS components, not cold DB-only data. Required in P1 because the Markovian name generator (CHAR-08/CHAR-10) must select phonetic dictionary by culture at entity instantiation time — a DB lookup per name would break tick-local determinism.

- **D-04: SVG is client-only, server skips SVG parsing.** Server derives faction borders purely from cell ownership in ECS. The SVG export is aesthetic-only — the Godot client (P2+) parses it to render parchment-style faction boundary lines. No server-side SVG parsing in P1 or ever. Clean separation: physics truth lives in ECS, display artifacts live in SVG.

- **D-05: Burg population is a component, not a spawned entity count.** Each burg entity carries `Population(u32)`. Individual NPC peasant entities do NOT spawn on first boot — they spawn lazily when a fief is built or a player issues a recruitment action. This keeps P1 entity composition controlled for the 1M benchmark.

### ECS + Determinism Discipline (locked from project research)

- **D-06: `flecs_ecs` (Flecs v4 Rust binding) over `bevy_ecs`.** Headless-cluster-ready, first-class relationships, no renderer coupling. Fallback trigger: if `flecs_ecs` build breaks for >48h after an upstream release, or if benchmark shows >5% regression vs `bevy_ecs` for the 1M tick test, switch to `bevy_ecs 0.17`. Document trigger criteria in the crate's `README`.

- **D-07: Determinism enforcement — whole-crate lint.** `#![deny(clippy::float_arithmetic)]` on the `server-sim` crate. `BTreeMap`/`IndexMap` everywhere iteration order matters (no `HashMap` on hot paths). `rand_chacha` + `fixed` crate for all hot-path math. All these are compile-time enforced, not convention.

- **D-08: Spatial stack ships as three complementary layers:**
  - `rstar` R-Tree — bounding-box queries, camera-frustum queries, RegionManifest queries (not point-only)
  - Flat-grid AoI hash — O(1) mobile entity AOI updates (players, NPCs, armies)
  - `kiddo 5.x` ImmutableKdTree — static castles, resources, burg positions (never moves; k-NN neighbor queries)
  - Roles are defined and benchmarked against brute-force reference in P1 (not deferred to P3's benchmark — P3 finalizes the **numbers**, P1 proves correct role assignments)

- **D-09: Entity-ID generation token schema designed in P1.** ECW two-phase handoff doesn't run until P7, but the token schema is FIXED here. Proposal (researcher/planner to finalize): `[shard_id: u16][generation: u16][seq: u32]` packed into a `u64`. `shard_id = 0` for single-node P1; generation counter prevents ghost/black-hole entities on handoff. Do NOT use UUID-only (no generation counter = no handoff safety). This is a hard architectural prerequisite.

- **D-10: Hot/warm/cold stratification target (per ROADMAP.md proposal).** Write explicit spec into PROJECT.md before P1 closes:
  - **Hot** (~50k entities): active combatants, player characters, online NPCs — fully loaded in ECS, mirrored in Redis, ticked every frame
  - **Warm** (~500k entities): sleeping garrisons, idle NPCs near active players — loaded in ECS on AOI interest, Redis-backed
  - **Cold** (millions): database-only entities (historical records, distant peasants, unvisited burgs) — PostgreSQL only, loaded on demand
  - These numbers DRIVE the 1M entity benchmark design (warm + cold inert entities = the bulk of 1M)

### Observability (OPS-02)

- **D-11: `tracing` + `tokio-console` for P1 observability.** Zero external containers required — purely Rust-native. Metrics exported: `archetype_count`, `entity_count_per_archetype`, `tick_time_us`, `import_entity_count_by_type`. Prometheus exporter wired as a feature flag but not required to pass P1 exit criteria. (Grafana containers deferred until P3 or P5 when the team grows.)

### Claude's Discretion

- **Rust workspace crate layout** — Not discussed. Researcher and planner have full latitude. Suggested starting point: `server-sim` crate (ECS kernel + import pipeline) + `shared-types` crate (entity IDs, world primitives, serialization types shared across future crates). Single `Cargo.toml` workspace from day one even if only 2 crates ship in P1.
- **Exact `rstar`/`kiddo` API surface** — Researcher to confirm current stable APIs (version pins in STACK.md are the starting reference).
- **Heightmap biome classification algorithm** — How PNG pixel values map to `BiomeType` enum. Standard gradient-band approach is fine; researcher to confirm Azgaar's exported scale.
- **Markovian name generator phoneme dictionary format** — CHAR-08/CHAR-10 requires culture-differentiated output. Researcher to propose dictionary storage format (static `.toml` files vs embedded `include_str!` vs DB rows).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Stack + Architecture choices
- `.planning/research/STACK.md` — Full crate selection rationale: `flecs_ecs`, `tokio`, `sqlx 0.8`, `fred 10.x`, `rstar`, `kiddo 5.x`, `voronoice`, `parry2d`, `quinn`, `crossbeam-queue`, `fixed`, `rand_chacha`, `usvg`, `gdext 0.5`
- `.planning/research/ARCHITECTURE.md` — ECW topology design, macro/tactical worker model, persistence tier diagram, spatial partitioning hierarchy (Section 3 critical for P1 spatial stack)

### Pitfalls relevant to P1
- `.planning/research/PITFALLS.md` — Read in full for P1. Top priorities:
  - **#1** (scope creep — Chronicles of Elyria) — P1 is the gate
  - **#2** ("millions" undefined) — hot/warm/cold spec closes this
  - **#3** (float determinism drift) — enforced by `#![deny(clippy::float_arithmetic)]`
  - **#4** (HashMap iteration order) — `BTreeMap`/`IndexMap` discipline
  - **#5** (archetype migration storm) — flat `archetype_count` dashboard catches it
  - **#6** (ECW ghost/black-hole entities, CATASTROPHIC) — D-09 entity-ID token schema prevents it

### Research synthesis
- `.planning/research/SUMMARY.md`
  - §5.1 — Determinism as whole-stack constraint (P1→forever)
  - §5.2 — Two-phase entity handoff prerequisites (must land in P1 schema)
  - §5.7 — Scalar 1:1 tensions and per-phase resolution schedule
  - §6.4 — Solo-feasibility tiers (P1–P2 vertical slice target)
  - §7 — Open design gaps (entity-ID tokens, hot/warm/cold counts, R-Tree+flat-grid roles, flecs_ecs fallback trigger)

### Project-level requirements
- `.planning/PROJECT.md` — Core Value, Active Requirements, Out of Scope, Key Decisions table
- `.planning/REQUIREMENTS.md` — Full 106-requirement list; P1 subset: INFRA-01, INFRA-02, INFRA-03, INFRA-04, INFRA-07, INFRA-08, WORLD-01..09, CHAR-01..03, CHAR-08..10, OPS-02
- `.planning/ROADMAP.md` — Phase 1 goal, success criteria 1-5, cross-cutting risk anchors, Scalar 1:1 tension resolutions

### Azgaar world source files (input assets)
- `Mapa/Eryndor Full 2026-05-27-16-31.json` — Full world JSON: burgs, factions, states, cultures, religions, trade routes, military units. Primary import source.
- `Mapa/Eryndor Cells 2026-05-27-16-31.geojson` — Voronoi cell polygons + cell metadata
- `Mapa/Eryndor Rivers 2026-05-27-16-31.geojson` — River linestrings (source for D-02 river entities)
- `Mapa/Eryndor 2026-05-27-16-31.png` — Heightmap PNG for biome/terrain classification per cell

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- None — this is a greenfield project. No existing Rust codebase to reuse.

### Established Patterns
- Azgaar coordinate normalization formula locked: `x_rel = x_burg / graphWidth`, `y_rel = y_burg / graphHeight` → deterministic [0,1] space → maps to 13,000 km via floating-origin transform in P3
- Voronoi-as-two-systems is a locked architectural split: Azgaar cell polygons = world geometry; centroid spatial-hashing into worker buckets = ECW load balancing (worker clustering schema-only in P1, implemented P7)

### Integration Points
- Azgaar JSON → `server-sim` import pipeline → ECS entity instantiation → R-Tree index
- ECS archetype layout feeds the 1M benchmark tick loop
- `Culture(CultureId)` component feeds the Markovian name generator (CHAR-08/CHAR-10)
- Entity-ID token schema feeds the P7 ECW two-phase handoff (schema frozen in P1, implementation P7)

</code_context>

<specifics>
## Specific Ideas

- **"Full semantic load"** — user's explicit framing. World must be politically, geographically, and culturally alive from first boot. Not geometry-only.
- **NPC garrisons from Azgaar military units** — Azgaar's starting armies are NOT discarded. They become NPC garrison entities. World is militarily alive from tick 1.
- **Lazy peasant spawn** — Population count stored as component; individual entities spawn on player interaction. This is the mechanism that keeps P1 entity count controlled for the 1M benchmark while still modeling full populations.
- **SVG is display-only** — explicit decision. Server NEVER parses SVG. Source of faction truth is always ECS cell ownership.
- **Trade routes as inert edges** — instantiated in P1, dormant until P5 logistics needs cart pathfinding. No simulation cost; just topology in the ECS.

</specifics>

<deferred>
## Deferred Ideas

- **SVG blob storage in MinIO + RegionManifest streaming** — mentioned during discussion. Better fit for P3 (streaming infrastructure). Server stores SVG blob; client fetches it via RegionManifest on zoom-in. Not needed for P1.
- **Religion simulation** — `Religion(ReligionId)` is an ECS component from P1 but religion-based contract mechanics (protection clauses, tithes) don't land until P6. Component is a placeholder in P1.
- **Prometheus + Grafana containerized stack** — deferred until team grows (P3 or P5). `tracing` + `tokio-console` sufficient for solo P1 development.
- **Cart pathfinding on trade routes** — trade routes are instantiated in P1 but cart simulation is P5. No pathfinding runs on them in P1.
- **Entity-ID handoff token full implementation** — schema locked in P1; actual two-phase handoff protocol implemented in P7 when ECW workers exist.

</deferred>

---

*Phase: 1-ecs-core-determinism-discipline*
*Context gathered: 2026-05-27*
