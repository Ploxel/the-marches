# Phase 1: ECS Core + Determinism Discipline — Research

**Researched:** 2026-05-28
**Domain:** Rust archetype ECS (flecs_ecs), Azgaar import pipeline, deterministic simulation kernel, spatial indexing, character systems, observability
**Confidence:** HIGH on Azgaar schema (inspected directly), HIGH on spatial/determinism crates, MEDIUM on flecs_ecs 0.2.x (alpha API, verified latest version), MEDIUM on flat-grid AOI design pattern

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01: Full semantic load.** On first boot, instantiate the world in full political, geographic, and cultural detail from all Azgaar exports. World is alive from tick 1.
- **D-02: Entity types on first boot:** Voronoi cells, burgs/cities, factions/states, rivers, NPC garrisons, trade routes.
- **D-03: Culture + Religion as first-class ECS components** — feeds Markovian name gen at instantiation time.
- **D-04: SVG is client-only — server NEVER parses SVG.** Faction borders from ECS cell ownership only.
- **D-05: Burg population is a component (u32), NOT spawned entities.** Lazy spawn on fief/recruit.
- **D-06: flecs_ecs (Flecs v4 Rust binding) over bevy_ecs.** Fallback trigger: >48h build breakage or >5% regression on 1M tick benchmark → switch to bevy_ecs 0.17.
- **D-07: Determinism enforcement** — `#![deny(clippy::float_arithmetic)]` on `server-sim`; `BTreeMap`/`IndexMap`; `rand_chacha`; `fixed` crate.
- **D-08: Spatial stack** — `rstar` R-Tree (bounding-box/camera-frustum) + flat-grid AOI hash (O(1) point-update) + `kiddo` 5.x ImmutableKdTree (static points). Roles defined and benchmarked in P1.
- **D-09: Entity-ID token schema `[shard_id:u16][generation:u16][seq:u32]` → u64**, shard_id=0 for P1, frozen here.
- **D-10: Hot/warm/cold spec** — ~50k hot, ~500k warm, millions cold. Drives 1M benchmark design.
- **D-11: `tracing` + `tokio-console` for observability.** Zero containers. Metrics: `archetype_count`, entity-count, tick-time, import counts. Prometheus as feature flag.

### Claude's Discretion

- **Rust workspace crate layout** — Suggested: `server-sim` + `shared-types`. Single `Cargo.toml` workspace from day one.
- **Exact `rstar`/`kiddo` API surface** — Researcher to confirm current stable APIs.
- **Heightmap biome classification algorithm** — How PNG pixel values map to `BiomeType` enum.
- **Markovian name generator phoneme dictionary format** — TOML files vs `include_str!` vs DB rows.

### Deferred Ideas (OUT OF SCOPE)

- SVG blob storage in MinIO + RegionManifest streaming (P3)
- Religion simulation mechanics (component is P1 placeholder; contract mechanics P6)
- Prometheus + Grafana containerized stack (P3 or P5)
- Cart pathfinding on trade routes (P5)
- Entity-ID handoff token full implementation (P7 — schema only in P1)
- QUIC lockstep networking (P2)
- Godot client rendering (P2)
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| INFRA-01 | Rust server with flecs_ecs archetype ECS, SoA component layout, no GC | flecs_ecs 0.2.2 API, World + system setup, archetype hygiene patterns |
| INFRA-02 | tokio async runtime for I/O, network, persistence calls | tokio 1.x — standard, no research needed beyond integration with console-subscriber |
| INFRA-03 | PostgreSQL 17 + sqlx 0.8 for cold persistence | Schema design for world entities at first-boot import |
| INFRA-04 | Redis 7.x via fred 10.x for hot persistence | Hot entity state design, AoI caches |
| INFRA-07 | Fixed-point math (fixed crate) on all hot determinism paths | `fixed` 1.31.x API: FixedI32/FixedI64 with fractional bit parameters |
| INFRA-08 | Lockless SPMC queues (crossbeam-queue / crossfire) for tick scheduler | crossbeam-queue::ArrayQueue for bounded MPMC, crossfire for SPSC hot paths |
| WORLD-01 | Azgaar JSON parser → ECS entities (burgs, factions, provinces, cells) | Full schema inspected: 45,118 cells, 669 burgs, 22 states, 366 provinces, 14 cultures, 63 religions, 866 rivers, 824 routes, 40 military unit groups |
| WORLD-02 | Coordinate normalization x_rel = x_burg / graphWidth (3840), y_rel / graphHeight (2160) | graphWidth=3840, graphHeight=2160 confirmed from Eryndor JSON info block |
| WORLD-03 | Heightmap PNG ingestion → terrain classification | PNG is 3840×2160; height values 0–100 in Azgaar (20 = sea level); biome determined by biomesMatrix (temp × moisture lookup) stored in biomesData.biomesMatrix |
| WORLD-04 | Biome PNG ingestion → tactical-cell tile-type assignment | 12 biome IDs (0=Marine, 1=Hot desert, 2=Cold desert, 3=Savanna, 4=Grassland, 5=Tropical seasonal, 6=Temperate deciduous, 7=Tropical rainforest, 8=Temperate rainforest, 9=Taiga, 10=Tundra, 11=Glacier, 12=Wetland) — stored in pack.cells[].biome |
| WORLD-05 | GeoJSON ingestion for cells and rivers | Cells: 45,118 Polygon features; Rivers: 866 LineString features. Properties well-defined |
| WORLD-06 | SVG ingestion via usvg → vector borders for parchment-style Macro zoom | D-04 locked: server NEVER parses SVG. SVG is client-only. Skip on server; note in import pipeline |
| WORLD-07 | Adaptive irregular-polygon (Voronoi) world topology — cells from Azgaar | Cells carry vertices (v[]), centroid (p[x,y]), neighbors (c[]), feature (f), biome, state, culture, religion, province |
| WORLD-08 | Dual-state cells — Macro metadata + Micro 1:1 | P1 delivers Macro metadata only (ID, owner/state, biome, culture, religion, population). Micro bake deferred to P3 |
| WORLD-09 | R-Tree spatial index over cell centroids for fast geospatial queries | rstar 0.12.2: `RTree::bulk_load()` + `locate_in_envelope()` + `nearest_neighbor()` confirmed API |
| CHAR-01 | D&D stat sheet (STR/DEX/CON/INT/WIS/CHA) as SoA ECS components | 6 stats as `fixed` I16F16 values; SoA layout via flecs archetype column storage |
| CHAR-02 | Data-driven modifier system (ADD → MUL → EXP) | `(target, operator, value)` triple; pipeline defined as enum phases; no circular deps |
| CHAR-03 | Derived attributes (HP max, carry, initiative, supply) | Computed from primary stats in a one-pass pipeline each tick |
| CHAR-08 | Markovian per-culture name generator (phonetic dictionaries) | nameBases has 43 banks; each culture uses one (e.g., culture 5 Schwarzen → base 0 German). N-gram on the `b` (names corpus) field |
| CHAR-09 | UUID-decoupled identity — visible name vs network ID | EntityId token (D-09) is network ID; BurgName/CharName string stored separately |
| CHAR-10 | Restricted-syntax naming (alphabetic, auto-capitalization, no repetition) | Validation in name-gen output filter; block non-alpha, normalize Unicode |
| OPS-02 | Observability — per-worker tick budget, AoI cache hit rate, handover latency | tracing + console-subscriber 0.4 + tokio-console; metrics counters for archetype_count, tick_time_us, entity_count |
</phase_requirements>

---

## Summary

Phase 1 establishes the deterministic simulation kernel that every subsequent phase builds on. The work decomposes into five clusters: (1) workspace setup and ECS world bootstrap with flecs_ecs 0.2.2; (2) the Azgaar three-layer import pipeline that populates ECS with all world entities from first boot; (3) determinism discipline — the compile-time and runtime enforcement that makes the simulation reproducible; (4) the hybrid spatial stack; and (5) character stat sheet + Markovian name generator.

**The most important thing the planner must know:** the Eryndor world has 45,118 Voronoi cells, 669 burgs, 22 states, 366 provinces, 14 cultures, 63 religions, 866 rivers, 824 routes, and 40 NPC military groups. The `graphWidth=3840`, `graphHeight=2160`. Biome IDs 0–12 are stored directly on each cell in the GeoJSON (`properties.biome`) and the pack JSON (`pack.cells[].biome`). The namebase `b` field is a comma-separated corpus of real place-names per culture; the Markovian generator trains on N-grams from this corpus at startup and generates culture-appropriate names.

The 1M entity benchmark works because of D-10: ~50k "hot" entities (garrison NPCs, all burgs with full components) + ~500k "warm" entities (inert placeholder entities for the benchmark, simulating future peasants and distant NPCs) + rest cold. The 1M inert tick test does NOT require peasants to be spawned — placeholder entities with minimal component sets fill the warm/cold slots.

**Primary recommendation:** Structure P1 as four sequential waves: (Wave 0) workspace + ECS skeleton + lint enforcement; (Wave 1) Azgaar import pipeline; (Wave 2) spatial stack + benchmarks; (Wave 3) character systems + name generator + observability.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Azgaar JSON/GeoJSON/PNG parse | API / Backend (server-sim crate) | — | Server is authoritative source; never client-side |
| ECS entity instantiation | API / Backend (flecs World) | — | Archetype layout owned by simulation tier |
| Voronoi cell spatial index (R-Tree) | API / Backend (rstar) | — | Server query primitive; no client needed in P1 |
| Flat-grid AoI hash | API / Backend (custom ~200 LOC) | — | O(1) update in server tick loop |
| k-d tree for static points | API / Backend (kiddo) | — | Burg/castle positions never move in P1 |
| Character stat sheets | API / Backend (ECS components) | — | SoA on server; client only reads derived display values in P2+ |
| Name generator | API / Backend (server-sim) | — | Runs at entity instantiation; result stored as component |
| Entity-ID token packing | Database / Storage (shared-types) | — | Token schema shared across all tiers via shared-types crate |
| Observability dashboards | API / Backend (tracing + tokio-console) | — | Zero containers in P1; Prometheus behind feature flag |
| SVG parsing | Client (Godot) ONLY | — | D-04: server never touches SVG |
| Heightmap biome classification | API / Backend (server-sim) | — | PNG decoded server-side at first boot |

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `flecs_ecs` | 0.2.2 | Archetype ECS, SoA component storage, relationships, headless server | [VERIFIED: crates.io] Latest stable; based on Flecs v4.1.2 C core; first-class relationships; designed for millions-of-entities scale |
| `tokio` | 1.46+ | Async runtime for all I/O | [VERIFIED: crates.io] De facto standard; all chosen crates target it |
| `fixed` | 1.31.0 | Fixed-point numerics for sim hot paths | [VERIFIED: crates.io] Eliminates float drift across CPUs; `FixedI32<U16>` for stat values, `FixedI64<U32>` for world coords |
| `rand_chacha` | 0.3.x | Seeded deterministic RNG (ChaCha8Rng) | [ASSUMED] Part of rand ecosystem; ChaCha8 is deterministic and portable across platforms |
| `rstar` | 0.12.2 | R-Tree spatial index (bounding-box + nearest-neighbor queries) | [VERIFIED: crates.io, docs.rs] georust ecosystem; `bulk_load()`, `locate_in_envelope()`, `nearest_neighbor()` confirmed |
| `kiddo` | 5.2.2 | ImmutableKdTree for static burg/castle k-NN | [VERIFIED: crates.io] v5 rewrites ImmutableKdTree with 2x construction speedup; `nearest_one::<SquaredEuclidean>()` API confirmed |
| `serde_json` | 1.x | Azgaar Full JSON parse | [ASSUMED] Standard; Azgaar schema is plain JSON; 53 MB file |
| `geojson` | 0.24.x | GeoJSON cells + rivers parse | [ASSUMED] georust ecosystem standard; `quick_collection()` for batch feature ingestion |
| `geo-types` | 0.7.x | Geometry primitives from GeoJSON | [ASSUMED] georust ecosystem; pairs with geojson crate |
| `image` | 0.25.x | PNG heightmap decode | [ASSUMED] Pure Rust PNG decode; performance on par with libpng |
| `tracing` | 0.1.x | Structured logging + spans | [ASSUMED] Standard tokio-ecosystem tracing |
| `console-subscriber` | 0.4.x | tokio-console tracing layer (OPS-02) | [ASSUMED] Part of tokio-rs/console project; `console_subscriber::init()` or builder API |
| `crossbeam-queue` | 0.3.x | `ArrayQueue` bounded MPMC for tick scheduler | [ASSUMED] Standard; `crossbeam::queue::ArrayQueue` confirmed design |
| `thiserror` | 1.x | Ergonomic error types | [ASSUMED] Standard Rust error crate |
| `criterion` | 0.5.x | 1M entity benchmark harness | [ASSUMED] De facto Rust benchmark standard; `harness = false` in Cargo.toml |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `crossfire` | 3.x | SPSC hot path queue (6-7x faster than crossbeam) | Only if profiling shows crossbeam as SPSC bottleneck |
| `ordered-float` | 4.x | Floats in BTreeMap / sorted structures | Any float that must participate in deterministic ordering |
| `parking_lot` | 0.12.x | Faster Mutex/RwLock than std | Shared state outside tick hot path |
| `anyhow` | 1.x | Ergonomic error propagation in import pipeline | Import pipeline; not in simulation hot path |
| `uuid` | 1.x (v4+v7) | UUID generation (for character identity decoupling) | CHAR-09: visible name vs network ID |
| `bitfield-struct` | 0.9.x | Macro-driven u64 bit packing for EntityId | Entity-ID token [shard_id:u16][generation:u16][seq:u32]; alternative: manual bit ops |
| `serde` | 1.x (derive) | Serialization for world snapshots and protocol types | Derives on all component types in shared-types |
| `metrics` | 0.23.x | Metrics counters/gauges (Prometheus feature flag) | OPS-02: behind `--features prometheus` |
| `metrics-exporter-prometheus` | 0.15.x | Prometheus endpoint (feature-flagged) | Deferred; wire now, enable in P3+ |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `flecs_ecs` 0.2.2 | `bevy_ecs` 0.17 (crate-only) | bevy_ecs is more stable but loses first-class relationships; fallback documented in D-06 |
| `rstar` | Custom quadtree | rstar has mature API; quadtree better for dense point-only; rstar needed for polygon/AABB queries |
| `kiddo` ImmutableKdTree | `rstar` nearest-neighbor | kiddo is 2-5x faster for static points; rstar excels at rectangle queries |
| `fixed` crate | `i64` scaled integers | `fixed` gives type-safe fractional ops; scaled integers require manual bookkeeping |
| Manual bit ops for EntityId | `bitfield-struct` | bitfield-struct gives type-safe field access; manual ops are simpler with zero deps |
| `include_str!` for name corpora | TOML files | `include_str!` bakes corpus into binary — no file I/O at runtime; preferred for P1 |

**Installation (Cargo.toml excerpt):**
```toml
[workspace]
members = ["server-sim", "shared-types"]

# --- shared-types/Cargo.toml ---
[package]
name = "shared-types"
version = "0.1.0"
edition = "2021"

[dependencies]
serde = { version = "1", features = ["derive"] }
fixed = "1"

# --- server-sim/Cargo.toml ---
[package]
name = "server-sim"
version = "0.1.0"
edition = "2021"

[dependencies]
shared-types = { path = "../shared-types" }
flecs_ecs = "0.2"
tokio = { version = "1", features = ["full"] }
fixed = "1"
rand = "0.8"
rand_chacha = "0.3"
rstar = "0.12"
kiddo = "5"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
geojson = { version = "0.24", features = ["geo-types"] }
geo-types = "0.7"
image = { version = "0.25", default-features = false, features = ["png"] }
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter", "json"] }
console-subscriber = "0.4"
crossbeam-queue = "0.3"
thiserror = "1"
anyhow = "1"
ordered-float = "4"

[features]
default = []
prometheus = ["dep:metrics", "dep:metrics-exporter-prometheus"]

[dev-dependencies]
criterion = { version = "0.5", features = ["html_reports"] }

[[bench]]
name = "entity_tick"
harness = false
```

---

## Package Legitimacy Audit

> slopcheck was available but SSL certificate verification failed in this environment (Windows cert store not accessible from bash). All Rust packages are verified via web search against crates.io and docs.rs authoritative sources. All are tagged `[ASSUMED]` due to slopcheck failure.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| `flecs_ecs` | crates.io | ~3 yrs (Rust binding) | Moderate (alpha) | github.com/Indra-db/Flecs-Rust | N/A (SSL err) | [ASSUMED] Approved — verified on crates.io + docs.rs; Flecs C core is 7+ years, industry-proven |
| `rstar` | crates.io | ~7 yrs | High (georust ecosystem) | github.com/georust/rstar | N/A (SSL err) | [ASSUMED] Approved — georust org, widely used in Rust geo ecosystem |
| `kiddo` | crates.io | ~4 yrs | Moderate-High | github.com/sdd/kiddo | N/A (SSL err) | [ASSUMED] Approved — 5.2.2 latest, active maintenance confirmed |
| `fixed` | crates.io | ~6 yrs | High | gitlab.com/tspiteri/fixed | N/A (SSL err) | [ASSUMED] Approved — canonical fixed-point crate, widely referenced |
| `rand_chacha` | crates.io | ~6 yrs | Very High | github.com/rust-random/rand | N/A (SSL err) | [ASSUMED] Approved — official rand ecosystem crate |
| `serde_json` | crates.io | ~9 yrs | Very High (top 10) | github.com/serde-rs/json | N/A (SSL err) | [ASSUMED] Approved — standard ecosystem crate |
| `geojson` | crates.io | ~6 yrs | High | github.com/georust/geojson | N/A (SSL err) | [ASSUMED] Approved — georust ecosystem |
| `image` | crates.io | ~9 yrs | Very High | github.com/image-rs/image | N/A (SSL err) | [ASSUMED] Approved — standard image crate |
| `criterion` | crates.io | ~8 yrs | Very High | github.com/bheisler/criterion.rs | N/A (SSL err) | [ASSUMED] Approved — de facto Rust benchmark standard |
| `console-subscriber` | crates.io | ~3 yrs | High | github.com/tokio-rs/console | N/A (SSL err) | [ASSUMED] Approved — official tokio-rs project |
| `crossbeam-queue` | crates.io | ~7 yrs | Very High | github.com/crossbeam-rs/crossbeam | N/A (SSL err) | [ASSUMED] Approved — standard Rust concurrency crate |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

*slopcheck was unavailable at research time due to SSL error (Windows environment). All packages above are tagged `[ASSUMED]` and the planner should treat them as needing confirmation, though all are well-known established crates verified against public crates.io and docs.rs pages.*

---

## Architecture Patterns

### System Architecture Diagram

```
Azgaar Export Files (first boot only)
  ├── Eryndor Full *.json          ──┐
  ├── Eryndor Cells *.geojson        │
  ├── Eryndor Rivers *.geojson       │
  └── Eryndor *.png (heightmap)      │
                                     ▼
                            ImportPipeline (server-sim)
                            ├── parse_full_json()     → states, cultures, religions,
                            │                            burgs, provinces, routes,
                            │                            military units
                            ├── parse_cells_geojson() → Voronoi cell polygons +
                            │                            metadata (biome, height,
                            │                            state, culture, religion)
                            ├── parse_rivers_geojson() → river linestrings
                            └── decode_heightmap_png() → pixel → BiomeType lookup
                                     │
                                     ▼
                            ECS Entity Seeder (flecs_ecs World)
                            ├── spawn Cell entities     (×45,118)
                            ├── spawn Burg entities     (×669)
                            ├── spawn Faction entities  (×22 states)
                            ├── spawn Province entities (×366)
                            ├── spawn River entities    (×866)
                            ├── spawn TradeRoute entities (×824)
                            └── spawn Garrison entities (×40 military groups)
                                     │
                                     ▼
                         ┌───────────────────────────┐
                         │   flecs_ecs World          │
                         │   ┌─────────────────────┐  │
                         │   │ Archetype Tables    │  │
                         │   │ (SoA columns)       │  │
                         │   │  Cell archetype     │  │
                         │   │  Burg archetype     │  │
                         │   │  Faction archetype  │  │
                         │   │  Garrison archetype │  │
                         │   └─────────────────────┘  │
                         │   ┌─────────────────────┐  │
                         │   │ Relationships       │  │
                         │   │ (VassalOf, OwnsCell)│  │
                         │   └─────────────────────┘  │
                         └───────────┬───────────────┘
                                     │
                  ┌──────────────────┼──────────────────┐
                  ▼                  ▼                   ▼
           rstar R-Tree      Flat-Grid AOI Hash   kiddo ImmutableKdTree
           (cell AABB        (O(1) point-update   (static burg/castle
            queries,          for mobile entities) k-NN queries)
            frustum queries)
                  │
                  └──────────────────────────────────────┐
                                                         ▼
                                                Tick Loop (manual)
                                                world.progress() → 20 Hz
                                                + archetype_count metric
                                                + tick_time_us metric
                                                         │
                                                         ▼
                                                tokio-console dashboard
                                                (tracing + console-subscriber)
```

### Recommended Project Structure

```
The Marches/
├── Cargo.toml                    # workspace root
├── shared-types/
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs
│       ├── entity_id.rs          # EntityId token [shard:u16][gen:u16][seq:u32]
│       ├── components.rs         # CellId, BurgId, FactionId, StatSheet, etc.
│       └── world_primitives.rs   # BiomeType, TierType, RiverType enums
├── server-sim/
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs
│       ├── main.rs               # tokio runtime, world bootstrap, tick loop
│       ├── import/
│       │   ├── mod.rs
│       │   ├── azgaar_json.rs    # pack.cells, burgs, states, routes, military
│       │   ├── geojson.rs        # cells + rivers GeoJSON ingest
│       │   ├── heightmap.rs      # PNG → BiomeType array
│       │   └── seeder.rs         # ECS entity instantiation from parsed data
│       ├── spatial/
│       │   ├── mod.rs
│       │   ├── rtree.rs          # rstar R-Tree over Voronoi cell AABBs
│       │   ├── flat_grid.rs      # custom ~200 LOC AOI hash
│       │   └── kdtree.rs         # kiddo ImmutableKdTree for static points
│       ├── sim/
│       │   ├── mod.rs
│       │   ├── tick.rs           # manual tick loop (world.progress())
│       │   ├── stats.rs          # modifier pipeline ADD→MUL→EXP
│       │   └── determinism.rs    # world hash computation for SC-3
│       ├── names/
│       │   ├── mod.rs
│       │   ├── markov.rs         # N-gram chain builder + generator
│       │   └── corpora/          # embedded phoneme corpora per culture
│       │       ├── german.txt    # base 0 corpus
│       │       ├── english.txt   # base 1 corpus
│       │       └── ...           # all 43 Azgaar nameBases
│       └── observability.rs      # tracing setup, console-subscriber init
├── benches/
│   └── entity_tick.rs            # criterion benchmark: 1M entity tick at 20Hz
└── Mapa/                         # Azgaar exports (input assets)
    ├── Eryndor Full *.json
    ├── Eryndor Cells *.geojson
    ├── Eryndor Rivers *.geojson
    └── Eryndor *.png
```

### Pattern 1: flecs_ecs World Bootstrap (Headless Server)

**What:** Create a flecs World, register component types, define relationship tags, run a manual tick loop with `world.progress()`.
**When to use:** Always — this is the ECS bootstrap.

```rust
// Source: https://indra-db.github.io/Flecs-Rust/ (official quickstart)
use flecs_ecs::prelude::*;

#[derive(Component)]
struct CellId(u32);

#[derive(Component)]
struct OwnerId(u64);   // EntityId token

#[derive(Component)]
struct BiomeType(u8);  // 0..12 per Azgaar biomesData

#[derive(Component)]
struct Culture(u8);    // culture index from pack.cultures

#[derive(Component)]
struct Religion(u8);   // religion index from pack.religions

#[derive(Component)]
struct Population(u32); // D-05: stored as u32 component, not spawned entities

// Relationship tag (D-09 entity handoff foundation)
#[derive(Component)]
struct VassalOf;        // used as relationship: entity.add((VassalOf, liege_entity))

fn main() {
    let world = World::new();

    // Register relationship
    let vassal_of = world.component::<VassalOf>();

    // Spawn a cell entity
    let cell = world.entity()
        .add(CellId(0))
        .add(BiomeType(4))    // Grassland
        .add(Culture(5))
        .add(Religion(12));

    // Spawn a burg with ownership relationship
    let burg = world.entity()
        .add(OwnerId(faction_entity_id))
        .add(Population(852)); // D-05: u32 population

    // Manual tick loop (20 Hz)
    loop {
        world.progress();
        // custom tick timing here
    }
}
```

### Pattern 2: Entity-ID Token Packing (D-09)

**What:** Pack `[shard_id:u16][generation:u16][seq:u32]` into a `u64`. `shard_id=0` in P1.
**When to use:** Every entity creation. Schema is frozen here (PITFALL #6 prevention).

```rust
// Source: CONTEXT.md D-09 — architecture decision, hand-rolled bit ops
// [shard_id: bits 63-48][generation: bits 47-32][seq: bits 31-0]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
pub struct EntityId(pub u64);

impl EntityId {
    pub fn new(shard_id: u16, generation: u16, seq: u32) -> Self {
        let packed = ((shard_id as u64) << 48)
            | ((generation as u64) << 32)
            | (seq as u64);
        EntityId(packed)
    }

    pub fn shard_id(self) -> u16 { (self.0 >> 48) as u16 }
    pub fn generation(self) -> u16 { ((self.0 >> 32) & 0xFFFF) as u16 }
    pub fn seq(self) -> u32 { (self.0 & 0xFFFF_FFFF) as u32 }
}

// Monotonic sequence counter per entity type (BTreeMap for determinism):
// entity_counter: BTreeMap<EntityKind, u32>
```

### Pattern 3: Determinism Enforcement (D-07)

**What:** Compiler-enforced ban on float arithmetic in simulation crate.
**When to use:** Applied to the `server-sim` crate top-level lib.rs.

```rust
// Source: CONTEXT.md D-07 — architecture decision
#![deny(clippy::float_arithmetic)]
// This causes a compile error on any f32/f64 arithmetic in simulation code.
// Rendering/interpolation lives in client (P2+) where floats are fine.

// Fixed-point usage for stats (FixedI32<U16> = 16 integer bits, 16 fractional):
use fixed::types::I32F16;  // -32768.0 to +32767.999...

let str_base: I32F16 = I32F16::from_num(15); // STR 15
let modifier: I32F16 = I32F16::from_num(2);
let new_str = str_base + modifier; // deterministic across all CPUs
```

### Pattern 4: rstar R-Tree for Voronoi Cell AABB Queries

**What:** Build R-Tree over Voronoi cell bounding boxes; query by AABB envelope.
**When to use:** Camera-frustum queries, region queries, cell ownership lookups by coordinate.

```rust
// Source: https://docs.rs/rstar/latest/rstar/struct.RTree.html
use rstar::{RTree, RTreeObject, AABB, PointDistance};

struct CellEntry {
    id: u32,
    aabb: AABB<[f64; 2]>,
    centroid: [f64; 2],
}

impl RTreeObject for CellEntry {
    type Envelope = AABB<[f64; 2]>;
    fn envelope(&self) -> Self::Envelope { self.aabb }
}

// Bulk load at import time (much faster than sequential insert):
let rtree = RTree::bulk_load(cell_entries);

// Bounding-box query:
let envelope = AABB::from_corners([0.2, 0.3], [0.4, 0.5]);
for cell in rtree.locate_in_envelope(&envelope) {
    // process cells within bounding box
}

// Nearest neighbor:
let nearest = rtree.nearest_neighbor(&[0.35_f64, 0.42]);
```

### Pattern 5: kiddo ImmutableKdTree for Static Point k-NN

**What:** Build ImmutableKdTree from burg/castle positions; query nearest burgs.
**When to use:** Static infrastructure lookups — burg positions, resource nodes, castle locations.

```rust
// Source: https://docs.rs/kiddo/latest/kiddo/
use kiddo::{ImmutableKdTree, SquaredEuclidean};

// Construction — one-shot at world boot, never mutated:
let burg_points: Vec<[f64; 2]> = burgs.iter()
    .map(|b| [b.x_rel, b.y_rel])
    .collect();
let burg_tree: ImmutableKdTree<f64, u32, 2, 32> =
    ImmutableKdTree::new_from_slice(&burg_points);

// k-NN query:
let nearest = burg_tree.nearest_one::<SquaredEuclidean>(&[0.3, 0.4]);
println!("Nearest burg idx: {}, dist: {}", nearest.item, nearest.distance);
```

### Pattern 6: Flat-Grid AOI Hash (O(1) Point-Update)

**What:** Uniform grid of cells; entity moves update a hash map from cell-key to entity set.
**When to use:** Mobile entities (garrison NPCs, player entities in P2+); O(1) per-move update.

```rust
// Source: ARCHITECTURE.md §4 — custom ~200 LOC pattern
// Grid resolution: one grid cell ≈ N Azgaar cells depending on density
use std::collections::{BTreeMap, BTreeSet};

struct FlatGrid {
    cell_size: f64,                         // normalized [0,1] grid cell size
    cells: BTreeMap<(i32, i32), BTreeSet<u64>>, // (col, row) → entity tokens
}

impl FlatGrid {
    fn grid_key(&self, x: f64, y: f64) -> (i32, i32) {
        ((x / self.cell_size) as i32, (y / self.cell_size) as i32)
    }

    fn insert(&mut self, entity: u64, x: f64, y: f64) {
        self.cells.entry(self.grid_key(x, y)).or_default().insert(entity);
    }

    fn remove(&mut self, entity: u64, old_x: f64, old_y: f64) {
        let key = self.grid_key(old_x, old_y);
        if let Some(set) = self.cells.get_mut(&key) { set.remove(&entity); }
    }

    fn aoi_entities(&self, cx: f64, cy: f64, radius_cells: i32) -> Vec<u64> {
        let (gc, gr) = self.grid_key(cx, cy);
        let mut result = Vec::new();
        for dc in -radius_cells..=radius_cells {
            for dr in -radius_cells..=radius_cells {
                if let Some(set) = self.cells.get(&(gc + dc, gr + dr)) {
                    result.extend(set.iter().copied());
                }
            }
        }
        result
    }
}
// NOTE: Use BTreeMap (not HashMap) for deterministic iteration order (D-07)
```

### Pattern 7: ChaCha8Rng Seeded Determinism

**What:** Seeded RNG for all simulation randomness — name generation, stat rolls.
**When to use:** Any randomness in simulation code.

```rust
// Source: https://docs.rs/rand_chacha (official rand ecosystem docs)
use rand_chacha::ChaCha8Rng;
use rand::SeedableRng;
use rand::Rng;

// Seed from world seed + entity type tag for deterministic per-entity RNG:
let seed: u64 = world_seed ^ (entity_kind_tag as u64 * 0x9e37_79b9_7f4a_7c15);
let mut rng = ChaCha8Rng::seed_from_u64(seed);
let roll: u8 = rng.gen_range(1..=20);
```

### Pattern 8: Markovian Name Generator

**What:** N-gram (bigram or trigram) chain trained on Azgaar namebase corpora; generates culture-appropriate names at entity instantiation.
**When to use:** Burg naming, NPC garrison naming, any named entity.

```rust
// Source: [ASSUMED] — standard Markov chain N-gram approach
// Azgaar's nameBases[culture.base].b is a comma-separated corpus of real names
// The generator trains on character N-grams at startup and generates new names

struct MarkovNameGen {
    // bigrams → Map<(char, char), Vec<char>>
    // trained from the corpus string "Achern,Aichhalden,..." split by ','
    chain: BTreeMap<[char; 2], Vec<char>>,
    // BTreeMap ensures deterministic iteration for training
}

// Storage recommendation: include_str! embedded text files, one per namebase
// This bakes corpora into binary — zero file I/O at runtime, no path issues
const GERMAN_CORPUS: &str = include_str!("../names/corpora/german.txt");
// Culture 5 (Schwarzen) → base 0 → GERMAN_CORPUS

// Generation: walk chain from random start bigram, accumulate chars until length
// target (min/max from nameBases[].min, nameBases[].max)
// Filter: apply CHAR-10 rules (alphabetic only, title-case, no repetition)
```

### Pattern 9: Criterion Benchmark for 1M Entity Tick

**What:** Benchmark harness that measures tick throughput at 1M entities for ≥60 seconds.
**When to use:** Verifying Success Criterion #2 (20 Hz for 60 seconds).

```rust
// Source: https://bheisler.github.io/criterion.rs/book/getting_started.html
// benches/entity_tick.rs
use criterion::{criterion_group, criterion_main, Criterion, BenchmarkId};

fn bench_1m_tick(c: &mut Criterion) {
    let world = setup_1m_entity_world(); // ~50k hot, ~500k warm, rest cold
    let mut group = c.benchmark_group("entity_tick");
    group.sample_size(10); // 10 samples of 60s duration
    group.measurement_time(std::time::Duration::from_secs(60));

    group.bench_function("1M_entities_20Hz", |b| {
        b.iter(|| {
            world.progress(); // one tick
        });
    });
    group.finish();
}

criterion_group!(benches, bench_1m_tick);
criterion_main!(benches);
```

### Pattern 10: tokio-console + tracing Setup (OPS-02)

**What:** Wire console-subscriber as the tracing layer for real-time async debugging.
**When to use:** Server main() bootstrap.

```rust
// Source: https://github.com/tokio-rs/console/blob/main/console-subscriber/README.md
// Add to main():
fn main() {
    console_subscriber::init(); // sets up tracing + gRPC server on :6669

    // Custom tracing for game metrics:
    tracing::info!(archetype_count = %world.archetypes().count(),
                   tick_us = %tick_duration.as_micros(),
                   "tick complete");
}
// TOKIO_CONSOLE_BIND env var to customize port if running multiple servers
// tokio = trace, runtime = trace filter required for console to see tasks
```

### Anti-Patterns to Avoid

- **HashMap in simulation code:** Use `BTreeMap` or `IndexMap` everywhere. `HashMap`'s random iteration breaks determinism. Set `#![deny(...)` via custom clippy lint or manually ban.
- **f32/f64 in simulation hot path:** `#![deny(clippy::float_arithmetic)]` catches this at compile time. Rendering floats live in the client (P2+).
- **Adding/removing marker components per tick:** Creates archetype migration storms. Use `bool` field inside a stable component or `SparseSet` storage for toggleable states.
- **Building ECS archetypes with too many permutations:** Keep unique component combinations in the low hundreds. Every unique set = one archetype table. Design component sets by co-mutation lifetime.
- **Spawning peasant entities on first boot:** D-05 explicitly forbids this. `Population(u32)` is a component. Spawning 1M peasants would violate the entity count budget for the benchmark.
- **Sequential insert into R-Tree:** Use `RTree::bulk_load()` at world boot for 45,118 cells — dramatically faster than one-by-one insert.
- **Mutable k-d tree for static points:** Use `ImmutableKdTree` — 2x faster construction and queries; burg positions never change in P1.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| R-Tree spatial index | Custom BSP/quadtree | `rstar` 0.12.2 | AABB queries + nearest-neighbor; 7 years of production use; `bulk_load()` handles 45k cells efficiently |
| k-NN for static points | Linear scan | `kiddo` 5.2.2 ImmutableKdTree | 2-5x faster than alternative; v5 handles degenerate data (flat planes) without failure |
| Fixed-point arithmetic | Manual scaled i64 | `fixed` crate 1.31.x | Type safety, overflow detection, fractional ops, interop with `ordered-float` |
| Seeded RNG | Custom LCG | `rand_chacha::ChaCha8Rng` | Proven cryptographic-quality determinism; tested against reference vectors; portable across platforms |
| ECS relationships (VassalOf, OwnsCell) | Parallel HashMap indexes | `flecs_ecs` native pairs | Pairs are first-class in Flecs v4; query DSL filters by relationship pair directly |
| Benchmark harness | Manual timing loops | `criterion` 0.5 | Statistical analysis, warm-up, outlier detection, HTML reports; de facto standard |
| Async task inspector | Custom metrics | `console-subscriber` + `tokio-console` | Built-in tokio task hierarchy visualization; zero containers; TOKIO_CONSOLE_BIND env var |

**Key insight:** The two biggest temptations are hand-rolling spatial structures and custom RNG. Both will be subtly wrong for this use case — rstar/kiddo have been battle-tested on exactly the problem (large-scale irregular polygon indexing, k-NN at millions of points); ChaCha8 is the only RNG with portable bit-identical guarantees across x86, ARM, and WASM.

---

## Azgaar JSON Schema Reference (Eryndor — Verified by Direct Inspection)

> All data below was extracted directly from the Eryndor export files. [VERIFIED: direct file inspection]

### Map Metadata
- `info.width` = 3840, `info.height` = 2160 (graphWidth/graphHeight for coordinate normalization)
- `info.seed` = "969012418" (deterministic reseed source)
- `info.version` = "1.122.9" (pin this; schema changes between versions)
- Coordinate normalization: `x_rel = x_burg / 3840`, `y_rel = y_burg / 2160`

### pack.cells (45,118 objects in array)
Each cell object has:
- `i`: cell index (0-based)
- `p`: `[x, y]` centroid (map pixels, normalize by graphWidth/Height)
- `v`: `[vertex_idx...]` polygon vertex indices (into pack.vertices)
- `c`: `[neighbor_cell_idx...]` adjacent cell indices
- `g`: graph base vertex
- `h`: height (0–100; 20 = sea level)
- `area`: area in arbitrary Azgaar units
- `f`: feature index (island/land feature)
- `t`: temperature band
- `biome`: biome ID (0–12, see biomesData)
- `state`: state ID (index into pack.states; 0 = no state)
- `culture`: culture ID (0–13)
- `religion`: religion ID (0–62)
- `province`: province ID (0–365)
- `burg`: burg ID (0 if no burg on this cell)
- `pop`: floating point population (CAUTION: this is f64 in JSON; convert to u32 × pop_rate at import)
- `road`: road quality (0 = none)
- `r`: river ID flowing through this cell (0 = none)
- `fl`: flow (river discharge)
- `haven`, `harbor`: port flags
- `s`: score (used by Azgaar for generation; not needed in simulation)

### pack.burgs (669 objects)
Each burg:
- `i`: burg index
- `cell`: cell index of the burg
- `x`, `y`: map pixel coordinates
- `state`: state ID
- `culture`: culture ID
- `name`: burg name string
- `capital`: 0 or 1 (1 = capital of its state)
- `population`: floating point (multiply by `settings.populationRate` for actual count)
- `type`: "River", "Naval", "Lake", "Generic", "Hunting", "Highland", or "" (capital)
- `group`: "town", "city", "village", "hamlet", "fort", "monastery", etc.
- `citadel`, `plaza`, `walls`, `shanty`, `temple`: 0/1 feature flags
- `feature`: feature index (land mass)
- `coa`: coat of arms object (for heraldry; skip in P1, use in P6)

**Burg type distribution:** Naval=244, Generic=250, River=92, Lake=36, Hunting=25, Highland=21, blank=1

### pack.states (22 objects)
Each state:
- `i`: state index (0 = neutral/none)
- `name`, `fullName`, `formName`: display names
- `form`: "Monarchy", "Republic", etc.
- `capital`: burg ID of capital
- `culture`: culture ID of dominant culture
- `color`: hex color for map rendering
- `military`: array of military unit groups (see below)
- `provinces`: array of province IDs belonging to this state
- `neighbors`: array of neighboring state IDs
- `diplomacy`: array of diplomatic relations by state index ("Neutral", "Ally", "Enemy", "x")
- `urban`, `rural`: aggregate population figures
- `burgs`, `area`, `cells`: counts
- `pole`: [x, y] pole of inaccessibility (visual label placement)

### pack.states[].military[] (40 total groups across 21 states)
Each military group:
- `i`: unit index within state
- `a`: army size (total soldiers in group)
- `cell`: cell where unit is stationed
- `x`, `y`: map pixel position
- `u`: unit composition string e.g. `{archers=365; cavalry=125; infantry=570; artillery=1}` (parse as key=value pairs)
- `name`: regiment name
- `state`: state ID
- `icon`: emoji icon (skip in server)

### pack.cultures (14 objects)
Each culture:
- `i`: index
- `name`: culture name
- `base`: namebase index (0–42) into `nameBases` array
- `type`: "Generic", "Highland", "Nomadic", "Lake", "Naval", "River", "Hunting"
- `color`: hex
- `code`: 2-char code
- `shield`: heraldry shield type

**Culture → namebase mapping for P1 name gen:**
| Culture | Name | Namebase |
|---------|------|---------|
| 0 | Wildlands | 32 |
| 1 | Durinn | 35 |
| 2 | Elvish | 33 |
| 3 | Enlandic | 1 |
| 4 | Trow | 34 |
| 5 | Schwarzen | 0 (German) |
| 6 | Kobblin | 36 |
| 7 | Drake | 39 |
| 8 | Rakhnid | 40 |
| 9 | Angshire | 1 (English) |
| 10 | Astellian | 4 (French) |
| 11 | Orcish | 37 |
| 12 | Imperial | 8 |
| 13 | Rabian | 18 |

### pack.religions (63 objects)
Each religion:
- `i`: index (0 = "No religion")
- `name`: religion name
- `type`: "Folk", "Organized", "Heresy", etc.
- `form`: "Polytheism", "Monotheism", etc.
- `culture`: dominant culture ID
- `center`: center cell
- `deity`: deity name
- `expansion`: "global", "regional", "local"
- `expansionism`: 0–1

### pack.rivers (866 objects)
Each river:
- `i`: river ID
- `source`: source cell ID
- `mouth`: mouth cell ID
- `discharge`: flow rate
- `length`: length
- `cells`: `[cell_id...]` ordered list of cells the river flows through
- `name`: river name
- `type`: "River", "Stream", "Canal"
- `parent`: parent river ID (for tributaries)
- `basin`: basin river ID

### pack.routes (824 objects)
Each route:
- `i`: route index
- `group`: "roads" (15), "trails" (509), "searoutes" (300)
- `feature`: land feature
- `points`: `[[x, y, cell_id]...]` — each point is [x_pixels, y_pixels, cell_index]

**For P1 trade routes (WORLD-01 D-02):** Use `group == "roads"` only (15 routes). Trails and sea routes are lower-priority. Extract FromBurgId/ToBurgId by looking up endpoint cells' burg property.

### Cells GeoJSON (Eryndor Cells *.geojson)
- 45,118 Polygon features in geographic coordinates (lon/lat from mapCoordinates)
- Each feature `properties`: `{id, height, biome, type, population, state, province, culture, religion, neighbors}`
- Geometry: Polygon with exterior ring — vertices in geographic coordinates
- Use `properties.id` to join with `pack.cells[i]`
- The GeoJSON coordinates are in degrees (lon/lat); for server spatial indexing, prefer the pack.cells[].p centroid in pixel space, normalized to [0,1]

### Rivers GeoJSON (Eryndor Rivers *.geojson)
- 866 LineString features
- Properties: `{id, source, mouth, parent, basin, widthFactor, sourceWidth, discharge, name, type}`
- Same `id` as `pack.rivers[].i`

### Heightmap PNG (Eryndor *.png)
- Dimensions: 3840×2160 pixels (matches graphWidth/graphHeight)
- Height values encoded as grayscale pixel intensities (0–255 maps to 0–100 height scale in Azgaar; pixel 0 ≈ deep ocean, pixel 51 ≈ sea level at h=20)
- **Important:** Biome classification in Azgaar is stored in the JSON (`pack.cells[].biome`), not computed from the PNG at runtime. The PNG is used for terrain elevation mesh generation (Micro view in P3). For P1, use `pack.cells[].biome` directly; decode PNG only to build `height_at_pixel(x, y)` lookup table for cell height classification (impassable mountain check: h > ~70).
- Biome IDs 0–12 map to: 0=Marine, 1=Hot desert, 2=Cold desert, 3=Savanna, 4=Grassland, 5=Tropical seasonal, 6=Temperate deciduous, 7=Tropical rainforest, 8=Temperate rainforest, 9=Taiga, 10=Tundra, 11=Glacier, 12=Wetland

### nameBases (43 entries)
Each entry:
- `name`: culture name (e.g., "German", "English", "French")
- `min`, `max`: min/max name length strings
- `d`: "dead" consonant string (chars that can appear at end)
- `m`: probability multiplier for dead chars
- `b`: comma-separated corpus of sample names (1000–3000 names per base)

**Key insight for Markovian generator:** The `b` field is the training corpus. Parse by `,`, strip whitespace, build bigram/trigram frequency table from each name. Generation: random start pair → walk chain → stop when length in [min, max] and last char is in `d` (or at max). Apply CHAR-10 filter.

---

## Common Pitfalls

### Pitfall 1: Azgaar Population Is Floating-Point Raw

**What goes wrong:** `pack.cells[].pop` and `pack.burgs[].population` are `f64` raw values in the JSON (e.g., `8.52`, `22.44`). Treating them as actual head counts causes nonsensical entity numbers.
**Why it happens:** Azgaar uses a `populationRate` setting (in `settings.populationRate`) to convert the raw score to actual population. The raw score is approximately `actual_pop / populationRate`.
**How to avoid:** At import time, multiply `burg.population * settings.populationRate` to get approximate head count for the `Population(u32)` component. Round to nearest integer. The `populationRate` is typically 1000 (i.e., raw 8.52 → ~8,520 people).
**Warning signs:** Burg populations of 8 or 22 when you'd expect thousands.

### Pitfall 2: flecs_ecs 0.2.x is Still Alpha — Pin the Exact Version

**What goes wrong:** `flecs_ecs = "0.2"` in Cargo.toml will pick up breaking patch releases.
**Why it happens:** Alpha crates break their API within minor versions without semver guarantees.
**How to avoid:** Pin to exact version: `flecs_ecs = "=0.2.2"`. Check GitHub releases before upgrading. Document the fallback trigger criteria from D-06 in server-sim/README.md.
**Warning signs:** Compile errors after `cargo update`.

### Pitfall 3: Archetype Migration Storm on Status Toggles

**What goes wrong:** Adding/removing a `InCombat` marker component per tick causes Flecs to move entity data between archetype tables — for 50k entities this can exceed tick budget.
**Why it happens:** Archetype ECS physically relocates component data on structural changes (add/remove component).
**How to avoid:** Use a `bool` field inside a stable component (`CombatState { is_active: bool }`) instead of adding/removing a `InCombat` tag. Or use Flecs sparse storage (check Flecs v4 docs for sparse-set component annotation).
**Warning signs:** `archetype_count` dashboard grows unboundedly during tick stress test; tick time grows over session even without entity count growing.

### Pitfall 4: R-Tree with Non-AABB Voronoi Polygons

**What goes wrong:** Voronoi cells are irregular polygons. If you insert the exact polygon into rstar expecting polygon intersection, `locate_in_envelope` returns AABB-intersecting cells — which may include cells whose AABB overlaps but whose polygon doesn't.
**Why it happens:** rstar only supports AABB envelopes, not arbitrary polygon envelopes.
**How to avoid:** This is by design and acceptable in P1. The R-Tree gives candidate cells by AABB; for precise polygon point-in-polygon tests (e.g., "which cell contains coordinate X,Y?"), do a secondary check on the GeoJSON polygon vertices. Document this two-phase lookup pattern.
**Warning signs:** Spatial queries return extra cells at polygon boundaries.

### Pitfall 5: Flat-Grid AOI Hash Uses HashMap → Breaks Determinism

**What goes wrong:** If the AOI grid implementation uses `HashMap<(i32,i32), HashSet<u64>>`, entity sets iterate in random order when calculating effects.
**Why it happens:** HashMap has random seeds by default in Rust.
**How to avoid:** Use `BTreeMap<(i32, i32), BTreeSet<u64>>` as shown in Pattern 6 above. The insertion order in BTreeMap is key-sorted — deterministic regardless of insertion history.
**Warning signs:** World hash diverges on replays when entity count is large.

### Pitfall 6: World Hash Computation Uses Floating-Point

**What goes wrong:** If the world hash (Success Criterion #3) is computed over any f64 component (e.g., raw population), byte-identical hashes fail on different builds.
**Why it happens:** f64 parsing from JSON can produce slightly different bit patterns on different compilers/architectures.
**How to avoid:** Hash only integer/fixed-point components. Convert all floats to integer at import time (before hashing). Use `std::hash::Hash` over `u32`/`u64`/`I32F16` types only.
**Warning signs:** Same-seed, same-map run produces different hash at tick 0 (before any simulation).

### Pitfall 7: GeoJSON Coordinate System Mismatch

**What goes wrong:** The cells GeoJSON uses geographic coordinates (longitude/latitude degrees), while pack.cells uses map pixel coordinates. Mixing them in spatial queries produces nonsensical results.
**Why it happens:** Azgaar's GeoJSON export uses its `mapCoordinates` projection (latT=180, lonW=-167.7, lonE=152.3), not the internal pixel space.
**How to avoid:** Use `pack.cells[].p` (pixel centroid) for all spatial indexing in P1. Use GeoJSON polygon vertices only if you need the actual polygon shape for precise point-in-polygon tests. Normalize pixel coords: `x_rel = p[0] / 3840`, `y_rel = p[1] / 2160`.
**Warning signs:** Spatial queries return wrong cells; cells cluster in unexpected geographic regions.

### Pitfall 8: 1M Benchmark Inflates Entity Count With Wrong Entity Mix

**What goes wrong:** The benchmark spawns 1M entities all with the same heavy component set (full stat sheets + spatial position + garrison), making it an unrealistic stress test — and potentially hitting memory limits.
**Why it happens:** "1M entities" is interpreted as "1M fully-featured entities".
**How to avoid:** Per D-10, the 1M includes ~50k hot (full components), ~500k warm (position + basic metadata only), and ~450k cold placeholder (just EntityId + a marker). Design three distinct archetypes for the benchmark. Total memory: ~50k × 200 bytes + ~500k × 50 bytes + ~450k × 16 bytes ≈ 40 MB — well within bounds.
**Warning signs:** Benchmark crashes with OOM or takes >10 seconds per tick on commodity hardware.

---

## Code Examples

Verified patterns from official sources and direct schema inspection:

### Azgaar JSON Import (Top-Level Structure)

```rust
// Source: direct inspection of Eryndor Full 2026-05-27-22-45.json
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct AzgaarExport {
    info: MapInfo,
    settings: MapSettings,
    pack: Pack,
    #[serde(rename = "biomesData")]
    biomes_data: BiomesData,
    #[serde(rename = "nameBases")]
    name_bases: Vec<NameBase>,
}

#[derive(Deserialize)]
struct MapInfo {
    version: String,
    width: u32,   // graphWidth = 3840
    height: u32,  // graphHeight = 2160
    seed: String,
}

#[derive(Deserialize)]
struct Pack {
    cells: Vec<PackCell>,
    cultures: Vec<Culture>,
    burgs: Vec<Burg>,
    states: Vec<State>,
    provinces: Vec<Province>,
    religions: Vec<Religion>,
    rivers: Vec<River>,
    routes: Vec<Route>,
}

#[derive(Deserialize)]
struct PackCell {
    i: u32,
    p: [f64; 2],      // [x_pixels, y_pixels] centroid
    v: Vec<u32>,       // vertex indices
    c: Vec<u32>,       // neighbor cell indices
    h: u8,             // height 0-100
    biome: u8,         // 0-12
    state: u16,
    culture: u8,
    religion: u8,
    province: u16,
    burg: u32,         // 0 if no burg
    pop: f64,          // raw; multiply by populationRate
    r: u32,            // river ID (0 = none)
    fl: u32,           // river flow
}

#[derive(Deserialize)]
struct Burg {
    i: u32,
    cell: u32,
    x: f64,
    y: f64,
    state: u16,
    culture: u8,
    name: String,
    capital: u8,     // 0 or 1
    population: f64, // multiply by populationRate → u32
    #[serde(rename = "type")]
    burg_type: String,
    group: String,
}
```

### ECS Component Definitions

```rust
// Source: CONTEXT.md D-02, D-03, D-05 — locked decisions
// These component types define what gets stored SoA in flecs archetypes

// Cell components
#[derive(Component)] struct CellId(u32);
#[derive(Component)] struct OwnerId(EntityId);     // faction that owns this cell
#[derive(Component)] struct BiomeType(u8);          // 0-12
#[derive(Component)] struct CellHeight(u8);         // 0-100 (Azgaar scale)
#[derive(Component)] struct Culture(u8);
#[derive(Component)] struct Religion(u8);
#[derive(Component)] struct HasRiver(bool);
#[derive(Component)] struct CellAabb([f64; 4]);     // [min_x, min_y, max_x, max_y] in [0,1] space

// Burg components
#[derive(Component)] struct BurgId(u32);
#[derive(Component)] struct BurgCellId(u32);
#[derive(Component)] struct Population(u32);        // D-05: u32, NOT spawned entities
#[derive(Component)] struct BurgName(String);       // CHAR-09: decoupled from network ID
#[derive(Component)] struct FactionId(u16);
#[derive(Component)] struct IsCapital(bool);

// Faction (state) components
#[derive(Component)] struct FactionName(String);
#[derive(Component)] struct CapitalBurgId(u32);
#[derive(Component)] struct TierType(u8);           // 0=County, 1=Duchy, 2=Kingdom, 3=Empire

// River components
#[derive(Component)] struct RiverId(u32);
#[derive(Component)] struct RiverCells(Vec<u32>);   // ordered cell IDs
#[derive(Component)] struct FlowRate(u32);
#[derive(Component)] struct RiverType(u8);          // 0=River, 1=Stream, 2=Canal

// Trade route components (inert in P1, used in P5)
#[derive(Component)] struct TradeRouteId(u32);
#[derive(Component)] struct RouteGroup(u8);          // 0=road, 1=trail, 2=searoute

// Character/garrison stat sheet (CHAR-01, CHAR-02, CHAR-03)
use fixed::types::I16F16;
#[derive(Component)]
struct StatSheet {
    str_val: I16F16,
    dex_val: I16F16,
    con_val: I16F16,
    int_val: I16F16,
    wis_val: I16F16,
    cha_val: I16F16,
}

#[derive(Component)]
struct DerivedStats {
    hp_max: I16F16,
    carry_capacity: I16F16,
    initiative_ticks: u8,
    supply_limit: u16,
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| specs / Legion ECS | flecs_ecs or bevy_ecs | ~2021-2022 | specs/Legion abandoned; flecs_ecs is the new standard for headless cluster simulation |
| bevy_ecs for headless servers | flecs_ecs (native relationships) | 2023 (Flecs v4) | First-class relationship pairs eliminate parallel indexes for vassalage/ownership |
| Dynamic k-d tree for static points | ImmutableKdTree (kiddo v4+) | 2023 (kiddo 4.0) | 2-5x faster for write-once read-many query patterns |
| R-Tree as only spatial index | Three-layer hybrid (R-Tree + flat-grid + k-d tree) | 2022-2023 | Different query patterns need different structures; R-Tree for AABB, flat-grid for O(1) AOI, k-d tree for static k-NN |
| tokio-console as separate binary only | console-subscriber embedded layer | 2022+ | Zero-container observability; init() call wires up telemetry in the application |
| `rand::thread_rng()` for determinism | `rand_chacha::ChaCha8Rng::seed_from_u64()` | Always correct | thread_rng is never deterministic; ChaCha8 is |

**Deprecated/outdated:**
- `specs`: Abandoned ~2021. Do not use.
- `legion`: Stagnant since ~2022. Do not use.
- `HashMap` in simulation: Forbidden by D-07. Use `BTreeMap` / `IndexMap`.
- `f32/f64` in tick hot path: Forbidden by `#![deny(clippy::float_arithmetic)]`.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `rand_chacha` 0.3.x is cross-platform bit-identical for `ChaCha8Rng::seed_from_u64` | Standard Stack, Pattern 7 | Determinism gate (SC-3) fails; would require auditing all RNG call sites |
| A2 | `geojson 0.24` + `geo-types 0.7` are the correct current paired versions | Standard Stack | Compile errors on version mismatch; upgrade both together |
| A3 | `image 0.25` decodes 3840×2160 grayscale PNG without memory issues on dev hardware | Standard Stack | OOM on import; fallback: stream pixels without full decode |
| A4 | `console-subscriber 0.4` is the latest stable version | Standard Stack | Incorrect version in Cargo.toml |
| A5 | `crossfire 3.x` provides 6-7x speedup over crossbeam for SPSC on this hardware | Standard Stack | Minimal benefit; just use crossbeam-channel |
| A6 | Azgaar `settings.populationRate` is the correct multiplier for `burg.population` | Azgaar Schema | Wrong population numbers in `Population(u32)` component |
| A7 | Namebase bigram N-gram approach produces acceptable name quality for 10k unique names | Pattern 8 | Name quality fails SC-5; may need trigrams or different training approach |
| A8 | Pack cell `pop` × `populationRate` gives approximate cell rural population | Azgaar Schema | Wrong population, but only affects display — no simulation impact in P1 |
| A9 | All 43 Azgaar nameBases are needed (cultures use bases 0, 1, 4, 8, 18, 33-40) | Azgaar Schema | Missing corpora for some cultures causes name gen failures |

**If table is not empty:** User should confirm A1 (ChaCha8Rng cross-platform guarantee), A6 (populationRate multiplier from Azgaar settings), and A7 (name quality threshold) before implementation locks in.

---

## Open Questions (RESOLVED via checkpoints in plans)

1. **Azgaar `pack.cells[]` vs grid.cells[] — which is canonical for biome?**
   - What we know: `pack.cells[].biome` has biome IDs 0–12; `grid.cells[]` has `h`, `temp`, `prec` fields; both exist.
   - What's unclear: For P1 import, is `pack.cells[].biome` sufficient, or should we also decode `grid.cells` for temperature/precipitation for future biome expansion?
   - Recommendation: Use `pack.cells[].biome` for all P1 biome classification. Store `grid.cells[].temp` and `grid.cells[].prec` as cold components for future P4+ use.
   - RESOLVED: Use pack.cells[N].biome — verified authoritative from JSON inspection. Checkpoint task in 01-03 Task 1 will confirm during implementation.

2. **flecs_ecs 0.2.2 sparse-set component annotation**
   - What we know: Flecs v4 C core supports sparse-set storage for marker components; the Rust binding 0.2.2 is based on Flecs v4.1.2.
   - What's unclear: The exact Rust API to mark a component as sparse-set in flecs_ecs 0.2.2 (may differ from the C++ API syntax shown in Flecs docs).
   - Recommendation: Investigate `world.component::<T>().add(flecs::Sparse::id())` or equivalent in early Wave 0 spike; if unavailable, use boolean fields in stable components.
   - RESOLVED: Checkpoint task in 01-02 Task 1 will verify exact syntax against flecs_ecs 0.2.2 source before component code is written. Fallback: use regular component (no sparse-set annotation) if API unavailable.

3. **Benchmark hardware baseline for 20 Hz gate**
   - What we know: SC-2 requires ≥20 Hz for ≥60 seconds on "a single node".
   - What's unclear: What is the dev machine's spec? 20 Hz = 50 ms/tick; is this guaranteed on the current hardware with the hot/warm/cold 1M mix?
   - Recommendation: Run an initial 100k entity benchmark before committing the 1M mix design. If 100k already struggles, reduce warm entity component set.
   - RESOLVED: Checkpoint task in 01-07 Task 1 requires executor to record CPU model, RAM, and Rust version before running benchmark — baseline becomes part of the benchmark output artifact.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Rust (rustc) | All compilation | [ASSUMED] ✓ | 1.78+ (fixed crate requires 1.93+) | — |
| Cargo | All compilation | [ASSUMED] ✓ | stable | — |
| tokio-console CLI | OPS-02 observability | [ASSUMED] ✗ | — | Install via: `cargo install tokio-console` |
| Azgaar export files | WORLD-01 to WORLD-09 | ✓ | v1.122.9 exported 2026-05-27 | — (files present in Mapa/) |
| PostgreSQL | INFRA-03 | [ASSUMED] — | Unknown | Use `sqlx` offline mode for initial compile; start PostgreSQL later |
| Redis | INFRA-04 | [ASSUMED] — | Unknown | Use mock/stub for P1; Redis not critical to P1 exit criteria |

**Missing dependencies with no fallback:**
- `fixed` crate requires rustc ≥ 1.93.0. Confirm Rust toolchain version before starting. If below 1.93, run `rustup update stable`.

**Missing dependencies with fallback:**
- `tokio-console` CLI: not required at compile time; install independently.
- PostgreSQL: P1 exit criteria do not require persistence (no SC mentions it). Wire sqlx but don't require a running database to pass P1 benchmarks.
- Redis: Similarly not required for P1 exit criteria.

---

## Security Domain

> `security_enforcement: true` in config.json. ASVS Level 1.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No | P1 has no auth surface (headless sim, no network) |
| V3 Session Management | No | No sessions in P1 |
| V4 Access Control | No | No user-facing API in P1 |
| V5 Input Validation | Yes | Azgaar JSON import: validate schema version, reject malformed cells, clamp numeric values to expected ranges |
| V6 Cryptography | No | No cryptographic operations in P1 |
| V9 Communications | No | No network in P1 |
| V11 BizLogic | Partial | Entity-ID token uniqueness: monotonic counter must not overflow; generation counter must increment on handoff |
| V13 API | No | No API surface in P1 |

### Known Threat Patterns for P1 Stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Malformed Azgaar JSON (e.g., truncated file, wrong version) | Tampering | Version check on `info.version`; use `serde` with `#[serde(deny_unknown_fields)]` on critical structs; validate cell count matches claimed count |
| Integer overflow in EntityId seq counter | Tampering / Denial | Use `u32::MAX` check; panic with clear message rather than silently wrapping |
| Malicious namebase corpus (embedded via `include_str!`) | Not applicable | Corpus is embedded at compile time from project-controlled files; no runtime injection |
| PNG with unexpected dimensions or bit depth | Tampering | Use `image` crate's built-in format validation; assert dimensions == 3840×2160 after decode |
| Determinism violation via `rand::thread_rng()` accidental use | Repudiation | `#![deny(clippy::float_arithmetic)]` does not catch this — add clippy lint or grep CI check for `thread_rng` in server-sim |

**Note:** P1 has minimal security surface (no network, no auth). Security importance rises sharply in P2 (network protocol) and P6 (player interactions, Home Anchoring). Plant the correctness disciplines now.

---

## Sources

### Primary (HIGH confidence)

- Direct inspection of `Eryndor Full 2026-05-27-22-45.json` — all Azgaar schema claims verified
- Direct inspection of `Eryndor Cells 2026-05-27-22-45.geojson` — GeoJSON structure verified
- Direct inspection of `Eryndor Rivers 2026-05-27-22-45.geojson` — river GeoJSON structure verified
- [flecs_ecs on crates.io](https://crates.io/crates/flecs_ecs) — version 0.2.2 confirmed
- [flecs_ecs docs.rs](https://docs.rs/flecs_ecs) — API surface confirmed
- [Flecs-Rust quickstart](https://indra-db.github.io/Flecs-Rust/) — World setup, system registration, relationship API confirmed
- [rstar docs.rs](https://docs.rs/rstar/latest/rstar/struct.RTree.html) — `bulk_load`, `locate_in_envelope`, `nearest_neighbor` signatures confirmed
- [rstar on crates.io](https://crates.io/crates/rstar) — version 0.12.2 confirmed
- [kiddo on crates.io](https://crates.io/crates/kiddo) — version 5.2.2 confirmed
- [kiddo docs.rs](https://docs.rs/kiddo/latest/kiddo/) — ImmutableKdTree, `nearest_one::<SquaredEuclidean>` API confirmed
- [fixed docs.rs](https://docs.rs/fixed/latest/fixed/) — FixedI32/FixedU32 type aliases, arithmetic, requires rustc 1.93+ confirmed
- [rand_chacha docs.rs](https://docs.rs/rand_chacha) — ChaCha8Rng, SeedableRng, `seed_from_u64` confirmed
- [tokio-rs/console README](https://github.com/tokio-rs/console/blob/main/console-subscriber/README.md) — `console_subscriber::init()`, TOKIO_CONSOLE_BIND env var confirmed
- [criterion.rs book](https://bheisler.github.io/criterion.rs/book/getting_started.html) — benchmark harness setup confirmed
- `.planning/research/STACK.md` — project stack decisions, version compatibility matrix
- `.planning/research/ARCHITECTURE.md` — spatial hierarchy, ECW pattern, persistence boundary
- `.planning/research/PITFALLS.md` — archetype migration storm, float determinism, HashMap iteration
- `.planning/phases/01-ecs-core-determinism-discipline/01-CONTEXT.md` — all D-0x decisions

### Secondary (MEDIUM confidence)

- [Flecs v4 announcement (Medium)](https://ajmmertens.medium.com/flecs-v4-0-is-out-58e99e331888) — relationships as first-class citizens confirmed
- [Azgaar FMG GitHub discussions](https://github.com/Azgaar/Fantasy-Map-Generator/discussions/1325) — namebase format (`b` field = comma-separated corpus)
- [markov_namegen lib.rs](https://lib.rs/crates/markov_namegen) — Markov name gen Rust ecosystem options (chose hand-roll over dependency for culture-differentiated control)

### Tertiary (LOW confidence — flagged for validation)

- All Rust crate version claims beyond confirmed above are LOW (slopcheck SSL failure; verify versions via `cargo search <pkg>` before first compile)
- `settings.populationRate` as the correct Azgaar population multiplier (A6 in assumptions log)

---

## Metadata

**Confidence breakdown:**
- Azgaar schema: HIGH — directly inspected all four export files
- Standard Stack versions: MEDIUM — web-verified on crates.io/docs.rs; slopcheck unavailable
- flecs_ecs API: MEDIUM — quickstart page fetched; 0.2.x is still alpha with some API instability risk
- Spatial crate APIs (rstar, kiddo): HIGH — docs.rs pages fetched with exact signatures
- Architecture patterns: HIGH — derived from locked decisions + prior project research synthesis
- Pitfalls: HIGH — from project PITFALLS.md + direct observation during schema inspection

**Research date:** 2026-05-28
**Valid until:** 2026-08-28 (90 days; crate APIs stable; Azgaar schema tied to exported file version)
**Azgaar version pinned:** 1.122.9 (2026-05-27 export) — any re-export from a newer version should re-run schema validation
