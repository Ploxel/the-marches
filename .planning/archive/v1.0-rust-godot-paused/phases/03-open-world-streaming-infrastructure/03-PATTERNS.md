# Phase 3: Open-World Streaming Infrastructure — Pattern Map

**Mapped:** 2026-05-29
**Files analyzed:** 14 new/modified files
**Analogs found:** 14 / 14

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `server-sim/src/spatial/rtree.rs` (EXTEND) | service | CRUD | `server-sim/src/spatial/rtree.rs` | exact (self-extension) |
| `server-sim/src/spatial/hybrid_benchmark.rs` (NEW) | utility | batch | `server-sim/benches/entity_tick.rs` | role-match (criterion pattern) |
| `server-sim/benches/spatial_hybrid.rs` (NEW) | utility | batch | `server-sim/benches/entity_tick.rs` | exact |
| `server-sim/src/streaming/mod.rs` (NEW) | service | request-response | `server-sim/src/net/mod.rs` | role-match |
| `server-sim/src/streaming/coordinator.rs` (NEW) | service | request-response | `server-sim/src/net/server.rs` | role-match |
| `server-sim/src/streaming/manifest.rs` (NEW) | model | request-response | `shared-types/src/wire_protocol.rs` | exact (same struct/serde pattern) |
| `server-sim/src/streaming/terrain_bake.rs` (NEW) | service | file-I/O | `server-sim/src/import/heightmap.rs` | role-match |
| `server-sim/src/streaming/prefetch.rs` (NEW) | service | event-driven | `server-sim/src/net/ingress.rs` | partial-match |
| `server-sim/src/streaming/handover.rs` (NEW) | service | pub-sub | `server-sim/src/net/egress.rs` | partial-match |
| `server-sim/src/import/rivers_export.rs` (NEW) | utility | file-I/O | `server-sim/src/import/cells_export.rs` | exact |
| `shared-types/src/wire_protocol.rs` (EXTEND) | model | request-response | `shared-types/src/wire_protocol.rs` | exact (self-extension) |
| `client-gdext/src/macro_view.rs` (EXTEND) | component | event-driven | `client-gdext/src/macro_view.rs` | exact (self-extension) |
| `client-gdext/src/micro_view.rs` (NEW) | component | request-response | `client-gdext/src/macro_view.rs` | exact |
| `client-gdext/src/floating_origin.rs` (NEW) | utility | transform | `client-gdext/src/macro_view.rs` `normalize_vert` | role-match |
| `client-gdext/src/prefetcher.rs` (NEW) | service | event-driven | `client-gdext/src/net_client.rs` | role-match |

---

## Pattern Assignments

### `server-sim/src/spatial/rtree.rs` (EXTEND — add `owner`, `update_cell_owner`, differential update)

**Analog:** `server-sim/src/spatial/rtree.rs` (self — lines 1–109)

**Existing struct to extend** (lines 17–24):
```rust
pub struct CellEntry {
    pub id: u32,
    pub aabb: AABB<[f64; 2]>,
    pub centroid: [f64; 2],
    // ADD: pub owner: u16,
}
```

**PartialEq pattern to add** (after line 40 — after `PointDistance` impl):
```rust
// PartialEq must match on cell_id ONLY — not on owner (which changes on conquest).
// See RESEARCH.md Pitfall 1: derive would compare owner and cause remove() to return None.
impl PartialEq for CellEntry {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}
```

**Differential update method to add to `WorldRTree`** (after line 108 — `is_empty`):
```rust
/// Update the owner of a cell after Voronoi border mutation (WORLD-11).
/// O(log n) remove + O(log n) insert — does NOT rebuild the tree.
pub fn update_cell_owner(&mut self, cell_id: u32, new_owner: u16) -> bool {
    // O(n) scan — only called on conquest events (not per-tick hot path).
    // For a hot-path variant, maintain a side HashMap<u32, (AABB, centroid)>.
    if let Some(old) = self.inner.iter().find(|e| e.id == cell_id).copied() {
        let probe = CellEntry { id: cell_id, aabb: old.aabb, centroid: old.centroid, owner: old.owner };
        self.inner.remove(&probe);
        self.inner.insert(CellEntry { id: cell_id, aabb: old.aabb, centroid: old.centroid, owner: new_owner });
        true
    } else {
        false
    }
}
```

**Test pattern to add** (copy the existing test module style at lines 111–191):
```rust
#[test]
fn test_differential_update_returns_new_owner() {
    // Build tree, call update_cell_owner, then nearest_cell / locate — verify new owner.
}
```

---

### `server-sim/benches/spatial_hybrid.rs` (NEW — criterion benchmark, WORLD-10)

**Analog:** `server-sim/benches/entity_tick.rs` (lines 1–178)

**Imports pattern** (copy from entity_tick.rs lines 24–31):
```rust
use criterion::{criterion_group, criterion_main, BenchmarkId, Criterion};
use std::time::Duration;
use server_sim::spatial::rtree::{WorldRTree, NormalizedCellSpatial};
use server_sim::spatial::flat_grid::FlatGrid;
```

**Benchmark group pattern** (copy from entity_tick.rs lines 159–175):
```rust
fn bench_spatial_queries(c: &mut Criterion) {
    let cells = make_test_cells_45k(); // generate synthetic 45k cells
    let rtree = WorldRTree::build_from_cells(&cells);
    let flat = FlatGrid::new(0.01);

    let mut group = c.benchmark_group("spatial_hybrid");
    group.sample_size(10);
    group.measurement_time(Duration::from_secs(10));

    group.bench_function("rtree_frustum_1pct", |b| b.iter(|| {
        criterion::black_box(rtree.locate_cells_in_envelope([0.25, 0.25], [0.35, 0.35]))
    }));
    group.bench_function("brute_frustum_1pct", |b| b.iter(|| {
        criterion::black_box(
            cells.iter().filter(|c| {
                c.x_rel >= 0.25 && c.x_rel <= 0.35 && c.y_rel >= 0.25 && c.y_rel <= 0.35
            }).map(|c| c.cell_index).collect::<Vec<_>>()
        )
    }));
    group.bench_function("flatgrid_aoi_r3", |b| b.iter(|| {
        criterion::black_box(flat.aoi_entities(0.5, 0.5, 3))
    }));

    group.finish();
}

criterion_group!(benches, bench_spatial_queries);
criterion_main!(benches);
```

**Cargo.toml addition** (mirror entity_tick.rs [[bench]] entry):
```toml
[[bench]]
name = "spatial_hybrid"
harness = false
```

---

### `server-sim/src/streaming/manifest.rs` (NEW — RegionManifest wire types, WORLD-12)

**Analog:** `shared-types/src/wire_protocol.rs` (lines 1–116)

**Imports pattern** (copy from wire_protocol.rs lines 1–16):
```rust
//! RegionManifest request/response wire types (WORLD-12).
//!
//! Serialized with postcard 1 — same format as TickFrame wire protocol.
//! Float fields are RENDER-side only (not sim paths — float OK per RESEARCH.md P3 note).
```

**Struct/enum pattern** (copy derive style from wire_protocol.rs lines 18–98):
```rust
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RegionManifestRequest {
    pub cell_id: u32,
    pub lod: ManifestLod,
    /// Camera-prefetched neighbor cells (capped at 8 server-side for DoS mitigation).
    pub prefetch_neighbors: Vec<u32>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ManifestLod {
    Region,
    Cell,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RegionManifest {
    pub cell_id: u32,
    pub lod: ManifestLod,
    pub height_samples: HeightGrid,
    pub burg_pins: Vec<BurgPin>,
    pub server_tick: u32,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct HeightGrid {
    pub width: u16,
    pub height: u16,
    /// f32 height in [0,100] (Azgaar scale). Render path — float OK.
    pub samples: Vec<f32>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct BurgPin {
    pub burg_id: u32,
    pub x_cell_rel: f32,
    pub y_cell_rel: f32,
    pub name_idx: u16,
}
```

**Round-trip test pattern** (copy from wire_protocol.rs lines 117–297):
```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn region_manifest_request_roundtrip() {
        let req = RegionManifestRequest { cell_id: 42, lod: ManifestLod::Cell, prefetch_neighbors: vec![43, 44] };
        let bytes = postcard::to_allocvec(&req).expect("serialize");
        let decoded: RegionManifestRequest = postcard::from_bytes(&bytes).expect("deserialize");
        assert_eq!(decoded.cell_id, 42);
    }
}
```

---

### `server-sim/src/streaming/terrain_bake.rs` (NEW — heightmap sampling + polygon clip, WORLD-15)

**Analog:** `server-sim/src/import/heightmap.rs` (lines 1–184)

**Module header pattern** (copy from heightmap.rs lines 1–13):
```rust
//! Terrain bake pipeline: HeightmapGrid → HeightGrid clipped to Voronoi polygon.
//!
//! Called inside `tokio::task::spawn_blocking` — never on the ECS tick thread.
//! See RESEARCH.md Pitfall 3 (manifest bake must not block ECS tick loop).
```

**Core function pattern** (copy HeightmapGrid usage from heightmap.rs lines 51–89):
```rust
use crate::import::heightmap::HeightmapGrid;
use crate::streaming::manifest::HeightGrid;

/// Sample a 64×64 height grid for the given cell, clipped to its Voronoi polygon.
///
/// Runs in a tokio blocking task. Budget: <20 ms on dev hardware (WORLD-15).
pub fn bake_height_grid(
    heightmap: &HeightmapGrid,
    cell_aabb: [f64; 4],           // [min_x, min_y, max_x, max_y] in normalized [0,1]
    cell_polygon: &geo::Polygon,   // Voronoi polygon for point-in-polygon clipping
    resolution: u16,               // 64 recommended
) -> HeightGrid {
    let mut samples = Vec::with_capacity((resolution as usize).pow(2));

    for row in 0..resolution {
        for col in 0..resolution {
            let nx = cell_aabb[0] + (col as f64 / resolution as f64) * (cell_aabb[2] - cell_aabb[0]);
            let ny = cell_aabb[1] + (row as f64 / resolution as f64) * (cell_aabb[3] - cell_aabb[1]);

            // Point-in-polygon test (geo crate Contains trait). ~5 µs per call.
            let inside = cell_polygon.contains(&geo::Point::new(nx, ny));
            let height = if inside {
                // Map normalized [0,1] position → heightmap pixel (Y-flip: row 0 = north).
                let px = (nx * heightmap.width as f64) as u32;
                let py = ((1.0 - ny) * heightmap.height as f64) as u32;  // Y-flip
                heightmap.height_at_pixel(px, py) as f32
            } else {
                0.0
            };
            samples.push(height);
        }
    }

    HeightGrid { width: resolution, height: resolution, samples }
}
```

**Error handling pattern** (copy from heightmap.rs lines 51–75 — anyhow + context):
```rust
// Height loading is non-fatal: wrap in Option<Arc<HeightmapGrid>>.
// If file missing, log warning and return None (coordinator skips bake).
pub fn load_heightmap_optional(path: &std::path::Path) -> Option<std::sync::Arc<HeightmapGrid>> {
    match HeightmapGrid::load(path) {
        Ok(hm) => Some(std::sync::Arc::new(hm)),
        Err(e) => {
            tracing::warn!(err = %e, "Heightmap not loaded — terrain bake will be skipped");
            None
        }
    }
}
```

---

### `server-sim/src/streaming/coordinator.rs` (NEW — StreamingCoordinator tokio task, WORLD-12)

**Analog:** `server-sim/src/net/server.rs` (server accept loop) + `server-sim/src/sim/tick.rs` (lines 62–127 NetworkState pattern)

**Module pattern** (copy from net/egress.rs lines 1–57 — async task with mpsc):
```rust
//! StreamingCoordinator — tokio task that handles RegionManifestRequest messages.
//!
//! Runs independently of the ECS tick loop (see RESEARCH.md Pitfall 3).
//! Communicates with the tick loop via tokio::sync::mpsc channels only.

use tokio::sync::mpsc;
use crate::streaming::manifest::{RegionManifestRequest, RegionManifest};
```

**Async task pattern** (copy from net/egress.rs lines 25–39 — `run_egress` skeleton):
```rust
pub async fn run_streaming_coordinator(
    mut req_rx: mpsc::Receiver<(RegionManifestRequest, mpsc::Sender<RegionManifest>)>,
    rtree: std::sync::Arc<tokio::sync::RwLock<crate::spatial::rtree::WorldRTree>>,
    heightmap: Option<std::sync::Arc<crate::import::heightmap::HeightmapGrid>>,
    redis: Option<fred::clients::RedisClient>,
) {
    while let Some((req, response_tx)) = req_rx.recv().await {
        // 1. Acquire advisory lock for cell (INFRA-05).
        // 2. Fetch cell AABB + polygon from rtree (read lock).
        // 3. spawn_blocking: bake terrain.
        // 4. Build RegionManifest.
        // 5. Release lock, send response.
        let manifest = handle_manifest_request(req, &rtree, &heightmap, &redis).await;
        if let Some(m) = manifest {
            let _ = response_tx.send(m).await;
        }
    }
    tracing::info!("StreamingCoordinator shut down");
}
```

**Error logging pattern** (copy from net/egress.rs lines 27–38):
```rust
// Same warn + break pattern as egress:
if let Err(e) = some_operation().await {
    tracing::warn!(err = %e, "coordinator error — continuing");
    // do not break; coordinator is resilient
}
```

---

### `server-sim/src/streaming/handover.rs` (NEW — INFRA-11 single-node pub/sub)

**Analog:** `server-sim/src/net/egress.rs` (lines 1–57) — tokio channel task pattern

**Channel type pattern** (copy tokio::sync pattern from net/egress.rs):
```rust
//! Single-node cross-worker pub/sub simulation (INFRA-11).
//!
//! Uses tokio::sync::broadcast so all workers receive CellMigrationEvent.
//! In P7, the broadcast channel is replaced by a Redis pub/sub transport
//! without changing the CellMigrationEvent interface.

use tokio::sync::broadcast;

#[derive(Debug, Clone)]
pub struct CellMigrationEvent {
    pub cell_id: u32,
    pub from_worker: u16,
    pub to_worker: u16,
    pub migrated_entity_ids: Vec<u64>,
    pub tick: u32,
}

pub type HandoverBus = broadcast::Sender<CellMigrationEvent>;

pub fn new_handover_bus(capacity: usize) -> (HandoverBus, broadcast::Receiver<CellMigrationEvent>) {
    broadcast::channel(capacity)
}
```

**Subscriber task pattern** (copy from net/egress.rs `run_egress` style):
```rust
/// Subscriber task: drain CellMigrationEvents for one simulated worker.
pub async fn run_handover_subscriber(
    worker_id: u16,
    mut rx: broadcast::Receiver<CellMigrationEvent>,
    // entity_locator: Arc<Mutex<BTreeMap<u64, u16>>> — same pattern as NetworkState fields
) {
    loop {
        match rx.recv().await {
            Ok(event) => {
                // Update EntityLocator for migrated entities.
                tracing::debug!(worker_id, cell_id = event.cell_id, "CellMigrationEvent received");
            }
            Err(broadcast::error::RecvError::Lagged(n)) => {
                tracing::warn!(worker_id, lagged = n, "handover subscriber lagged — messages dropped");
            }
            Err(broadcast::error::RecvError::Closed) => {
                tracing::info!(worker_id, "handover bus closed");
                break;
            }
        }
    }
}
```

---

### `server-sim/src/import/rivers_export.rs` (NEW — rivers/routes binary export, D-09/D-10)

**Analog:** `server-sim/src/import/cells_export.rs` (lines 1–117) — exact pattern

**Module header** (copy from cells_export.rs lines 1–21):
```rust
// f32 coordinate export for client rendering — not used in simulation paths
#![allow(clippy::float_arithmetic)]

//! Rivers and routes geometry export for the client rendering pipeline.
//!
//! Exports `rivers.bin` and `routes.bin` at server startup.
//! Format: postcard-serialized Vec<RiverExport> / Vec<RouteExport>.
//! Coordinate space: same normalized [0,1] with Y-flip as cells.bin (CONTEXT.md constraint).
```

**Struct pattern** (copy from cells_export.rs lines 28–45):
```rust
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RiverExport {
    pub river_id: u32,
    /// Discharge value from Azgaar GeoJSON (field "discharge", "flow", or "width" — inspect GeoJSON).
    /// Parsed from the numeric property at export time (D-09). Falls back to 1.0 if field absent.
    pub discharge: f32,
    /// Vertices in normalized [0,1] world space with Y-flip applied server-side.
    /// Same coordinate space as CellExport.polygon_vertices so client layers align.
    pub vertices: Vec<[f32; 2]>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RouteExport {
    pub route_id: u32,
    pub route_type: u8,   // 0=Road, 1=SeaRoute, 2=River (matches Azgaar type field)
    pub vertices: Vec<[f32; 2]>,
}
```

**Export function pattern** (copy from cells_export.rs lines 59–117 — exact same shape):
```rust
/// Export river geometry to a binary `rivers.bin` file.
pub fn export_rivers_bin(
    rivers: &[crate::import::geojson::RiverFeature],
    bbox_min: [f64; 2],
    bbox_span_max: f64,    // the uniform scale denominator (same as macro_view scale_uniform)
    output_path: &std::path::Path,
) -> anyhow::Result<()> {
    let exports: Vec<RiverExport> = rivers
        .iter()
        .map(|r| {
            let vertices: Vec<[f32; 2]> = r.points.iter().map(|&[x, y]| {
                // Apply SAME transform as normalize_vert in macro_view.rs:
                //   render_x = (x - bbox_min[0]) * scale
                //   render_y = (bbox_max_y - y) * scale   ← Y-flip
                let scale = 8192.0_f64 / bbox_span_max;  // WORLD_SCALE / span
                let max_y = bbox_min[1] + bbox_span_max;
                [(( x - bbox_min[0]) * scale) as f32,
                 ((max_y - y) * scale) as f32]
            }).collect();
            // D-09: parse actual discharge from Azgaar GeoJSON (field may be "discharge", "flow", or "width")
            // Inspect Mapa/*.geojson properties before choosing field name; fall back to 1.0 if absent.
            let discharge = r.discharge.unwrap_or(1.0);  // RiverFeature must carry discharge: Option<f32>
            RiverExport { river_id: r.river_id, discharge, vertices }
        })
        .collect();

    let encoded = postcard::to_allocvec(&exports)
        .map_err(|e| anyhow::anyhow!("Failed to serialize rivers: {}", e))?;
    std::fs::write(output_path, &encoded)
        .map_err(|e| anyhow::anyhow!("Failed to write rivers.bin to {:?}: {}", output_path, e))?;
    tracing::info!(path = %output_path.display(), count = exports.len(), bytes = encoded.len(), "rivers.bin exported");
    Ok(())
}
```

**GeoJSON parsing pattern:** `geojson.rs` already has `parse_rivers_geojson` (lines 147–197). Rivers export calls that function; no duplicate parser needed.

---

### `shared-types/src/wire_protocol.rs` (EXTEND — add RegionManifestRequest/RegionManifest variants)

**Analog:** `shared-types/src/wire_protocol.rs` (lines 1–116 — self-extension)

**Addition point:** Add `RegionManifestRequest`, `RegionManifest`, `HeightGrid`, `BurgPin`, `ManifestLod` after line 98 (after `ReplayFrame`). Use the same derive pattern:
```rust
// Same derive line as all other wire types:
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
```

**Inline serde path rule** (established convention from wire_protocol.rs line 13):
```
// CONVENTION: use `serde::Serialize` / `serde::Deserialize` inline — NOT `use serde::*`
```

---

### `client-gdext/src/macro_view.rs` (EXTEND — LOD tiers, zoom FSM, rivers overlay)

**Analog:** `client-gdext/src/macro_view.rs` (self — lines 1–744)

**State additions** (extend the `MacroView` struct at lines 108–143):
```rust
// ADD to MacroView struct:
lod_tier: LodTier,
zoom_micro_threshold: f32,  // = MICRO_ZOOM_THRESHOLD constant

// ADD enum before struct:
#[derive(Debug, Clone, Copy, PartialEq)]
enum LodTier {
    World,
    Region,
    Micro,
    TransitioningToMicro,
}
```

**process() extension** (extend lines 182–185 `process` method):
```rust
fn process(&mut self, delta: f64) {
    self.poll_net_events();
    self.keyboard_pan(delta);
    self.check_zoom_transition();  // ADD: LOD FSM check each frame
}
```

**Zoom FSM pattern** (from RESEARCH.md Pattern code + macro_view zoom pattern lines 210–229):
```rust
const MICRO_ZOOM_THRESHOLD: f32 = 1.5;  // CANONICAL: matches UI-SPEC Tier 3 (zoom > 1.5). Do NOT use 4.0.

fn check_zoom_transition(&mut self) {
    match self.lod_tier {
        LodTier::World | LodTier::Region => {
            if self.zoom_level > MICRO_ZOOM_THRESHOLD {
                self.request_micro_entry();
                self.lod_tier = LodTier::TransitioningToMicro;
            }
        }
        LodTier::Micro => {
            if self.zoom_level < MICRO_ZOOM_THRESHOLD * 0.8 {  // hysteresis
                self.exit_micro();
                self.lod_tier = LodTier::World;
            }
        }
        LodTier::TransitioningToMicro => { /* wait for RegionManifest */ }
    }
}
```

**Rivers overlay build pattern** (copy `build_cell_mesh` lines 293–347 — same ArrayMesh fan-triangulation, but polylines use `PrimitiveType::LINE_STRIP`):
```rust
// Rivers use the same surface_arrays VarArray(13) pattern as build_cell_mesh.
// Only the PrimitiveType changes: TRIANGLES → LINE_STRIP.
// normalize_vert is called identically — rivers are in the same coordinate space.
fn build_rivers_overlay(&mut self, rivers: &[RiverExport]) {
    for river in rivers {
        let verts: Vec<Vector2> = river.vertices.iter()
            .map(|&[x, y]| Vector2::new(x, y))  // already normalized server-side
            .collect();
        // Same VarArray surface pattern, PrimitiveType::LINE_STRIP
        // Width: set line width or use a thin quad strip proportional to river.discharge
    }
}
```

**nearest_cell replacement** (RESEARCH.md Pitfall 6 — replace linear scan at lines 651–672):
```rust
// P3: replace the linear scan with WorldRTree nearest_cell() call via the server
// OR a client-side centroid k-d lookup.
// The TODO comment at line 654 is the exact hook point.
```

---

### `client-gdext/src/micro_view.rs` (NEW — micro scene GodotClass, CLIENT-06)

**Analog:** `client-gdext/src/macro_view.rs` (lines 1–744) — exact pattern copy with micro-specific changes

**GodotClass struct pattern** (copy MacroView struct lines 108–143, change base to Node2D):
```rust
#[derive(GodotClass)]
#[class(base=Node2D)]
pub struct MicroView {
    base: Base<Node2D>,
    /// The cell currently displayed (set on RegionManifest receipt).
    cell_id: Option<u32>,
    /// FloatingOrigin for this micro view session.
    floating_origin: crate::floating_origin::FloatingOrigin,
    /// The terrain ArrayMesh node built from height_samples.
    terrain_built: bool,
}
```

**INode2D impl pattern** (copy MacroView lines 146–250 init/ready/process/unhandled_input):
```rust
#[godot_api]
impl INode2D for MicroView {
    fn init(base: Base<Node2D>) -> Self { ... }
    fn ready(&mut self) { ... }
    fn process(&mut self, delta: f64) {
        self.check_rebase();  // floating origin rebase each frame
    }
}
```

**Terrain mesh build pattern** (copy `build_cell_mesh` lines 293–347 — same ArrayMesh + VarArray(13) + PrimitiveType::TRIANGLES, but from HeightGrid samples not polygon vertices):
```rust
// Build ArrayMesh from HeightGrid (64×64 grid → 63×63 quads → 2 triangles each).
// Same surface_arrays VarArray::new() resize(13) pattern.
// Same add_surface_from_arrays call.
// normalize_vert equivalent: apply FloatingOrigin.to_render() to each grid point.
fn build_terrain_mesh(&mut self, height_grid: &HeightGrid) {
    // Same vertex/color Vec pattern as build_cell_mesh lines 295-315
    let mut vertices: Vec<Vector2> = Vec::new();
    // Fan-triangulation replaced by grid triangulation: 2 triangles per quad
    // ...
    // Same VarArray + ArrayMesh creation as lines 323-346
}
```

**Binary load pattern** (copy `load_cells_bin` lines 253–291 — same res:// path discovery + postcard decode):
```rust
fn load_manifest_from_bytes(&self, data: &[u8]) -> Option<RegionManifest> {
    match postcard::from_bytes::<RegionManifest>(data) {
        Ok(m) => Some(m),
        Err(e) => {
            tracing::error!(err = %e, "RegionManifest decode failed");
            None
        }
    }
}
```

---

### `client-gdext/src/floating_origin.rs` (NEW — FloatingOrigin struct, WORLD-13)

**Analog:** `client-gdext/src/macro_view.rs` `normalize_vert` (lines 383–389) + `compute_bbox` (lines 351–379)

**normalize_vert is the conceptual ancestor** (lines 383–389):
```rust
// THIS is the pattern to extend into a stateful FloatingOrigin:
fn normalize_vert(&self, x: f32, y: f32) -> Vector2 {
    let max_y = self.bbox_min.y + self.bbox_span.y;
    Vector2::new(
        (x - self.bbox_min.x) * self.scale_uniform,
        (max_y - y) * self.scale_uniform,
    )
}
// FloatingOrigin.to_render() is the same transform but:
//  - origin is f64 (not f32) for 13,000 km precision
//  - origin moves dynamically with the camera (not fixed to bbox_min)
//  - result is f32 offset (not absolute world position)
```

**Core struct** (no analog — use RESEARCH.md Pattern 1 directly):
```rust
pub struct FloatingOrigin {
    /// World-space render origin in f64 (camera center in meters at 1:1 scale).
    pub origin: [f64; 2],
    /// Rebase threshold: 250.0 m (sub-mm f32 precision at micro scale).
    pub rebase_threshold: f64,
}

impl FloatingOrigin {
    pub fn to_render(&self, world_pos: [f64; 2]) -> [f32; 2] {
        [(world_pos[0] - self.origin[0]) as f32,
         (world_pos[1] - self.origin[1]) as f32]
    }
    pub fn needs_rebase(&self, camera_world_pos: [f64; 2]) -> bool {
        let dx = camera_world_pos[0] - self.origin[0];
        let dy = camera_world_pos[1] - self.origin[1];
        (dx * dx + dy * dy).sqrt() > self.rebase_threshold
    }
    pub fn rebase_to(&mut self, new_origin: [f64; 2]) {
        self.origin = new_origin;
    }
}
```

**Test pattern** (copy test module style from flat_grid.rs lines 114–168):
```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floating_origin_precision_at_13000km() {
        // Place origin at 0, move to 13,000,000 m from world origin.
        // Assert to_render delta for a 1.0m movement is within 0.5 pixel at expected render scale.
    }

    #[test]
    fn needs_rebase_triggers_at_threshold() {
        let fo = FloatingOrigin { origin: [0.0, 0.0], rebase_threshold: 250.0 };
        assert!(!fo.needs_rebase([249.9, 0.0]));
        assert!(fo.needs_rebase([251.0, 0.0]));
    }
}
```

---

### `client-gdext/src/prefetcher.rs` (NEW — CameraPrefetcher, WORLD-14)

**Analog:** `client-gdext/src/net_client.rs` (lines 1–447) — client-side stateful service

**GodotClass struct pattern** (copy NetClient struct lines 48–70 — base + runtime + channel):
```rust
// Prefetcher is NOT a GodotClass — it is a plain Rust struct owned by MacroView/MicroView.
// No GodotClass derive needed; MacroView calls prefetcher.update() in process().
pub struct CameraPrefetcher {
    /// Smoothed camera velocity in world units/second (f64, exponential moving average).
    velocity: [f64; 2],
    /// Cells already requested — prevents duplicate manifest requests.
    /// Use HashSet (not BTreeSet) — no determinism requirement on the client.
    requested: std::collections::HashSet<u32>,
    /// Lookahead time in seconds (recommended: 1.5–2.0 s).
    lookahead_secs: f64,
    /// Max in-flight manifest requests (DoS guard per RESEARCH.md Pitfall 7).
    max_in_flight: usize,
    in_flight: usize,
}
```

**process()-style update method** (copy NetClient process() lines 114–143 pattern):
```rust
impl CameraPrefetcher {
    pub fn update(
        &mut self,
        camera_world_pos: [f64; 2],
        delta_secs: f64,
        centroid_lookup: &[Vector2],        // from MacroView
        action_tx: &std::sync::mpsc::SyncSender<ActionFrame>,  // same sender as NetClient
    ) {
        // 1. EMA velocity update (same pattern as NetClient tick counter).
        // 2. Predict future pos: camera_world_pos + velocity * lookahead_secs.
        // 3. Find cells overlapping predicted frustum (WorldRTree or centroid_lookup linear scan).
        // 4. For each new cell: if in_flight < max_in_flight AND not in requested: emit request.
        // 5. Evict stale entries from requested (cells >3 cells behind camera).
    }
}
```

**Channel send pattern** (copy send_move lines 204–222 from net_client.rs):
```rust
// Same try_send + warn pattern as NetClient.send_move():
if let Err(e) = action_tx.try_send(prefetch_frame) {
    tracing::warn!(err = %e, "prefetcher: action channel full — prefetch dropped");
}
```

---

## Shared Patterns

### Postcard Wire Serialization
**Source:** `server-sim/src/import/cells_export.rs` lines 103–116 + `server-sim/src/net/egress.rs` lines 41–57
**Apply to:** `manifest.rs`, `rivers_export.rs`, `coordinator.rs`
```rust
// Encode:
let encoded = postcard::to_allocvec(&value)
    .map_err(|e| anyhow::anyhow!("Failed to serialize: {}", e))?;
// Decode:
let value: T = postcard::from_bytes(&bytes)?;
```

### Determinism Discipline (BTreeMap/BTreeSet)
**Source:** `server-sim/src/spatial/flat_grid.rs` lines 20–36 + `server-sim/src/sim/tick.rs` lines 65–117
**Apply to:** All server-sim files with collections that feed world state
```rust
// ALWAYS: BTreeMap, BTreeSet for server sim paths.
// NEVER: HashMap, HashSet in deterministic sim paths.
// Client-side collections (prefetcher, micro_view) may use HashMap (rendering path).
```

### Y-Flip Coordinate Normalization
**Source:** `client-gdext/src/macro_view.rs` `normalize_vert` lines 383–389
**Apply to:** `rivers_export.rs` (server-side), `micro_view.rs` (client-side), `floating_origin.rs`
```rust
// Canonical Y-flip (GeoJSON lat increases upward; screen Y increases down):
let render_x = (x - bbox_min_x) * scale_uniform;
let render_y = (bbox_max_y - y) * scale_uniform;  // Y = max_y - source_y
// rivers_export.rs MUST apply this same transform server-side.
// micro_view.rs terrain uses floating_origin.to_render() which MUST maintain same Y-flip.
```

### tracing::warn/info/error Logging (No println!)
**Source:** `server-sim/src/net/egress.rs` lines 28–38, `client-gdext/src/macro_view.rs` lines 279–290
**Apply to:** All new server-sim files, all new client files
```rust
// Server: tracing::info!, tracing::warn!, tracing::error!
// Client: godot_print! for Godot-visible output; tracing::info! for structured logs
//         (no tracing subscriber on client — godot_print! is the visible log)
```

### anyhow Error Propagation
**Source:** `server-sim/src/import/heightmap.rs` lines 14–17, `server-sim/src/import/cells_export.rs` lines 60–64
**Apply to:** `terrain_bake.rs`, `rivers_export.rs`, `coordinator.rs`
```rust
use anyhow::Context as _;
// Pattern: .with_context(|| format!("Failed to ... at {:?}", path))?
// Return type: anyhow::Result<T>
```

### tokio::sync::mpsc Channel for Task Communication
**Source:** `server-sim/src/net/egress.rs` lines 18–39 + `server-sim/src/sim/tick.rs` lines 78–117
**Apply to:** `coordinator.rs`, `handover.rs`
```rust
// Coordinator receives requests via: mpsc::Receiver<(RegionManifestRequest, mpsc::Sender<RegionManifest>)>
// Same bounded channel pattern as egress (mpsc::channel):
let (tx, rx) = tokio::sync::mpsc::channel::<T>(CAPACITY);
// Non-blocking try_send with warn on full:
match tx.try_send(value) {
    Ok(_) => {}
    Err(tokio::sync::mpsc::error::TrySendError::Full(_)) => tracing::warn!(...),
    Err(tokio::sync::mpsc::error::TrySendError::Closed(_)) => { break; }
}
```

### spawn_blocking for CPU-Bound Work
**Source:** RESEARCH.md Pattern 9 code + Pitfall 3 explanation
**Apply to:** `coordinator.rs` (calls terrain_bake.rs)
```rust
// CRITICAL: terrain bake must NOT run on the async executor thread.
// Always wrap in spawn_blocking:
let bake_result = tokio::task::spawn_blocking(move || {
    bake_height_grid(&heightmap, cell_aabb, &cell_polygon, 64)
}).await?;
// The .await here is inside the StreamingCoordinator task (NOT the ECS tick thread).
```

### GodotClass Pattern (gdext 0.5)
**Source:** `client-gdext/src/macro_view.rs` lines 107–165
**Apply to:** `micro_view.rs`
```rust
#[derive(GodotClass)]
#[class(base=Node2D)]
pub struct MicroView { base: Base<Node2D>, /* fields */ }

#[godot_api]
impl INode2D for MicroView {
    fn init(base: Base<Node2D>) -> Self { Self { base, /* defaults */ } }
    fn ready(&mut self) { /* setup */ }
    fn process(&mut self, delta: f64) { /* per-frame logic */ }
}

#[godot_api]
impl MicroView {
    // Public #[func] methods callable from GDScript
}
```

### ArrayMesh Build Pattern (gdext 0.5)
**Source:** `client-gdext/src/macro_view.rs` `build_cell_mesh` lines 293–347
**Apply to:** `micro_view.rs` terrain mesh build
```rust
// The exact VarArray surface_arrays pattern — do not deviate:
let mut surface_arrays = VarArray::new();
surface_arrays.resize(13, &Variant::nil());
let verts_packed: PackedVector2Array = vertices.iter().cloned().collect();
surface_arrays.set(0, &verts_packed.to_variant());
let colors_packed: PackedColorArray = colors.iter().cloned().collect();
surface_arrays.set(3, &colors_packed.to_variant());
let mut array_mesh = ArrayMesh::new_gd();
array_mesh.add_surface_from_arrays(
    godot::classes::mesh::PrimitiveType::TRIANGLES,
    &surface_arrays,
);
```

---

## No Analog Found

All files have usable analogs. No file required pure-RESEARCH.md-only patterns.

| File | Note |
|---|---|
| `client-gdext/src/floating_origin.rs` | `normalize_vert` in macro_view.rs is a conceptual ancestor but FloatingOrigin is a new abstraction. Use RESEARCH.md Pattern 1 for the actual struct; copy test style from flat_grid.rs. |
| `server-sim/src/streaming/handover.rs` (INFRA-11) | No broadcast-channel pattern exists yet in the codebase. Copy mpsc channel style from egress.rs; replace mpsc with tokio::sync::broadcast. |

---

## Metadata

**Analog search scope:** `server-sim/src/`, `server-sim/benches/`, `client-gdext/src/`, `shared-types/src/`
**Files scanned:** 15 Rust source files read in full
**Pattern extraction date:** 2026-05-29
