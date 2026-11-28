---
phase: 03-open-world-streaming-infrastructure
plan: 01
subsystem: infra
tags: [rstar, rtree, postcard, geojson, criterion, benchmark, wire-protocol, spatial]

# Dependency graph
requires:
  - phase: 02-network-lockstep-client-bootstrap
    provides: shared-types wire_protocol.rs pattern, postcard serialization, server-sim import pipeline
  - phase: 01-ecs-core-determinism
    provides: WorldRTree (rstar 0.12), FlatGrid, NormalizedCellSpatial, CellEntry, import pipeline
provides:
  - ManifestLod, RegionManifestRequest, HeightGrid, BurgPin, RegionManifest types in shared-types
  - CellEntry.owner field + hand-implemented PartialEq (cell_id only)
  - WorldRTree.update_cell_owner() differential remove+reinsert (WORLD-11)
  - WorldRTree.owner_of() lookup helper
  - RiverFeature.discharge field parsed from Azgaar "discharge" GeoJSON property (D-09)
  - RouteFeature struct + parse_routes_geojson() using "group" field
  - RiverExport, RouteExport structs with Y-flip normalization
  - export_rivers_bin(), export_routes_bin() binary export functions
  - server-sim/benches/spatial_hybrid.rs criterion benchmark (WORLD-10)
  - geo = "0.28" dependency added (Task 0 approved)
affects:
  - 03-02 streaming coordinator (RegionManifest types)
  - 03-03 client micro view (HeightGrid, BurgPin)
  - server-sim main.rs (export_rivers_bin / export_routes_bin call sites)

# Tech tracking
tech-stack:
  added: [geo 0.28]
  patterns:
    - Hand-implement PartialEq on R-Tree entries by ID only (Pitfall 1 guard)
    - Differential R-Tree update: copy entry before mutable borrow (Rust borrow-checker)
    - Azgaar Routes GeoJSON uses "group" property (not "type") for route categorization
    - Y-flip normalization: render_y = (bbox_max_y - source_y) * scale (same as macro_view.rs normalize_vert)

key-files:
  created:
    - server-sim/src/import/rivers_export.rs
    - server-sim/benches/spatial_hybrid.rs
  modified:
    - shared-types/src/wire_protocol.rs
    - server-sim/src/spatial/rtree.rs
    - server-sim/src/import/geojson.rs
    - server-sim/src/import/mod.rs
    - server-sim/Cargo.toml

key-decisions:
  - "Azgaar Routes GeoJSON uses 'group' property (not 'type') for route categorization — Roads, SeaRoutes, Trails discovered by inspecting actual GeoJSON"
  - "CellEntry derives Debug + Clone + Copy but NOT PartialEq — PartialEq hand-implemented by cell_id only (Pitfall 1: derived would break rstar::remove)"
  - "update_cell_owner copies old entry before mutable borrow to satisfy Rust borrow checker"
  - "geo = 0.28 added as approved dependency (Task 0 human-verify checkpoint resolved)"

patterns-established:
  - "Pattern: R-Tree differential update — copy entry values, release immutable borrow, then mutably remove+insert"
  - "Pattern: route_type encoding 0=roads, 1=searoutes, 2=trails, 3=other"
  - "Pattern: discharge falls back to 1.0 when Azgaar property absent"

requirements-completed: [WORLD-10, WORLD-11, WORLD-12]

# Metrics
duration: 35min
completed: 2026-05-29
---

# Phase 03 Plan 01: Open-World Streaming Infrastructure Foundation Summary

**RegionManifest wire types (postcard round-trip), WorldRTree differential conquest update (WORLD-11), rivers/routes binary export pipeline with Y-flip normalization (D-09/D-10), and criterion spatial benchmark scaffold (WORLD-10)**

## Performance

- **Duration:** ~35 min
- **Started:** 2026-05-29
- **Completed:** 2026-05-29
- **Tasks:** 2 (Task 0 pre-resolved; Tasks 1-2 executed)
- **Files modified:** 7

## Accomplishments

- RegionManifestRequest, RegionManifest, HeightGrid, BurgPin, ManifestLod types added to shared-types with full postcard round-trip test coverage
- WorldRTree.update_cell_owner() implements differential O(n-scan) + O(log n) remove+insert — no full rebuild on conquest events (WORLD-11 closed)
- CellEntry PartialEq hand-implemented by cell_id only, guarding against rstar::remove failure when owner field changes (Pitfall 1)
- RiverFeature extended with discharge: Option<f32> parsed from Azgaar "discharge" GeoJSON property; RouteFeature + parse_routes_geojson added (using actual "group" field)
- rivers_export.rs exports RiverExport/RouteExport with identical Y-flip normalization to macro_view.rs normalize_vert
- spatial_hybrid benchmark compiles with rtree_frustum_1pct, brute_frustum_1pct, flatgrid_aoi_r3 groups

## Task Commits

1. **Task 0 (pre-approved):** geo = "0.28" approved by user — no separate commit
2. **Task 1: RegionManifest wire types + R-Tree differential update** - `8d32c2f` (feat)
3. **Task 2: Rivers/routes export pipeline + benchmark scaffold** - `d8b3538` (feat)

## Files Created/Modified

- `shared-types/src/wire_protocol.rs` — Added ManifestLod, RegionManifestRequest, HeightGrid, BurgPin, RegionManifest types; 2 new postcard round-trip tests
- `server-sim/src/spatial/rtree.rs` — Added owner: u16 to CellEntry, hand-impl PartialEq by cell_id, update_cell_owner(), owner_of(); 3 new unit tests
- `server-sim/src/import/geojson.rs` — Extended RiverFeature with discharge; added RouteFeature + parse_routes_geojson
- `server-sim/src/import/rivers_export.rs` — Created: RiverExport, RouteExport, export_rivers_bin, export_routes_bin; 5 unit tests
- `server-sim/src/import/mod.rs` — Added pub mod rivers_export
- `server-sim/benches/spatial_hybrid.rs` — Created: criterion benchmark with 45k synthetic cells
- `server-sim/Cargo.toml` — Added geo = "0.28", [[bench]] spatial_hybrid entry

## Decisions Made

- Azgaar Routes GeoJSON uses "group" (not "type") for route categorization — discovered by inspecting `Mapa/Eryndor Routes 2026-05-29-12-20.geojson`. Groups are "roads", "searoutes", "trails".
- CellEntry derives `Debug + Clone + Copy` but NOT PartialEq — the hand-implementation compares by cell_id only, which is the required behavior for rstar::remove to work after owner field changes.
- The borrow-checker issue in update_cell_owner required copying found entry before the mutable borrow: `.find().copied()` releases the immutable borrow before `remove()` + `insert()`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Borrow checker conflict in update_cell_owner**
- **Found during:** Task 1 (rtree.rs)
- **Issue:** `self.inner.iter().find(...)` holds immutable borrow of `self.inner`, which conflicts with the subsequent `self.inner.remove()` mutable borrow
- **Fix:** Split into two steps: `.find().copied()` (releases iterator/borrow) then `remove()` + `insert()`
- **Files modified:** server-sim/src/spatial/rtree.rs
- **Verification:** cargo test -- rtree passes all 7 tests
- **Committed in:** 8d32c2f

**2. [Rule 2 - Missing Critical] Added Debug + Clone + Copy derives to CellEntry**
- **Found during:** Task 1 (test compilation)
- **Issue:** assert_ne! in PartialEq test requires Debug; update_cell_owner pattern requires Copy to extract values before mutable borrow
- **Fix:** Added `#[derive(Debug, Clone, Copy)]` to CellEntry struct
- **Files modified:** server-sim/src/spatial/rtree.rs
- **Verification:** Compiles and all tests pass
- **Committed in:** 8d32c2f

**3. [Rule 1 - Bug] Routes GeoJSON uses "group" not "type"**
- **Found during:** Task 2 (inspecting Mapa/Eryndor Routes GeoJSON)
- **Issue:** Plan specified "type" property for route categorization, but actual Azgaar Routes GeoJSON uses "group" (values: "roads", "searoutes", "trails")
- **Fix:** parse_routes_geojson extracts "group" property; encode_route_type maps group strings to u8
- **Files modified:** server-sim/src/import/geojson.rs, server-sim/src/import/rivers_export.rs
- **Verification:** test_routes_bin_roundtrip passes
- **Committed in:** d8b3538

---

**Total deviations:** 3 auto-fixed (1 blocking borrow-checker bug, 1 missing derive, 1 data-shape bug)
**Impact on plan:** All auto-fixes necessary for correctness. No scope creep.

## Issues Encountered

- cargo bench --no-run flag is passed to the criterion binary (not cargo itself) and is unrecognized — used `cargo check --benches` instead to verify benchmark compilation. The actual bench profile compiled cleanly.

## Known Stubs

None — no placeholder data or stub implementations. All functions produce real output.

## Threat Flags

None — no new network endpoints, auth paths, or trust boundaries introduced beyond those documented in the plan's threat model (T-03-01 through T-03-SC).

## Next Phase Readiness

- RegionManifest wire types are complete and ready for the streaming coordinator (Plan 03-02)
- WorldRTree.update_cell_owner() is ready for the conquest event handler
- export_rivers_bin / export_routes_bin need to be wired into server-sim/main.rs startup sequence (next plan)
- geo = "0.28" is available for terrain_bake.rs polygon Contains trait (Plan 03-02)

---
*Phase: 03-open-world-streaming-infrastructure*
*Completed: 2026-05-29*

## Self-Check: PASSED

- shared-types/src/wire_protocol.rs: FOUND
- server-sim/src/spatial/rtree.rs: FOUND
- server-sim/src/import/rivers_export.rs: FOUND
- server-sim/benches/spatial_hybrid.rs: FOUND
- Commit 8d32c2f: FOUND
- Commit d8b3538: FOUND
