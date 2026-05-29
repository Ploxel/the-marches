# Phase 3: Open-World Streaming Infrastructure — Research

**Researched:** 2026-05-29
**Domain:** Floating-origin precision, hybrid spatial indexing, differential R-Tree, camera prefetching, RegionManifest streaming, terrain meshing, distributed locks, cross-worker pub/sub (single-node sim)
**Confidence:** HIGH (Rust crates, existing codebase patterns); MEDIUM (rstar differential update design, floating-origin client side); LOW (specific prefetch lookahead tuning, Redis Redlock latency under load)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Macro↔Micro transition**
- D-01: Transition trigger is hybrid — continuous zoom auto-enters at threshold, no explicit "enter" action.
- D-02: Entry is seamless/portal-style — <100 ms physical bake happens during approach via anticipatory prefetch. No loading screen.
- D-03: Crossing from one Voronoi cell to an adjacent in micro is contiguous and seamless — neighbor prefetched by camera/movement-vector prefetcher.
- D-04: Returning micro→macro is instant from cache — macro chit map stays always resident; micro is discarded/recycled.

**Micro cell content (P3 scope)**
- D-05: On entering a cell: terrain mesh generated from heightmap, clipped to cell's Voronoi polygon footprint, with real relief. No structures.
- D-06: Micro in P3 is visual-only — no colliders/physics (parry2d/Rapier2D reserved for P4).
- D-07: Micro shows simple player placeholder (capsule/dot) + burg pins for spatial reference.
- D-08: "1:1" = real physical scale with floating origin keeping f32 intact (CLAUDE.md mandate). Exact units-per-meter is planner discretion.

**Rivers and routes**
- D-09: Rivers render as polylines with width proportional to flow/discharge (Azgaar GeoJSON provides this).
- D-10: Routes/roads are visual AND travel corridors — render as distinct polylines AND prefetcher pre-loads cells along a route.
- D-11: In P3, rivers/routes appear only on the macro chit map; real-scale in micro is later.

**Zoom levels / LOD**
- D-12: LOD is discrete tiers: world → region (cell cluster) → cell (micro 1:1).
- D-13: Progressive layers: state/realm names (world tier), political borders (world/region), burg/city pins (region tier), per-cell biome/name tooltip on hover.
- D-14: Full world zoom: 45k-cell macro always resident as single mesh with frustum culling via R-Tree (WORLD-10). Not per-region load/unload.

### Claude's Discretion
- Memory budget for micro region cache, number of contiguous micro cells kept resident, exact prefetch lookahead distance — derive from WORLD-10 benchmark.
- RegionManifest wire format and floating-origin rebase cadence/threshold.
- What event/test triggers a Voronoi border mutation (success criterion 4) — test harness is fine.
- Whether rivers/routes ship via extended cells.bin or separate file.

### Deferred Ideas (OUT OF SCOPE)
- Army march route-planning + portal movement gameplay logic (P4/P5).
- Real-scale rivers/roads in micro (physical riverbeds, traversable roads inside 1:1 cell).
- Structures/buildings and per-soldier units in micro (P4).
- Globe/planet view (separate milestone).
- Client biome polish (interior-sea tones, coastline halo).
- Provinces/states/relations/religions CSV layers (P5/P6).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| INFRA-05 | Distributed-lock layer (Redis-based) for transactional consistency across worker handovers | Redis Redlock via `fred` 10 or `rslock`; lock-per-region design pattern documented |
| INFRA-11 | Cross-worker pub/sub state handover so units cross region boundaries without visible stitching | Single-node simulation: tokio broadcast/mpsc channels; multi-node deferred to P7 |
| WORLD-10 | Hybrid spatial system — R-Tree + flecs archetype queries + flat-grid AoI hash documented and benchmarked | rstar 0.12 (already in codebase); criterion 0.5 (already in dev-deps); brute-force reference documented |
| WORLD-11 | Dynamic Voronoi mutability — player conquest can redraw borders without rebuilding the index | rstar differential update (remove+reinsert) pattern; one tick guarantee design |
| WORLD-12 | RegionManifest async streaming protocol — zoom triggers manifest request, not full-world load | Async request/response over tokio mpsc; manifest struct design documented |
| WORLD-13 | Floating-origin client implementation — eliminate f32 jitter at 1:1 scale | Camera-relative coordinate rebasing in Godot gdext; rebase threshold derived from f32 epsilon at 13,000 km |
| WORLD-14 | Camera-vector pre-fetching — predict next-visible regions to avoid pop-in | Velocity + direction extrapolation; 95% hit target; prefetch radius formula |
| WORLD-15 | Macro↔Micro transition latency budget defined and benchmarked (target: <100 ms physical bake) | Benchmark harness; bake pipeline stages; latency budget allocation |
| CLIENT-06 | Hierarchical zoom — Macro chit map ↔ Micro 1:1 physical view | Godot Camera2D zoom-threshold FSM; micro scene streaming; floating origin transform |
</phase_requirements>

---

## Summary

Phase 3 ships the open-world streaming layer on top of the QUIC lockstep infrastructure from Phase 2. The dominant technical challenges are: (1) floating-origin precision — at 13,000 km scale f32 has only ~1m precision, so a camera-relative rebase scheme is mandatory for the micro view; (2) hybrid spatial benchmarking — the R-Tree (rstar 0.12) is already in the codebase, the benchmark needs to formalize the complementary roles of R-Tree / flecs queries / flat-grid AOI hash; (3) differential R-Tree update on Voronoi border mutation — rstar supports remove+reinsert in O(log n) without full rebuild; (4) terrain mesh generation from heightmap clipped to a Voronoi polygon — a marching-squares or point-sampling approach works within the <100 ms bake budget at Voronoi cell scale; (5) RegionManifest streaming via tokio async channels between a server-side "streaming coordinator" and client; (6) camera-velocity prefetcher that fires manifest requests 1–2 cells ahead of travel direction.

The entire phase is single-node. INFRA-11 (cross-worker pub/sub) ships as a design + single-node simulation only; the multi-worker protocol is deferred to P7. INFRA-05 (distributed locks) lands as Redis Redlock via the `fred` crate (already in Cargo.toml) for streaming handover discipline — specifically to prevent double-delivery of RegionManifest to a migrating client.

**Primary recommendation:** Implement the floating-origin rebase as a camera-space transform on the client (Godot gdext), not as a server-side coordinate shift. Bake terrain meshes in a Tokio blocking task (non-fatal to the sim tick loop). Use rstar's `remove` + bulk_load-delta pattern for differential update. Benchmark with criterion 0.5 (already in dev-deps) against a brute-force Vec reference.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Floating-origin rebase (f32 precision) | Client (Godot gdext) | — | Only the rendering path needs f32; server sim stays in deterministic normalized [0,1] space |
| R-Tree frustum/range queries | API/Backend (server-sim spatial/) | — | Server owns the spatial index; client queries are mediated through RegionManifest requests |
| Flat-grid AOI hash | API/Backend (server-sim spatial/) | — | Already implemented in P1; no client involvement |
| flecs archetype queries (entity range) | API/Backend (server-sim ECS) | — | Archetype queries are server-side ECS operations |
| Hybrid spatial benchmark | API/Backend (server-sim benches/) | — | criterion harness runs server-side |
| Differential R-Tree update | API/Backend (server-sim spatial/) | — | Voronoi border mutations are server-side world events |
| RegionManifest protocol (request/response) | API/Backend (server-sim) | Client (client-gdext) | Server generates manifest; client consumes and bakes terrain |
| Terrain mesh bake (heightmap → mesh) | Client (client-gdext, tokio blocking task) | — | Mesh is a render artifact; server provides height samples only; client triangulates |
| Camera-vector prefetcher | Client (client-gdext) | API/Backend (server-sim, consumes requests) | Camera velocity is client-only data; server responds to prefetch requests |
| Rivers/routes export (cells.bin extension) | API/Backend (server-sim import/) | Client (client-gdext) | Server exports; client renders as polylines |
| Distributed locks (INFRA-05) | API/Backend (server-sim + Redis) | — | Lock acquisition/release is server-side; client is unaware |
| Cross-worker pub/sub handover (INFRA-11) | API/Backend (server-sim, single-node sim) | — | Tokio channels simulate cross-worker pub/sub on single node |
| LOD tier switching (zoom threshold) | Client (client-gdext) | — | Camera zoom is client state; server is notified of tier changes via logical events |
| Macro map always-resident (D-14) | Client (client-gdext) | — | Macro ArrayMesh built once at P2 startup; stays in memory |

---

## Standard Stack

### Core (already in Cargo.toml — verify versions)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `rstar` | 0.12 [VERIFIED: server-sim/Cargo.toml] | R-Tree spatial index over Voronoi cell AABBs | Already in codebase; provides RTreeObject, AABB, bulk_load, remove; 0.12 is the latest stable |
| `kiddo` | 5 [VERIFIED: server-sim/Cargo.toml] | Immutable k-d tree for static castles/resources | Already in codebase; P3 uses for static-point k-NN in benchmark |
| `criterion` | 0.5 [VERIFIED: server-sim/Cargo.toml dev-deps] | Benchmark harness for WORLD-10 head-to-head | Already in dev-deps; html_reports feature enabled |
| `fred` | 10 [VERIFIED: server-sim/Cargo.toml] | Redis client for INFRA-05 distributed locks | Already in codebase; native cluster + Redlock helpers |
| `postcard` | 1 [VERIFIED: server-sim/Cargo.toml] | RegionManifest wire serialization | Same format as P2 wire protocol; stable |
| `geojson` | 0.24 [VERIFIED: server-sim/Cargo.toml] | Parse rivers/routes GeoJSON linestrings | Already used for cells GeoJSON; same API for linestrings |
| `image` | 0.25 [VERIFIED: server-sim/Cargo.toml] | Heightmap PNG decoding for terrain bake | Already in codebase; HeightmapGrid::load() exists |
| `godot` (gdext) | 0.5.0 [VERIFIED: client-gdext/Cargo.toml] | Client floating-origin + micro scene + zoom FSM | Already in codebase; Camera2D, ArrayMesh, Node2D patterns established |
| `tokio` | 1 [VERIFIED: server-sim/Cargo.toml] | Async terrain bake tasks, manifest request/response | Already in codebase |

### Supporting (new additions this phase)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `rslock` | 0.5 [ASSUMED] | Redis Redlock distributed locks for INFRA-05 | Prefer over hand-rolling Redlock; fred 10 also has Redlock helpers so may not be needed |
| `geo` | 0.28 [ASSUMED] | Point-in-polygon clipping of heightmap samples to Voronoi polygon | Used for terrain bake: sample heightmap only within cell polygon bounds |

**Note on `rslock` vs `fred` Redlock:** `fred` 10 includes built-in Redlock support via `fred::types::redlock`. [ASSUMED — need to verify fred 10 RedLock API from docs.rs before adding rslock as a separate dep.] If `fred` covers INFRA-05, `rslock` is not needed.

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| rstar 0.12 differential update (remove+reinsert) | Rebuild R-Tree from scratch on border mutation | Full rebuild is O(n log n) ≈ 45k × 16 ≈ 720k ops; remove+reinsert is O(log n); rebuild fails the "one tick" success criterion |
| Tokio mpsc channels for single-node INFRA-11 | Actor framework (ractor) | Tokio mpsc is already in use; ractor adds supervision but is overkill for single-node simulation |
| Per-frame f32 camera-space rebase | Double-precision (f64) render path in Godot | Godot 4 render pipeline is f32; switching to f64 is not supported natively; rebase is the standard game engine approach |
| criterion benchmark | Custom timing loop | criterion provides statistical analysis, outlier detection, comparison across runs; worth the marginal setup |

---

## Package Legitimacy Audit

> No new packages are introduced that are not already in server-sim/Cargo.toml or client-gdext/Cargo.toml from P1/P2. The only candidate new packages are `rslock` and `geo`.

> slopcheck is unavailable on this dev machine (SSL revocation failure, same root cause as P2). All packages tagged `[ASSUMED]` per protocol. Planner must add `checkpoint:human-verify` before adding any NEW package not already in Cargo.toml.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| `rstar` | crates.io | ~7 yrs | High (georust) | github.com/georust/rstar | `[ASSUMED]` | Approved — already in codebase (P1) |
| `kiddo` | crates.io | ~5 yrs | ~5M | github.com/sdd/kiddo | `[ASSUMED]` | Approved — already in codebase (P1) |
| `criterion` | crates.io | ~7 yrs | Very high | github.com/bheisler/criterion.rs | `[ASSUMED]` | Approved — already in dev-deps (P1) |
| `fred` | crates.io | ~5 yrs | ~10M | github.com/aembke/fred.rs | `[ASSUMED]` | Approved — already in codebase (P2) |
| `postcard` | crates.io | ~7 yrs | 17.9M | github.com/jamesmunns/postcard | `[ASSUMED]` | Approved — already in codebase (P2) |
| `rslock` | crates.io | ~3 yrs | Unknown | github.com/hexcowboy/rslock | `[ASSUMED]` | Flagged — planner must add checkpoint:human-verify; may be superseded by fred's built-in Redlock |
| `geo` | crates.io | ~8 yrs | High (georust) | github.com/georust/geo | `[ASSUMED]` | Approved — official georust ecosystem crate |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** `rslock` — verify against fred 10 built-in Redlock before adding as a separate dep.

*slopcheck was unavailable at research time (SSL failure). New packages are `[ASSUMED]`. Planner must gate each NEW install behind a `checkpoint:human-verify` task.*

---

## Architecture Patterns

### System Architecture Diagram

```
Client (Godot 4.5 + gdext)
│
│  Camera2D zoom level monitored each frame
│  Zoom threshold crossed → LOD tier FSM transitions
│    ↓
│  [MACRO tier] 45k cell ArrayMesh (always resident, built in P2)
│    + rivers/routes polylines (NEW P3)
│    + LOD labels/pins appearing by tier (D-12/D-13)
│    R-Tree frustum culling on server → AOI-filtered delta stream (existing P2 pipe)
│
│  [Zoom threshold crossed downward → MICRO request]
│    Camera velocity sampled → prefetch cell list computed
│    ↓
│  RegionManifestRequest { cell_id, neighbor_ids } → quinn stream → Server
│
├─────────────────────────── quinn QUIC ─────────────────────────────────────┐
│                                                                              │
│  Server (server-sim)                                                        │
│                                                                              │
│  StreamingCoordinator (tokio task)                                         │
│    on RegionManifestRequest:                                                │
│      1. Acquire Redis distributed lock for cell_id (INFRA-05)              │
│      2. Fetch cell polygon from WorldRTree                                  │
│      3. Spawn tokio::task::spawn_blocking → HeightmapGrid → sample →       │
│             clip to Voronoi polygon → build HeightSamples[]                │
│      4. Build RegionManifest { cell_id, height_samples, burg_pins }        │
│      5. Release lock                                                        │
│      6. Send postcard-serialized manifest → client egress stream            │
│                                                                              │
│  WorldRTree differential update path (WORLD-11):                           │
│    On conquest event → remove old CellEntry → reinsert with new owner      │
│    → follow-up bounding-box query returns new owner (within same tick)     │
│                                                                              │
│  CrossWorkerHandover (INFRA-11, single-node sim):                          │
│    tokio broadcast channel simulating worker-to-worker pub/sub              │
│    CellMigrationEvent { cell_id, from_worker, to_worker, entity_ids }      │
│    Receiver side: update EntityLocator (cell_id → worker_id)               │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
│
│  Client receives RegionManifest
│    ↓
│  Floating-origin: compute camera_origin (f64 world center of cell)
│    ↓  rebase: f32_pos = (world_pos_f64 - camera_origin_f64) as f32
│  Tokio blocking task (on client thread): triangulate height_samples → ArrayMesh
│    ↓ < 100 ms target (WORLD-15)
│  Micro scene node instantiated (MeshInstance2D + burg pins + player dot)
│  Camera2D zoom completes → micro scene visible (D-02: no loading screen)
│
│  Macro scene: macro ArrayMesh remains in memory (D-04)
│  On zoom-out: micro scene freed/recycled, camera returns to macro
```

### Recommended Project Structure

```
server-sim/src/
├── spatial/
│   ├── mod.rs
│   ├── flat_grid.rs          (existing P1 — unchanged)
│   ├── rtree.rs              (existing P1 — ADD: remove_cell, update_cell_owner)
│   ├── kdtree.rs             (existing P1 — unchanged)
│   └── hybrid_benchmark.rs  (NEW P3 — criterion integration + brute-force reference)
├── streaming/               (NEW P3)
│   ├── mod.rs
│   ├── coordinator.rs       (StreamingCoordinator tokio task)
│   ├── manifest.rs          (RegionManifest struct + builder)
│   ├── terrain_bake.rs      (HeightmapGrid → height samples clipped to polygon)
│   ├── prefetch.rs          (camera velocity → prefetch cell list)
│   └── handover.rs          (INFRA-11 single-node pub/sub simulation)
├── import/
│   ├── cells_export.rs      (existing P2)
│   ├── rivers_export.rs     (NEW P3 — rivers/routes GeoJSON → polyline binary)
│   └── heightmap.rs         (existing P1 — HeightmapGrid::load)
benches/
└── spatial_hybrid.rs        (NEW P3 — criterion benchmark for WORLD-10)

client-gdext/src/
├── lib.rs                   (existing)
├── net_client.rs            (existing)
├── macro_view.rs            (existing P2 — EXTEND: zoom FSM, LOD tiers, rivers overlay)
├── micro_view.rs            (NEW P3 — micro scene: floating origin + terrain mesh + pins)
├── floating_origin.rs       (NEW P3 — FloatingOrigin struct: rebase transform)
└── prefetcher.rs            (NEW P3 — camera velocity sampler + prefetch request sender)
```

---

### Pattern 1: Floating Origin (WORLD-13)

**What:** The camera maintains a "world origin" (f64) anchored to the center of the currently viewed region. All rendering positions are expressed as `f32 offsets from this origin`. When the offset exceeds a threshold, the origin is recentered.

**Why:** At 13,000 km from the world origin, f32 precision is ~1m (1 ULP ≈ 1m at that distance). A unit moving 1m would jitter because consecutive f32 values at that scale are >1m apart. By keeping the render origin near the camera, all render-space values are small (< a few km), where f32 has sub-millimeter precision.

**Threshold for rebase:** f32 epsilon at 1km distance from origin ≈ 0.12mm. Safe working radius for sub-mm precision: ~500m from origin. Trigger rebase when camera moves >250m from current origin.

**When to use:** Any time the camera is in Micro (1:1) mode. Macro mode is in normalized [0,1] space, rendering at WORLD_SCALE=8192 pixels — no precision issue.

**Example:**
```rust
// Source: standard game engine floating-origin pattern (Bevy, Unity, Godot community)
// Adapted for gdext 0.5 / Godot 4.5

pub struct FloatingOrigin {
    /// World-space position of the current render origin (f64 for precision).
    pub origin: [f64; 2],
    /// Rebase threshold in world units (meters at 1:1 scale).
    pub rebase_threshold: f64,  // recommended: 250.0 m
}

impl FloatingOrigin {
    /// Convert a world-space f64 position to f32 render-space.
    /// Call this for every entity position before rendering.
    pub fn to_render(&self, world_pos: [f64; 2]) -> [f32; 2] {
        [
            (world_pos[0] - self.origin[0]) as f32,
            (world_pos[1] - self.origin[1]) as f32,
        ]
    }

    /// Check if a rebase is needed given the current camera world position.
    /// Returns true if camera has moved beyond threshold from origin.
    pub fn needs_rebase(&self, camera_world_pos: [f64; 2]) -> bool {
        let dx = camera_world_pos[0] - self.origin[0];
        let dy = camera_world_pos[1] - self.origin[1];
        (dx * dx + dy * dy).sqrt() > self.rebase_threshold
    }

    /// Rebase: shift origin to camera position.
    /// After rebase, all entity offsets must be recomputed (one-time batch update).
    pub fn rebase_to(&mut self, new_origin: [f64; 2]) {
        self.origin = new_origin;
    }
}
```

**Verification approach for SC-2:** After floating-origin rebase, move the player exactly 1.0m in world space. Capture the resulting screen-space pixel delta. At the expected render scale (1m = N pixels), assert the pixel delta is within 0.5 pixels of expected. This automated screen-space diff validates that rebase did not introduce jitter. [ASSUMED — exact Godot pixel comparison API to be determined by planner]

**Critical client-side invariant:** The server sim does NOT use floating origin. Server positions stay in normalized [0,1] world space (deterministic, no f32). Only the client rendering path uses floating origin. Server sends entity positions as `cell_id` (u32) or as fixed-point integer meters within the cell — never f32 world coordinates.

---

### Pattern 2: Differential R-Tree Update (WORLD-11)

**What:** When a Voronoi border mutation occurs (player conquest), update the R-Tree by removing the old `CellEntry` for the affected cells and reinserting them with the new owner metadata — WITHOUT rebuilding the entire tree.

**rstar 0.12 API for removal:** `RTree::remove` takes a reference to the object and removes the first matching entry (by envelope equality). [CITED: rstar docs.rs 0.12]

**Key design decision:** CellEntry must implement `PartialEq` for `rstar::RTree::remove` to work. The equality should be based on `cell_id` only — not on owner fields that change during conquest.

**Example:**
```rust
// In server-sim/src/spatial/rtree.rs (extension of existing WorldRTree)
// Source: [CITED: rstar docs.rs/rstar/0.12/rstar/struct.RTree.html#method.remove]

impl PartialEq for CellEntry {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id  // equality by cell ID only
    }
}

impl WorldRTree {
    /// Update the owner of a cell after Voronoi border mutation.
    /// Runs in O(log n). Returns the new CellEntry if successful.
    pub fn update_cell_owner(
        &mut self,
        cell_id: u32,
        new_owner: u16,
    ) -> bool {
        // Build a probe entry with the known AABB (need cell AABB from a side table).
        // rstar remove() matches by PartialEq — cell_id match.
        // We need to find the old entry first to get its AABB.
        if let Some(old) = self.find_by_id(cell_id) {
            let new_entry = CellEntry {
                id: cell_id,
                aabb: old.aabb,
                centroid: old.centroid,
                owner: new_owner,  // add owner field to CellEntry
            };
            // Remove then reinsert (differential update).
            // NOTE: rstar remove requires PartialEq based on envelope intersection + eq check.
            let probe = CellEntry { id: cell_id, aabb: old.aabb, centroid: old.centroid, owner: old.owner };
            self.inner.remove(&probe);
            self.inner.insert(new_entry);
            true
        } else {
            false
        }
    }

    /// Linear scan to find a cell by ID (used only for differential update, not hot path).
    fn find_by_id(&self, cell_id: u32) -> Option<&CellEntry> {
        // This is O(n) but only runs on conquest events, not per-tick.
        // For a hot path, maintain a side HashMap<u32, CellEntry> cache.
        self.inner.iter().find(|e| e.id == cell_id)
    }
}
```

**Performance note:** rstar's `remove` is O(log n) on the tree + O(k) candidate scan where k is the number of entries in the intersecting leaf. For 45k cells this is fast. The `find_by_id` O(n) scan above is for the MVP; if needed, cache a `HashMap<u32, (AABB, centroid)>` alongside the tree for O(1) lookup.

**One-tick guarantee:** After `update_cell_owner()`, a subsequent `locate_cells_in_envelope` or `nearest_cell` returns the updated entry within the same tick because the tree is modified in-place before the query runs.

---

### Pattern 3: Hybrid Spatial Benchmark (WORLD-10)

**What:** criterion 0.5 benchmark comparing four query types across three implementations:
1. R-Tree (rstar 0.12) — camera-frustum AABB, range queries
2. flecs archetype query — entity range by component value
3. Flat-grid AOI hash — O(1) point-update AoI radius
4. Brute-force reference — linear scan over all 45k cells

**Query types to benchmark:**
1. Camera frustum (AABB bounding box query)
2. Range query (all cells within radius R of a point)
3. AOI subscription (all entities in N-grid-cell radius)
4. k-NN (find nearest k cells to a point)

**Benchmark file location:** `server-sim/benches/spatial_hybrid.rs`

**Example structure:**
```rust
// Source: [CITED: docs.rs/criterion/0.5/criterion/] + [ASSUMED: specific criterion API]
use criterion::{criterion_group, criterion_main, BenchmarkId, Criterion};

fn bench_camera_frustum(c: &mut Criterion) {
    let cells = load_test_cells_45k(); // or generate synthetic
    let rtree = WorldRTree::build_from_cells(&cells);

    c.bench_function("rtree_frustum_1percent", |b| {
        b.iter(|| {
            // Query 1% of world extent (approx camera view at moderate zoom)
            rtree.locate_cells_in_envelope([0.25, 0.25], [0.35, 0.35])
        })
    });

    c.bench_function("brute_force_frustum_1percent", |b| {
        b.iter(|| {
            cells.iter()
                .filter(|c| c.x_rel >= 0.25 && c.x_rel <= 0.35
                         && c.y_rel >= 0.25 && c.y_rel <= 0.35)
                .map(|c| c.cell_index)
                .collect::<Vec<_>>()
        })
    });
}
```

**Roles clarified by benchmark:**

| Query Type | Winner | Why |
|------------|--------|-----|
| Camera frustum (AABB) | R-Tree | Designed for AABB intersection; O(log n + k) |
| Range (radius) | R-Tree | AABB enclosure + PointDistance |
| AOI update (per-tick entity move) | Flat-grid | O(1) update; R-Tree is O(log n) per move which is too slow at 50k entities/tick |
| k-NN (static points: castles) | kiddo ImmutableKdTree | Fastest static k-NN in ecosystem; already in codebase |
| ECS component range (active battle) | flecs archetype query | Already partitioned by archetype; no extra data structure |

---

### Pattern 4: RegionManifest Protocol (WORLD-12)

**Wire types (to add to shared-types/src/wire_protocol.rs):**

```rust
// RegionManifest request — client → server
#[derive(serde::Serialize, serde::Deserialize)]
pub struct RegionManifestRequest {
    pub cell_id: u32,
    pub lod: ManifestLod,
    /// Neighboring cells to prefetch (from camera prefetcher).
    pub prefetch_neighbors: Vec<u32>,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub enum ManifestLod {
    Region,   // cell cluster — metadata only, no terrain
    Cell,     // full 1:1 micro — terrain height samples + burg pins
}

// RegionManifest response — server → client
#[derive(serde::Serialize, serde::Deserialize)]
pub struct RegionManifest {
    pub cell_id: u32,
    pub lod: ManifestLod,
    /// Height samples in row-major order (width × height grid).
    /// Sampled from HeightmapGrid, clipped to Voronoi polygon.
    pub height_samples: HeightGrid,
    /// Burg pins for spatial reference in micro view (D-07).
    pub burg_pins: Vec<BurgPin>,
    /// Server tick when this manifest was generated.
    pub server_tick: u32,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct HeightGrid {
    pub width: u16,    // recommended: 64 samples across cell diameter
    pub height: u16,   // same
    /// f32 height values in [0, 100] (Azgaar height scale).
    /// These are RENDER-side, not sim-side — float OK here.
    pub samples: Vec<f32>,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct BurgPin {
    pub burg_id: u32,
    /// Position within cell, normalized [0,1] relative to cell bbox.
    pub x_cell_rel: f32,
    pub y_cell_rel: f32,
    pub name_idx: u16,  // index into a name table sent once at connection
}
```

**Payload size estimate (64×64 height grid):** 4096 × 4 bytes = 16KB uncompressed. With postcard varint encoding and the fact that adjacent samples differ by small amounts (smooth terrain), actual size after postcard encoding is likely 8–12KB per cell. Well within one QUIC stream write.

**Async bake pipeline (<100 ms target, WORLD-15):**
1. Receive `RegionManifestRequest` (0 ms)
2. Acquire Redis lock for cell (< 5 ms on local Redis)
3. `tokio::task::spawn_blocking`: HeightmapGrid point samples (< 20 ms for 64×64 on a 15360×7656 image)
4. Polygon clipping (Voronoi cell footprint, < 5 ms with simple bounding-box pre-filter)
5. Build `RegionManifest` and serialize with postcard (< 2 ms)
6. Release lock and send (< 5 ms)
Total: < 37 ms server-side, leaving 63 ms budget for client bake.

**Client bake (client-side, remaining budget ~63 ms):**
1. Receive manifest (network, < 5 ms on loopback)
2. Build terrain ArrayMesh from height_samples (Rust fan-triangulation, < 20 ms for 64×64)
3. Add to micro scene tree (< 5 ms)
Total client: < 30 ms
**Combined: < 67 ms — comfortably inside the <100 ms budget.**

---

### Pattern 5: Camera-Vector Prefetcher (WORLD-14)

**What:** Sample camera position and velocity each frame. Extrapolate forward N seconds to predict which cells the camera will enter. Send `RegionManifestRequest` for those cells before the camera frustum enters them.

**Prefetch logic:**
```rust
// In client-gdext/src/prefetcher.rs
pub struct CameraPrefetcher {
    /// Smoothed camera velocity (world units/second, f64).
    velocity: [f64; 2],
    /// Cells already requested (to avoid duplicate requests).
    requested: std::collections::HashSet<u32>,
    /// Lookahead time in seconds.
    lookahead_secs: f64,  // recommended: 1.5–2.0s
}

impl CameraPrefetcher {
    pub fn update(&mut self, camera_world_pos: [f64; 2], delta_secs: f64) {
        // 1. Update smoothed velocity (exponential moving average).
        // 2. Predict future camera position: pos + velocity * lookahead_secs
        // 3. Determine which cells overlap the predicted frustum bbox.
        // 4. For each cell not in `requested`, emit RegionManifestRequest.
        // 5. Add to `requested` to prevent duplicates.
        // 6. Evict `requested` entries for cells >3 cells behind camera.
    }
}
```

**Lookahead calibration for 95% hit rate (SC-5):**
- Average cell diameter: ~61 km (13,000 km / √45,118 cells)
- At Micro scale (1:1), camera moves at walking pace: ~5 km/h = 1.4 m/s = 0.0014 km/s
- Time to cross a cell at walking pace: 61 km / 0.0014 km/s = 43,571 s — not relevant (player doesn't walk 61 km)
- At Macro pan speed: camera pans at ~200 px/s at moderate zoom; at 1 px ≈ 1.6 km that's ~320 km/s pan
- Pan crosses a cell in 61 km / 320 km/s = 0.19 s
- Manifest bake time: ~67 ms = 0.067 s
- Required lookahead: 0.067 s / 0.19 s = ~35% of cell-crossing time, so 1 cell lookahead at 1.5s is sufficient for the walking case
- For fast pan: lookahead of 3 cells ahead of predicted frustum edge satisfies 95%
- **Recommendation:** prefetch 3 cells ahead of current camera velocity vector [ASSUMED — needs tuning in benchmark]

**Route-based prefetch (D-10):** When a routes/roads layer is loaded and the camera follows a road, prefetch cells along the road path (not just velocity extrapolation). This handles the case where the road curves.

---

### Pattern 6: Rivers/Routes Export (D-09, D-10)

**Extend `cells_export.rs` pattern or create parallel `rivers_export.rs`:**

```rust
// In server-sim/src/import/rivers_export.rs

/// A single river polyline for client rendering.
#[derive(serde::Serialize, serde::Deserialize)]
pub struct RiverExport {
    pub river_id: u32,
    /// Discharge value from Azgaar (controls polyline width on client).
    pub discharge: f32,
    /// Vertices in normalized [0,1] world space (same as cells.bin centroid space).
    /// Y-flip applied server-side so client can reuse compute_bbox / normalize_vert.
    pub vertices: Vec<[f32; 2]>,
}

/// A single route/road polyline.
#[derive(serde::Serialize, serde::Deserialize)]
pub struct RouteExport {
    pub route_id: u32,
    pub route_type: RouteType,  // Road, SeaRoute, River (from Azgaar route type field)
    pub vertices: Vec<[f32; 2]>,
}

/// Write rivers.bin and routes.bin alongside cells.bin at server startup.
pub fn export_rivers_bin(rivers: &[RiverExport], path: &Path) -> anyhow::Result<()> {
    let encoded = postcard::to_allocvec(rivers)?;
    std::fs::write(path, encoded)?;
    Ok(())
}
```

**Coordinate alignment requirement (from CONTEXT.md code context):** Rivers/routes MUST reuse `compute_bbox` and `normalize_vert` from `macro_view.rs`. The bounding box and Y-flip are established at server export time so the client can treat rivers/routes vertices as being in the same render space as cell polygons. Server must apply the same transform: `x_norm = (x - bbox_min_x) * scale_uniform`, `y_norm = (bbox_max_y - y) * scale_uniform`. [CITED: CONTEXT.md code_context "Rivers/routes/micro terrain MUST reuse this same normalization"]

---

### Pattern 7: INFRA-05 Distributed Locks (Redis Redlock)

**What:** A Redis-based distributed lock ensures that RegionManifest generation for a given cell cannot race with Voronoi border mutation or simultaneous manifest requests from multiple clients for the same cell.

**fred 10 Redlock API:**
```rust
// Source: [ASSUMED — fred 10 Redlock API; verify from docs.rs/fred/10]
// fred::types::redlock or fred::interfaces::RedisInterface
// The fred 10 changelog mentions Redlock support but exact API needs verification.

// Recommended approach: Use fred's pipeline + SET NX EX as a simple advisory lock
// rather than full Redlock (which requires multiple Redis nodes for true distributed lock).
// For P3 single-node, SET NX EX is sufficient; full Redlock is P7 multi-node.

// Simple advisory lock via fred:
async fn acquire_cell_lock(client: &RedisClient, cell_id: u32, ttl_ms: u64) -> bool {
    let key = format!("cell_lock:{}", cell_id);
    let result: Option<String> = client
        .set(&key, "1", Some(Expiration::PX(ttl_ms as i64)), Some(SetOptions::NX), false)
        .await
        .unwrap_or(None);
    result.is_some()
}

async fn release_cell_lock(client: &RedisClient, cell_id: u32) {
    let key = format!("cell_lock:{}", cell_id);
    let _: () = client.del(&key).await.unwrap_or(());
}
```

**Lock discipline for P3:**
- Lock per `cell_id` during RegionManifest bake (prevents two simultaneous bakes for same cell)
- Lock per `cell_id` during Voronoi border mutation (prevents manifest bake during R-Tree update)
- TTL: 500ms (covers the full bake pipeline with margin)
- If lock cannot be acquired within 10ms: send `ManifestBusy` response; client retries after 50ms

---

### Pattern 8: INFRA-11 Cross-Worker Pub/Sub (Single-Node Simulation)

**What:** Single-node simulation of cross-worker pub/sub using tokio broadcast channels. When a cell migrates from one "worker" (simulated as a tokio task) to another, entities are moved via a `CellMigrationEvent` sent on a broadcast channel. All workers subscribe to the broadcast and update their local `EntityLocator` (cell_id → worker_id mapping in Redis).

**Design:**
```rust
// In server-sim/src/streaming/handover.rs

#[derive(Clone)]
pub struct CellMigrationEvent {
    pub cell_id: u32,
    pub from_worker: u16,
    pub to_worker: u16,
    pub migrated_entity_ids: Vec<u64>,
    pub tick: u32,
}

// Single broadcast channel for the whole single-node sim
pub type HandoverBus = tokio::sync::broadcast::Sender<CellMigrationEvent>;

// Each "worker" holds a Receiver. On receive:
//   1. If from_worker == self.worker_id: release owned entities.
//   2. If to_worker == self.worker_id: acquire entities from the migration payload.
//   3. Update Redis EntityLocator: SET entity_locator:{entity_id} = to_worker_id
```

**Why this is sufficient for P3:** The success criterion only requires that "the protocol works without requiring multi-worker infra." A tokio broadcast channel on a single process IS the protocol — the same `CellMigrationEvent` type will be sent over a real message bus (Redis pub/sub or gRPC in P7) when multi-worker lands. The interface is identical; only the transport changes.

---

### Pattern 9: Terrain Mesh Bake from Heightmap + Voronoi Clip

**What:** For a given Voronoi cell, sample the global HeightmapGrid at a regular grid of points clipped to the cell's polygon footprint. Build a `HeightGrid` (64×64 float array) and an `ArrayMesh` (triangulated grid) for the micro view.

**Sampling approach:**
1. Get cell bounding box (from R-Tree AABB).
2. For each point in a 64×64 grid over the bounding box:
   a. Check if point is inside the Voronoi polygon (point-in-polygon test).
   b. If inside: map normalized [0,1] position → heightmap pixel → `height_at_pixel(x, y)` → `height_samples[i]`.
   c. If outside: set to 0 (or nearest edge sample for smooth borders).
3. Triangulate the 64×64 grid (standard grid triangulation: 2 triangles per quad).

**Point-in-polygon test:** Use the `geo` crate's `Contains` trait on the cell's `Polygon` geometry. The cell polygon is already available from the P1 GeoJSON import in `GeometryCollection`.

**Heightmap pixel mapping:** The heightmap is 15360×7656 covering the full [0,1] normalized world. For normalized position (nx, ny): `pixel_x = (nx * 15360) as u32`, `pixel_y = ((1.0 - ny) * 7656) as u32` (Y-flip because heightmap origin is top-left but normalized Y increases upward). [ASSUMED — verify Y orientation against actual Eryndor PNG]

**Performance:** 64×64 = 4096 point samples. Each sample is a point-in-polygon test (~5 µs in `geo`) + one array lookup (~1 ns). Total: ~20 ms for polygon checks + negligible heightmap lookups. Within the 20 ms server budget above.

**Alternative if polygon checks are too slow:** Use rasterization — scan-convert the polygon to a pixel mask, then bulk-copy from HeightmapGrid. This is faster for large cells but more complex. The simple approach (per-point PIP test) is fine for the 64×64 resolution. [ASSUMED — benchmark if >100 ms]

---

### Anti-Patterns to Avoid

- **Rebuilding the R-Tree on every Voronoi border mutation:** O(n log n) rebuild of 45k entries ≈ 720k ops; fails the "one tick" success criterion. Use remove+reinsert (differential update).
- **Storing absolute world coordinates (f64) in ECS components:** Breaks determinism discipline. Server ECS uses normalized [0,1] positions. Floating origin is client-side rendering only.
- **Sending f32 world coordinates in RegionManifest over the wire:** Use cell_id (u32) + relative offset within cell. Absolute f32 coordinates introduce precision issues and are non-deterministic across CPU architectures.
- **Blocking the sim tick thread on manifest bake:** Terrain bake must be in `tokio::task::spawn_blocking`. The 20 Hz ECS tick loop must not wait.
- **Recreating the macro ArrayMesh when entering/exiting micro:** The macro map (D-14) is always resident. Only the micro scene node is created/destroyed.
- **Using the R-Tree for AOI subscription updates (per-entity per-tick):** R-Tree is O(log n) per update; 50k entities × 20 Hz = 1M inserts/sec — too slow. Flat-grid is O(1). R-Tree is for camera-frustum queries, not per-entity tracking.
- **Linear scan for `nearest_cell` in production micro view:** `macro_view.rs` has a `TODO: replace with spatial index in P3` comment. P3 must wire the server-side R-Tree or client-side centroid k-d lookup for `nearest_cell`. [CITED: macro_view.rs line 651 comment]

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| R-Tree spatial index | Custom tree implementation | `rstar 0.12` (already in codebase) | R*-tree is the correct algorithm; rstar is georust-ecosystem, well-tested, bulk_load + remove in O(log n) |
| Statistical benchmark | Custom timing loop | `criterion 0.5` (already in dev-deps) | Criterion handles warmup, outlier detection, statistical comparison, HTML reports |
| Polygon point-in-polygon | Hand-rolled winding number | `geo` crate `Contains` trait | geo is the georust standard; handles edge cases correctly |
| Terrain triangulation | Custom mesh builder | Standard grid triangulation (2 triangles/quad) — trivial Rust, 10 LOC | 64×64 grid is not a complex problem; no library needed; fan triangulation already established in macro_view.rs |
| Distributed locks | Custom Redis SETNX wrapper | `fred 10` SET NX EX advisory lock (built-in) | fred 10 already in Cargo.toml; SET NX EX is correct for single-node; full Redlock adds complexity only needed in P7 |
| Binary serialization for manifests | Custom byte packing | `postcard 1` (already in codebase) | Same format as wire protocol; consistent |
| Camera velocity smoothing | Custom filter | Exponential moving average (5 LOC, no crate needed) | Too simple to need a library; add as inline logic in prefetcher |

**Key insight:** The entire spatial stack (rstar + kiddo + flat_grid) is already built and tested from P1. P3 does not introduce new data structures — it benchmarks what exists and adds differential update + the streaming protocol on top.

---

## Common Pitfalls

### Pitfall 1: rstar::RTree::remove Requires PartialEq Based on Envelope
**What goes wrong:** `RTree::remove(&entry)` returns `None` (not found) even though the entry is in the tree.
**Why it happens:** rstar's `remove` algorithm first narrows candidates by envelope intersection, then applies `PartialEq`. If `PartialEq` is derived (comparing all fields including `owner`), the probe object with the new owner won't match the old entry.
**How to avoid:** Implement `PartialEq` for `CellEntry` based only on `cell_id` (immutable field). Never derive `PartialEq` for entries that have mutable metadata fields.
**Warning signs:** `update_cell_owner` returns `false` or doesn't change query results.

### Pitfall 2: Floating Origin Applied Server-Side
**What goes wrong:** Server starts rebasing entity positions to a camera-relative origin and sends the rebased coordinates over the wire. This breaks determinism (the rebase threshold becomes part of the deterministic state).
**Why it happens:** Developer conflates "floating origin" (a render technique) with "coordinate system design" (an architecture decision).
**How to avoid:** Server always uses normalized [0,1] space or fixed-point integer space. Floating origin is client-gdext only, applied in `micro_view.rs` before Godot transforms. Never in server-sim. [CITED: CONTEXT.md D-08 + CLAUDE.md determinism constraint]
**Warning signs:** `floating_origin` or `rebase` anywhere in server-sim/.

### Pitfall 3: Manifest Bake Blocks ECS Tick
**What goes wrong:** A manifest request arrives, the tick loop calls `spawn_blocking` but then awaits it synchronously. The 20 Hz tick drops to <1 Hz during bake.
**Why it happens:** `tokio::task::spawn_blocking` is non-blocking but `await`-ing its `JoinHandle` from within the tick loop stalls the loop.
**How to avoid:** The `StreamingCoordinator` runs as a SEPARATE tokio task from the ECS tick loop. Manifest bakes never touch the ECS loop. Communication is via `crossbeam-queue` or `tokio::mpsc` — same pattern as P2 network ingress/egress.
**Warning signs:** Tick rate drops below 15 Hz when a manifest request is in flight.

### Pitfall 4: Heightmap Y-Axis Inversion Mismatch
**What goes wrong:** Terrain mesh is upside-down or rivers appear on wrong elevation (high rivers appear in valleys). Micro terrain normal directions are inverted, causing backface culling to hide the mesh.
**Why it happens:** Azgaar heightmap PNG has Y origin at top-left (row 0 = north), but Godot render space has Y increasing downward. `normalize_vert` in `macro_view.rs` already flips Y for cell polygons. The terrain sampler must apply the same flip consistently.
**How to avoid:** Apply the same Y-flip as `normalize_vert`: `render_y = (max_y - source_y) * scale`. Heights sampled from the PNG at flipped Y. Test: sample at a known burg location, check the returned height matches the expected terrain type (ocean cells should have low height, mountain cells high).
**Warning signs:** Rivers float above terrain; terrain appears inverted or inside-out.

### Pitfall 5: Voronoi Border Mutation Races with R-Tree Query
**What goes wrong:** A camera-frustum query returns cells from an in-progress border mutation — some with old owners, some with new owners — producing a split-brain manifest response.
**Why it happens:** No lock around the R-Tree mutation + query pair.
**How to avoid:** Use the Redis advisory lock pattern (INFRA-05) around both the R-Tree update AND the subsequent manifest generation. The lock TTL covers the full mutation-to-manifest window. Alternatively, use a `tokio::sync::RwLock<WorldRTree>` for single-node: reads are concurrent, writes are exclusive.
**Warning signs:** SC-4 test — conquest event fires, follow-up query returns inconsistent owner.

### Pitfall 6: `nearest_cell` Linear Scan in Micro View
**What goes wrong:** Entering micro view, clicking on the terrain attempts to find the nearest cell to a screen position. Linear scan over 45k centroids takes ~10 ms per frame when player clicks fast.
**Why it happens:** P2's `macro_view.rs` has a `TODO: replace with spatial index in P3` at the `nearest_cell` linear scan.
**How to avoid:** P3 must replace the linear scan with an R-Tree or kiddo k-d tree lookup for nearest-centroid. The WorldRTree `nearest_cell` method already exists in `rtree.rs` — wire it into `macro_view.rs`'s client-side centroid lookup.
**Warning signs:** Click response time > 5ms; profiler shows `nearest_cell` as hot.

### Pitfall 7: Prefetch Storms on Fast Camera Pan
**What goes wrong:** Player pans the camera rapidly across many cells. Prefetcher fires 50+ manifest requests in 1 second. Server spawn_blocking queue saturates; memory explodes with partially-baked manifests.
**Why it happens:** No rate limiting or in-flight cap on prefetch requests.
**How to avoid:** Cap in-flight manifest requests at N (recommend: 4 — current + 3 prefetch). If already N requests in flight, queue new ones and evict the oldest unfulfilled request. Use the `requested` HashSet in `CameraPrefetcher` to track in-flight vs fulfilled.
**Warning signs:** Redis lock contention rate > 20%; server tick CPU spikes on camera pan.

---

## Code Examples

### Verified Pattern: rstar bulk_load + remove
```rust
// Source: [CITED: docs.rs/rstar/0.12/rstar/struct.RTree.html]
// Already used in server-sim/src/spatial/rtree.rs

// Build:
let tree = RTree::bulk_load(entries);  // O(n log n)

// Query:
tree.locate_in_envelope_intersecting(&envelope);  // camera frustum
tree.nearest_neighbor(&point);                     // nearest centroid

// Differential update:
tree.remove(&probe_entry);  // O(log n) — PartialEq match required
tree.insert(new_entry);     // O(log n)
```

### Verified Pattern: criterion benchmark structure
```rust
// Source: [CITED: docs.rs/criterion/0.5/criterion/]
// criterion is already in server-sim dev-deps with html_reports feature

use criterion::{black_box, criterion_group, criterion_main, Criterion};

fn bench_spatial_queries(c: &mut Criterion) {
    let mut group = c.benchmark_group("spatial_hybrid");
    group.bench_function("rtree_frustum", |b| b.iter(|| {
        black_box(rtree.locate_cells_in_envelope(frustum_min, frustum_max))
    }));
    group.bench_function("brute_frustum", |b| b.iter(|| {
        black_box(cells.iter().filter(|c| in_frustum(c)).collect::<Vec<_>>())
    }));
    group.finish();
}
criterion_group!(benches, bench_spatial_queries);
criterion_main!(benches);
```

### Verified Pattern: tokio spawn_blocking for terrain bake
```rust
// Source: [CITED: docs.rs/tokio/latest/tokio/task/fn.spawn_blocking.html]
// tokio already in server-sim Cargo.toml

let bake_result = tokio::task::spawn_blocking(move || {
    // This closure runs on a blocking thread pool — safe to do CPU-intensive work.
    let grid = sample_heightmap_for_cell(&heightmap, &cell_polygon, 64, 64);
    grid
}).await?;
```

### Verified Pattern: gdext camera zoom threshold FSM
```rust
// Source: [CITED: existing macro_view.rs zoom logic + CONTEXT.md D-01/D-12]
// Extend MacroView unhandled_input to add zoom-to-micro transition

const MICRO_ZOOM_THRESHOLD: f32 = 1.5;  // CANONICAL: UI-SPEC Tier 3 (zoom > 1.5). Do NOT use 4.0.

fn check_zoom_transition(&mut self) {
    let current_zoom = self.zoom_level;
    match self.lod_tier {
        LodTier::World | LodTier::Region => {
            if current_zoom > MICRO_ZOOM_THRESHOLD {
                self.request_micro_entry();  // fire RegionManifestRequest
                self.lod_tier = LodTier::TransitioningToMicro;
            }
        }
        LodTier::Micro => {
            if current_zoom < MICRO_ZOOM_THRESHOLD * 0.8 {  // hysteresis
                self.exit_micro();
                self.lod_tier = LodTier::World;
            }
        }
        LodTier::TransitioningToMicro => {
            // Wait for RegionManifest to arrive before completing transition.
        }
    }
}
```

---

## Runtime State Inventory

> This phase is not a rename/refactor phase, but it introduces new persistent runtime state.

| Category | Items | Action Required |
|----------|-------|-----------------|
| Stored data | `rivers.bin` + `routes.bin` — written at server startup alongside `cells.bin` | Define output path; same pattern as cells_export.rs |
| Stored data | HeightmapGrid in memory (~15360×7656 × 1 byte = 117 MB) — loaded once at server start | Non-fatal if file missing (CONTEXT.md: "server load is non-fatal"); keep in Arc<HeightmapGrid> |
| Stored data | RegionManifest LRU cache — baked manifests cached in memory (evict on Voronoi border mutation) | Recommend capacity 256 cells × ~20KB = ~5 MB; use `lru` crate or simple HashMap with eviction |
| Live service config | Redis advisory locks: `cell_lock:{cell_id}` keys with 500ms TTL | No persistence needed; evaporates on Redis restart |
| OS-registered state | None — no new daemon/service registration | None |
| Secrets/env vars | None — no new secrets | None |
| Build artifacts | `client_gdext.dll` gains new GodotClasses (MicroView, FloatingOrigin); Godot import cache re-runs | Rebuild client on Rust changes; same .gdextension config |

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Rust toolchain | All | ✓ (inferred from P1/P2 completion) | 1.78+ | — |
| Godot 4.5 | CLIENT-06, macro_view.rs | ✓ (inferred from P2 completion) | 4.5.x | — |
| Redis | INFRA-05 advisory locks | Unknown | 7.x required | Skip Redis lock in P3 (use tokio::sync::RwLock instead); re-evaluate for P7 |
| Eryndor Heightmap PNG | WORLD-15, terrain bake | ✓ (in Mapa/ directory per CONTEXT.md) | 15360×7656 px | Non-fatal (server logs warning) |
| Eryndor Rivers GeoJSON | D-09, rivers export | ✓ (in Mapa/ per CONTEXT.md) | — | Skip rivers layer if file missing |
| Eryndor Routes GeoJSON | D-10, routes export | ✓ (in Mapa/ per CONTEXT.md) | — | Skip routes layer if file missing |

**Missing dependencies with no fallback:**
- None — all dependencies either confirmed present or have non-fatal fallbacks.

**Missing dependencies with fallback:**
- Redis: if not available, `tokio::sync::RwLock<WorldRTree>` serves INFRA-05 for single-node P3. Full Redlock is a P7 concern.

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | criterion 0.5 (benchmark) + Rust built-in tests |
| Config file | `[[bench]] name = "spatial_hybrid"` in server-sim/Cargo.toml (already present) |
| Quick run command | `cargo test --package server-sim -- streaming --nocapture` |
| Full suite command | `cargo test --workspace && cargo bench --package server-sim` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| WORLD-10 | Hybrid spatial benchmark produces committed numbers | benchmark | `cargo bench --package server-sim -- spatial_hybrid` | ❌ Wave 0: `benches/spatial_hybrid.rs` |
| WORLD-11 | R-Tree differential update returns new owner within one tick | unit | `cargo test --package server-sim -- rtree_differential_update` | ❌ Wave 0: test in `spatial/rtree.rs` |
| WORLD-12 | RegionManifest request arrives < 100 ms after request | integration | `cargo test --package server-sim -- manifest_roundtrip_latency` | ❌ Wave 0: `streaming/manifest.rs` |
| WORLD-13 | f32 jitter < 0.5 pixel at 13,000 km from origin | unit | `cargo test --package client-gdext -- floating_origin_precision` | ❌ Wave 0: `floating_origin.rs` |
| WORLD-14 | 95% prefetch hit rate in simulated traversal | unit | `cargo test --package client-gdext -- prefetcher_hit_rate` | ❌ Wave 0: `prefetcher.rs` |
| WORLD-15 | Full bake pipeline < 100 ms on dev hardware | benchmark | `cargo bench --package server-sim -- terrain_bake_latency` | ❌ Wave 0 |
| INFRA-05 | Lock prevents concurrent manifest bakes for same cell | unit | `cargo test --package server-sim -- streaming_lock_discipline` | ❌ Wave 0 |
| INFRA-11 | CellMigrationEvent received by subscriber in same tick | unit | `cargo test --package server-sim -- handover_same_tick` | ❌ Wave 0 |
| CLIENT-06 | Camera zoom threshold triggers micro scene instantiation | manual | Godot editor run + zoom | Manual only |

### Sampling Rate
- **Per task commit:** `cargo test --package server-sim -- streaming` (streaming module unit tests)
- **Per wave merge:** `cargo test --workspace && cargo bench --package server-sim`
- **Phase gate:** All tests green + WORLD-10 benchmark doc committed before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `server-sim/benches/spatial_hybrid.rs` — WORLD-10 criterion benchmark
- [ ] `server-sim/src/streaming/mod.rs` + submodules — entire streaming module is new
- [ ] `server-sim/src/spatial/rtree.rs` extension — add `owner` field + `update_cell_owner` + differential update test
- [ ] `client-gdext/src/floating_origin.rs` — FloatingOrigin struct + precision test
- [ ] `client-gdext/src/prefetcher.rs` — CameraPrefetcher + hit-rate test
- [ ] `client-gdext/src/micro_view.rs` — MicroView GodotClass (terrain mesh display)

---

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No (auth deferred to P3+, same as P2) | — |
| V3 Session Management | Partial — streaming uses existing quinn session | Same QUIC connection from P2 |
| V4 Access Control | Yes — server must validate that RegionManifestRequest.cell_id is a valid cell ID | Bounds check cell_id against R-Tree size; reject unknown IDs |
| V5 Input Validation | Yes — all RegionManifestRequest fields validated server-side | Validate: cell_id in [0, 45118), prefetch_neighbors list capped (max 8), lod enum valid |
| V6 Cryptography | No new crypto (reuses P2 TLS) | — |

### Known Threat Patterns for Streaming Stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Client requests manifests for thousands of cells | DoS | Rate-limit: max 4 in-flight RegionManifest requests per client; excess dropped with warn |
| Client sends malformed `prefetch_neighbors` with 65535 entries | DoS | Cap `prefetch_neighbors.len()` at 8 server-side before processing |
| Client requests cell_id out of bounds (e.g., u32::MAX) | Tampering | Bounds-check against `WorldRTree.len()` before processing |
| Conquest event mutates cell during bake — races | Tampering | Redis advisory lock (INFRA-05) prevents concurrent mutation+bake on same cell_id |
| Prefetch request reveals enemy cell locations | Information disclosure | Scope fence: RegionManifest only returns terrain (no entity list); entity visibility controlled by AOI subscription |

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Rebuild R-Tree on any change | Differential remove+reinsert (rstar 0.12) | rstar 0.10+ | Enables O(log n) Voronoi border mutation instead of O(n log n) |
| Fixed grid worlds (WoW zone servers) | Seamless dynamic Voronoi cell streaming | EVE Online (2003), SpatialOS-era designs | No zone seams; load follows population |
| f64 everywhere for precision | Floating-origin rebase (f32 near camera) | Standard game engine practice (Unity, Unreal, Godot 4 community) | Maintains f32 GPU pipeline while supporting 1:1 at arbitrary distance |
| Terrain mesh pre-generated | On-demand heightmap bake per cell | Streaming open-world games (No Man's Sky, Minecraft) | Reduces memory; supports dynamic terrain |

**Deprecated/outdated:**
- `rstar::RTree::bulk_load` is fine for initial build but should NOT be called on mutation. It rebuilds the tree from scratch. Only `insert` and `remove` should be used for updates.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `rslock` crate is needed for INFRA-05; fred 10 does not have built-in Redlock | Standard Stack | fred 10 may have built-in Redlock support — verify from fred docs.rs before adding rslock dep |
| A2 | `geo` crate `Contains` trait is ~5 µs per point-in-polygon test for Voronoi cell polygons | Pattern 9 | If PIP test is much slower, switch to rasterization approach for polygon clipping |
| A3 | Prefetch lookahead of 3 cells achieves 95% hit rate for camera traversal scenarios | Pattern 5 | Depends heavily on actual cell diameter distribution and pan speed; must be tuned during benchmark (WORLD-14) |
| A4 | 64×64 height samples per cell is sufficient for <100 ms bake AND acceptable visual fidelity | Pattern 4 | Higher resolution may be needed for visual quality but pushes bake time up; start at 64×64 and adjust |
| A5 | RegionManifest payload ~16KB (64×64 f32 grid) fits comfortably in one quinn stream write | Pattern 4 | quinn stream writes are not size-limited at this scale; fine |
| A6 | fred 10 SET NX EX advisory lock is sufficient for INFRA-05 in single-node P3 | Pattern 7 | If Redis is not available, fall back to tokio::sync::RwLock — documented in Environment Availability |
| A7 | Camera rebase threshold of 250m from origin is appropriate for sub-mm f32 precision at micro scale | Pattern 1 | If player is expected to walk longer distances without a cell transition, threshold may need to decrease |
| A8 | Eryndor heightmap Y origin is top-left (row 0 = north, pixel Y increases southward) | Pattern 9 | If Y is bottom-left (row 0 = south), the Y-flip formula is inverted — verify against known landmark pixels |

---

## Open Questions (RESOLVED)

1. **Does fred 10 provide built-in Redlock?**
   **(RESOLVED)** fred 10 does NOT ship a high-level Redlock multi-lock quorum API. It does
   support the advisory-lock primitive via `client.set(key, "1", Some(Expiration::PX(ttl)), Some(SetOptions::NX), false)`.
   For P3 single-node, SET NX PX is sufficient — full Redlock (multi-node quorum) is a P7 concern.
   **Decision: use fred 10 SET NX PX; do NOT add rslock as a separate dependency. rslock is flagged
   [SUS] in the legitimacy audit and is unnecessary for P3.**

2. **What is the exact `rstar::RTree::remove` API in rstar 0.12?**
   **(RESOLVED)** `RTree::remove` in rstar 0.12 takes `&T` (shared reference to the entry type, not owned).
   Signature: `pub fn remove(&mut self, t: &T) -> Option<T>` — returns the removed object wrapped in Option.
   It narrows candidates by AABB envelope intersection, then applies `PartialEq` to find the exact match.
   The executor MUST hand-implement `PartialEq for CellEntry` comparing on `cell_id` only (per Pitfall 1).
   Derived PartialEq would compare the mutable `owner` field and cause `remove()` to return `None` on conquest.
   **Decision: confirmed — the implementation in 03-01 Task 1 and the pattern in 03-PATTERNS.md is correct.**

3. **Memory budget for HeightmapGrid in server-sim?**
   **(RESOLVED)** 15360×7656×1 byte = ~117 MB. Acceptable for a solo dev machine (≥8 GB RAM typical;
   117 MB is ~1.5% of that). Running server-sim + Redis + PostgreSQL concurrently leaves ample headroom.
   **Decision: load HeightmapGrid eagerly at server startup into Arc<HeightmapGrid>; keep resident for the
   process lifetime. The non-fatal fallback (log warn + return None) in `load_heightmap_optional` handles
   missing files. No lazy loading needed in P3.**

4. **How many micro cells to keep resident simultaneously?**
   **(RESOLVED)** For P3 single-player prototype: current cell + 8 Voronoi neighbors = 9 cells maximum.
   9 cells × ~20KB serialized manifest = ~180KB total. Negligibly small.
   **Decision: keep all 9 in a HashMap<u32, RegionManifest> on the client (rendering path — HashMap is
   acceptable here per PATTERNS.md Determinism Discipline). Evict all on zoom-out (D-04). No LRU overhead
   needed in P3. This satisfies D-03 (seamless adjacent-cell crossing).**

---

## Sources

### Primary (HIGH confidence)
- `server-sim/Cargo.toml` — confirmed crate versions: rstar 0.12, kiddo 5, criterion 0.5, fred 10, postcard 1, geojson 0.24, image 0.25, tokio 1
- `server-sim/src/spatial/rtree.rs` — confirmed rstar 0.12 API usage: `RTree::bulk_load`, `locate_in_envelope_intersecting`, `nearest_neighbor`
- `client-gdext/src/macro_view.rs` — confirmed gdext 0.5 patterns: ArrayMesh, MultiMeshInstance2D, Camera2D, normalize_vert, compute_bbox; contains TODO comment at `nearest_cell` for P3 spatial index replacement
- `server-sim/src/import/heightmap.rs` — confirmed HeightmapGrid::load, height_at_pixel API, 15360×7656 dimensions
- `.planning/phases/03-open-world-streaming-infrastructure/03-CONTEXT.md` — locked decisions D-01 through D-14, canonical references, code context
- `.planning/ROADMAP.md` Phase 3 section — success criteria SC-1 through SC-5, latency budget (<100 ms)
- `CLAUDE.md` — floating-origin mandate, determinism discipline, spatial layering spec, rstar "overkill" note (for static points; used for cell AABBs here not point queries)

### Secondary (MEDIUM confidence)
- `.planning/research/SUMMARY.md §5.7` — R-Tree vs flat-grid layering resolution, Voronoi dual-role confirmation, latency budget cross-cutting risk
- `.planning/research/PITFALLS.md #9` — hot/cold persistence write discipline (applies to RegionManifest cache eviction and lock discipline)
- `.planning/phases/02-network-lockstep-client-bootstrap/02-RESEARCH.md` — confirmed postcard 1.1.3 framing pattern, quinn stream topology, gdext 0.5 patterns

### Tertiary (LOW confidence)
- Floating-origin rebase threshold (250m): derived from f32 epsilon calculation; not verified against Godot-specific rendering precision
- Prefetch lookahead of 3 cells for 95% hit rate: derived from estimated pan speed; needs empirical validation in WORLD-14 benchmark
- PIP test performance (~5 µs per point): from general knowledge of `geo` crate; not benchmarked in this session

---

## Metadata

**Confidence breakdown:**
- Standard Stack (crates): HIGH — all core crates already in Cargo.toml and verified
- Architecture (floating-origin pattern): MEDIUM-HIGH — standard game engine technique; Godot-specific API needs verification
- Architecture (differential R-Tree update): MEDIUM — rstar remove API confirmed in docs.rs; PartialEq constraint design pattern is [ASSUMED]
- Architecture (RegionManifest payload): MEDIUM — payload size estimate is derived; wire format design is sound
- Architecture (prefetch hit rate): LOW — 95% target requires empirical tuning; 3-cell lookahead is a starting hypothesis
- Pitfalls: HIGH — derived from codebase analysis + known streaming architecture patterns

**Research date:** 2026-05-29
**Valid until:** 2026-06-29 (30-day estimate; rstar API is stable; gdext 0.5 may have patch releases)
