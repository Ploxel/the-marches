---
phase: 03-open-world-streaming-infrastructure
plan: 03
subsystem: client
tags: [godot, gdext, lod, streaming, rivers, routes, floating-origin, macro-view, zoom-fsm]

# Dependency graph
requires:
  - phase: 03-01
    provides: RegionManifestRequest/ManifestLod types in shared-types wire_protocol
  - phase: 02-network-lockstep-client-bootstrap
    provides: MacroView base implementation, NetClient action channel, cells.bin pipeline
provides:
  - FloatingOrigin struct (pure Rust, f64-precision, 250m rebase threshold, WORLD-13)
  - MacroView LodTier FSM (World/Region/Micro/TransitioningToMicro, D-12)
  - check_zoom_transition with MICRO_ZOOM_THRESHOLD=1.5 and 1.2 hysteresis (D-01, CLIENT-06)
  - rivers.bin and routes.bin loader + Line2D polyline overlay (D-09, D-10)
  - BurgPins Node2D group (6px diamonds at Region tier, D-13)
  - BorderLines placeholder Node2D (P4 ownership-border wiring target)
  - NetClient.send_manifest_request for routing ManifestRequest via action channel
  - Unit tests: 5 FSM + 2 nearest_cell (including WARNING G 45k baseline at 851µs)
affects:
  - 03-04 (MicroView in Wave 3 — consumes FloatingOrigin and request_micro_entry hook)
  - 03-02 (server-side ManifestRequest routing BLOCKER D — wires ingress arm)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "LOD tier FSM: check_zoom_transition called each process() frame; state machine over LodTier enum"
    - "Multi-path binary loader: res:// → exe dir → cwd (same as load_cells_bin pattern)"
    - "Non-fatal overlay loading: missing/malformed rivers.bin/routes.bin logs and skips (T-03-11)"
    - "Micro transition guard: micro_transition_fired flag prevents duplicate RegionManifestRequest (T-03-13)"
    - "Layer visibility groups: Node2D children named RiverLines/RouteLines/BurgPins/BorderLines/RealmLabels toggled by tier"

key-files:
  created:
    - client-gdext/src/floating_origin.rs — FloatingOrigin precision struct (WORLD-13, Task 1)
  modified:
    - client-gdext/src/macro_view.rs — LodTier FSM, rivers/routes overlay, burg pins, border lines, unit tests
    - client-gdext/src/net_client.rs — send_manifest_request() method
    - shared-types/src/wire_protocol.rs — ClientAction::ManifestRequest(RegionManifestRequest) variant
    - client-gdext/src/lib.rs — pub mod floating_origin

key-decisions:
  - "MICRO_ZOOM_THRESHOLD=1.5 canonical (UI-SPEC Tier 3); LOD_WORLD_MAX=0.20 (UI-SPEC Tier 1)"
  - "Hysteresis on zoom-out: exit micro at 1.5*0.8=1.2 to prevent oscillation (RESEARCH.md Pattern 5)"
  - "nearest_cell O(n) linear scan preserved for P3 — WARNING G test documents 851µs on 45k, within 50ms budget"
  - "BorderLines is a P3 placeholder Node2D — full ownership-border rendering wired in P4 via delta-event tracking"
  - "Sea routes rendered at alpha 0.40 (P3 approximation); dashed rendering is P4 visual polish per UI-SPEC"
  - "ManifestRequest routed via existing action channel (not a new dedicated channel) — simpler P3 approach per RESEARCH.md"

patterns-established:
  - "LOD FSM pattern: match self.lod_tier with guard flags — call check_zoom_transition() in process()"
  - "Overlay loader pattern: load_overlay_bin() shared helper, non-fatal, same multi-path discovery as load_cells_bin"
  - "send_manifest_request: Rust-only method on NetClient (no #[func]) wrapping ClientAction::ManifestRequest"

requirements-completed: [WORLD-10, WORLD-13, CLIENT-06]

# Metrics
duration: ~35min
completed: 2026-05-30
---

# Phase 03 Plan 03: FloatingOrigin + MacroView LOD tier FSM + rivers/routes overlay Summary

**LodTier FSM in MacroView with MICRO_ZOOM_THRESHOLD=1.5, rivers/routes Line2D overlays, burg diamond pins, and RegionManifestRequest firing at zoom-in — with FloatingOrigin precision module (sub-meter f32 at 13,000 km)**

## Performance

- **Duration:** ~35 min (continuation from interrupted session)
- **Started:** 2026-05-30 (continuation)
- **Completed:** 2026-05-30
- **Tasks:** 2 (Task 1 was committed by prior session; Task 2 completed in this session)
- **Files modified:** 4

## Accomplishments

- FloatingOrigin struct (Task 1, committed d97f2f0): pure Rust f64-precision module with 250m rebase threshold; 4 precision tests pass including sub-meter f32 accuracy at 13,000 km world scale (WORLD-13)
- LodTier FSM (Task 2): World / Region / TransitioningToMicro / Micro states with MICRO_ZOOM_THRESHOLD=1.5 and 1.2 hysteresis — check_zoom_transition() runs each frame, fires RegionManifestRequest exactly once per zoom-in event (T-03-13 duplicate guard)
- Rivers/routes overlays: load_and_build_rivers() and load_and_build_routes() decode rivers.bin/routes.bin via postcard; Line2D polylines with river color #5B8DB8 (width = discharge.clamp(1,6)) and road color #C8A87A; sea routes at 0.40 alpha (D-09/D-10)
- BurgPins: 6px diamond markers at centroids, grouped under "BurgPins" Node2D, visible only at Region tier (D-13)
- 7 unit tests: FSM transitions, hysteresis, nearest_cell regression, and WARNING G 45k baseline (851µs — within 50ms budget confirming SC-1 adequacy for low-frequency zoom events)

## Task Commits

1. **Task 1: FloatingOrigin module (WORLD-13)** - `d97f2f0` (feat — committed by prior session)
2. **Task 2: MacroView LOD FSM + rivers/routes overlay + LOD label layers** - `2df5dbf` (feat)

**Plan metadata:** (see below — docs commit)

## Files Created/Modified

- `client-gdext/src/floating_origin.rs` — FloatingOrigin struct: to_render, needs_rebase, rebase_to; 4 precision tests (WORLD-13)
- `client-gdext/src/lib.rs` — pub mod floating_origin added
- `client-gdext/src/macro_view.rs` — LodTier enum, FSM methods, rivers/routes loaders, burg pins, border lines placeholder, 7 unit tests, init() defaults for new fields, process()/ready() extensions
- `client-gdext/src/net_client.rs` — send_manifest_request() Rust method for ManifestRequest ActionFrame routing
- `shared-types/src/wire_protocol.rs` — ClientAction::ManifestRequest(RegionManifestRequest) variant added

## Decisions Made

- Routing ManifestRequest via existing action channel rather than a new dedicated channel — simpler P3 approach (fewer moving parts; RESEARCH.md note "simpler, avoids new channel in net_client.rs")
- nearest_cell O(n) linear scan preserved for P3 with WARNING G documented baseline; P4 will replace with client-side centroid k-d tree (RESEARCH.md Pitfall 6)
- BorderLines is a P3 placeholder Node2D — full ownership-border rendering via delta-event tracking is a P4 enhancement (plan notes this explicitly)
- Sea routes: alpha 0.40 approximation in P3; dashed rendering (Godot Line2D does not support dashes natively) is P4 visual polish

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] MacroView.init() missing initialization for new LOD fields**
- **Found during:** Task 2 (starting implementation)
- **Issue:** The prior session had added the struct fields but the `init()` method did not initialize them — would have caused a Rust compile error (uninitialized fields in struct literal)
- **Fix:** Added all new field initializers in `init()`: `lod_tier: LodTier::World`, `micro_transition_fired: false`, `rivers_built: false`, `routes_built: false`, `burg_pins_built: false`, `border_lines_built: false`, `cached_action_tx: None`, `action_tick: 0`
- **Files modified:** client-gdext/src/macro_view.rs
- **Committed in:** 2df5dbf (Task 2 commit)

**2. [Rule 2 - Missing Critical] Added send_manifest_request() to NetClient**
- **Found during:** Task 2 (implementing request_micro_entry)
- **Issue:** request_micro_entry() needed to route ManifestRequest through NetClient but no such method existed on the public API
- **Fix:** Added `send_manifest_request(req, tick)` method to NetClient — wraps RegionManifestRequest in ClientAction::ManifestRequest ActionFrame and sends via action_tx channel
- **Files modified:** client-gdext/src/net_client.rs
- **Committed in:** 2df5dbf (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (both Rule 2 — missing critical functionality to complete planned behavior)
**Impact on plan:** Both fixes were necessary for compilable, correct implementation. No scope creep.

## Known Stubs

- **BorderLines Node2D (client-gdext/src/macro_view.rs, build_border_lines)**: Empty placeholder container. Political border rendering via delta-event owner tracking is documented as P4 enhancement. The Node2D is wired into update_lod_visibility visibility toggling — the infrastructure is correct; only the border geometry population is deferred. This does NOT prevent the plan's goal (LOD FSM, rivers, routes, burg pins all functional).

## Deferred Human-Verification (Visual)

The plan's visual acceptance criteria require a running Godot client:

1. **Rivers visible at zoom 0.10 (World tier)**: rivers.bin polylines should appear over the cell mesh with discharge-proportional widths (#5B8DB8). DEFERRED — requires Godot runtime + rivers.bin export from server-sim pipeline.
2. **Burg diamond pins at zoom 0.50 (Region tier)**: BurgPins group becomes visible, BorderLines group toggled (empty in P3). DEFERRED — requires Godot runtime.
3. **Zoom > 1.5 fires RegionManifestRequest**: godot_print! "RegionManifestRequest fired for cell N at zoom 1.XX" should appear in Godot console. DEFERRED — requires Godot runtime + connected server.
4. **Zoom-out returns to macro instantly (D-04)**: macro ArrayMesh never rebuilt. DEFERRED — confirmed by code review (build_cell_mesh not called in exit_micro).

All deferred visual checks can be performed once the server-sim produces rivers.bin/routes.bin (03-01 Task 3 export pipeline) and the Godot project is launched.

## Threat Flags

No new network endpoints, auth paths, or trust-boundary surfaces beyond those in the plan's threat model (T-03-11 through T-03-14, all mitigated).

## Issues Encountered

- Continuation from interrupted session: prior executor had added struct field declarations and type definitions but had NOT completed init() initializers, process()/ready() hooks, or any method implementations. Full implementation completed in this session.

## Self-Check: PASSED

- `client-gdext/src/macro_view.rs` exists and contains LodTier, MICRO_ZOOM_THRESHOLD, check_zoom_transition, request_micro_entry
- `client-gdext/src/net_client.rs` exists and contains send_manifest_request
- Commit d97f2f0 (Task 1) verified in git log
- Commit 2df5dbf (Task 2) verified in git log
- cargo build --package client-gdext: 0 errors, 15 warnings (all pre-existing unused_mut / dead_code)
- cargo test --package client-gdext (macro_view): 7 passed, 0 failed
- cargo test --package shared-types: 14 passed, 0 failed

## Next Phase Readiness

- FloatingOrigin is ready for MicroView to own in Wave 3 (03-04)
- request_micro_entry() hook is wired; MicroView instantiation completes the pipeline
- ManifestRequest variant in ClientAction is ready; server-side routing (03-02 Task 4 BLOCKER D) must be implemented before end-to-end streaming works
- rivers.bin and routes.bin load path is ready; server-sim must export them (03-01 Task 3 pipeline) for visual verification

---
*Phase: 03-open-world-streaming-infrastructure*
*Completed: 2026-05-30*
