---
phase: 02-network-lockstep-client-bootstrap
plan: "03"
subsystem: client/rendering
tags: [godot, gdext, macro-view, arraymesh, multimesh, quinn, cells-export, hud, camera]
dependency_graph:
  requires:
    - server-sim/import (parse_cells_geojson, NormalizedCell from parse_full_json)
    - shared-types/wire_protocol (ActionFrame, TickFrame, DeltaEvent)
    - client-gdext/lib.rs (entry point, stub modules)
  provides:
    - server-sim/import/cells_export (CellExport, export_cells_bin)
    - client-gdext/net_client (NetClient GodotClass, tokio runtime, quinn QUIC)
    - client-gdext/macro_view (MacroView GodotClass, ArrayMesh, MultiMesh, Camera2D)
    - client/godot-project (project.godot, Main/MacroView/HUD.tscn, hud.gd)
  affects:
    - server-sim/src/import/mod.rs (added pub mod cells_export)
    - server-sim/src/main.rs (added export_cells_bin call after world seeding)
    - client-gdext/src/net_client.rs (replaced todo! stub with full implementation)
    - client-gdext/src/macro_view.rs (replaced todo! stub with full implementation)
tech_stack:
  added:
    - cells_export module (postcard-serialized Vec<CellExport> for client geometry)
    - tokio::runtime::Runtime inside GodotClass (Tokio-inside-Godot pattern)
    - SkipServerVerification (rustls custom verifier, P2 dev only, T-02-11 accept)
    - MultiMesh GPU-instanced tokens (faction-colored 8-gon circles, D-09)
    - VarArray for ArrayMesh surface arrays (gdext 0.5 API)
  patterns:
    - std::sync::mpsc bridge: tokio recv task -> Godot process() loop
    - Fan-triangulation: polygon N vertices -> N-2 triangles from v[0]
    - Centroid lookup Vec indexed by cell_id for O(1) token placement
    - gdext 0.5 AsArg pattern: pass &Gd<T> not Gd<T> to set_mesh/add_child
    - add_child first, then make_current (Camera2D must be in tree)
key_files:
  created:
    - server-sim/src/import/cells_export.rs
    - client/godot-project/project.godot
    - client/godot-project/scenes/Main.tscn
    - client/godot-project/scenes/MacroView.tscn
    - client/godot-project/scenes/HUD.tscn
    - client/godot-project/scripts/hud.gd
  modified:
    - server-sim/src/import/mod.rs (added pub mod cells_export)
    - server-sim/src/main.rs (export_cells_bin call after world seeding)
    - client-gdext/src/net_client.rs (full NetClient implementation)
    - client-gdext/src/macro_view.rs (full MacroView implementation)
decisions:
  - VarArray (Array<Variant>) used for ArrayMesh surface arrays — gdext 0.5 uses VarArray not VariantArray
  - gdext 0.5 AsArg pattern: pass &reference to set_mesh/add_child/set_multimesh (not owned Gd<T>)
  - Camera2D.make_current() must be called AFTER add_child() (requires is_inside_tree() == true)
  - is_connected_to_server() #[func] added to NetClient (GDScript can't access pub Rust fields directly)
  - export_cells_bin is non-fatal: failure logs a warning and server continues running
  - SVG overlay deferred: no Eryndor SVG file exists in Mapa/ — TextureRect node not added to scene
  - send_move takes i64 (not u64) for entity_id_i64 — Godot's int is i64, u64 not impl FromGodot
metrics:
  duration: "~90 min"
  completed: "2026-05-29"
  tasks_completed: 2
  files_created: 6
  files_modified: 4
---

# Phase 2 Plan 3: Godot 4.5 Macro View Client + cells.bin Export Summary

Single sentence: Godot 4.5 project with gdext-backed MacroView (fan-triangulated 45k-cell ArrayMesh + GPU-instanced MultiMesh tokens + Camera2D pan/zoom) and NetClient (quinn QUIC + tokio runtime + std::sync::mpsc bridge), plus server-side cells.bin export — Godot headless smoke test passes with extension loaded and no errors.

## What Was Built

### Task 1: Godot 4.5 installation checkpoint (AUTO_MODE resolved)

Godot 4.5.2 was already installed at `C:\Users\felix\Godot\Godot_v4.5.2-stable_win64.exe` with `GODOT4_BIN` set. The checkpoint was auto-resolved per AUTO_MODE instructions and execution proceeded immediately.

### Task 2: Server cells.bin export + NetClient quinn connection

**Part A — server-sim/src/import/cells_export.rs:**

- `CellExport` struct: `{ cell_id: u32, centroid_x: f32, centroid_y: f32, biome_id: u8, polygon_vertices: Vec<[f32; 2]> }` with serde Serialize/Deserialize
- `export_cells_bin(cells_geojson, normalized_cells, output_path)`: joins GeoJSON polygon vertices with normalized centroids from parse_full_json(), postcard-serializes Vec<CellExport>, writes to "cells.bin"
- `#![allow(clippy::float_arithmetic)]` at module level with comment (f32 centroid export for client rendering — not in simulation paths)
- Added to `server-sim/src/import/mod.rs`: `pub mod cells_export`
- Called in `server-sim/src/main.rs` after world seeding (non-fatal: failure logs warning, server continues)

**Part B — client-gdext/src/net_client.rs:**

Full NetClient GodotClass replacing the `todo!()` stub:
- `tokio::runtime::Runtime` created at `ready()`, shut down at `exit_tree()`
- `std::sync::mpsc::channel::<TickFrame>` (event_rx) — tokio recv task → Godot main thread
- `std::sync::mpsc::sync_channel::<ActionFrame>(64)` (action_tx) — Godot main thread → tokio send task
- `run_net_tasks()`: quinn client endpoint with `SkipServerVerification` (T-02-11 P2 dev), connects to server, opens uni send stream + accepts uni recv stream, `tokio::select!` send/recv loops
- `recv_framed()`: MAX_FRAME_BYTES = 4096 guard before allocation (T-02-13)
- `connect_to_server(address: GString)` and `send_move(entity_id_i64: i64, from_cell: u32, to_cell: u32)` as GDScript-callable `#[func]` methods
- `is_connected_to_server() -> bool` `#[func]` for GDScript status polling
- `take_pending_events()` for MacroView to drain DeltaEvents

### Task 3: MacroView 45k cell mesh + tokens + camera + HUD scenes

**Part A — client-gdext/src/macro_view.rs:**

Full MacroView GodotClass replacing the `todo!()` stub:
- `load_cells_bin()`: tries executable dir then cwd; graceful degradation on error/missing (T-02-14)
- `build_cell_mesh()`: fan-triangulation `v[0], v[i], v[i+1]` for `i in 1..N-2`; per-vertex biome colors; VarArray surface array with slots 0 (ARRAY_VERTEX) and 3 (ARRAY_COLOR); single ArrayMesh on MeshInstance2D child "CellMesh"
- 23-entry biome palette (BIOME_COLORS const, indices 0–22 per Azgaar biome IDs from RESEARCH.md)
- `init_token_multimesh()`: MultiMesh with TRANSFORM_2D + use_colors, MAX_TOKEN_INSTANCES=64, 8-gon circle mesh on MultiMeshInstance2D child "TokenMesh"
- `init_camera()`: Camera2D child "MapCamera", position at WORLD_SCALE*0.5, zoom 0.12; `add_child` first then `make_current()`
- `poll_net_events()`: sibling NetClient lookup via `get_parent().try_get_node_as::<NetClient>("NetClient")`
- `apply_delta_event()`: EntitySpawned (allocate token + set transform + color), EntityMoved (update transform), EntityDespawned (decrement count) — T-02-12 unknown IDs ignored
- Camera pan: `InputEventMouseMotion` with `MIDDLE` button drag; zoom: `WHEEL_UP/DOWN`

**Part B — Godot project files:**

- `client/godot-project/project.godot`: Godot 4.5 project, `main_scene = "res://scenes/Main.tscn"`, 1920×1080 viewport
- `client/godot-project/scenes/Main.tscn`: root Node → MacroView (instanced) + CanvasLayer → HUD (instanced)
- `client/godot-project/scenes/MacroView.tscn`: MacroView node + NetClient sibling (both gdext types)
- `client/godot-project/scenes/HUD.tscn`: Control + ConnectionStatus Label (top-right) + PlayerList VBoxContainer (top-left) + HoverTooltip PanelContainer (bottom, hidden)
- `client/godot-project/scripts/hud.gd`: GDScript polling `net_client.is_connected_to_server()` each frame, show_tooltip/hide_tooltip/add_player/clear_players methods

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] gdext 0.5: u64 not impl FromGodot — use i64 for entity_id parameter**
- **Found during:** Task 2 (cargo build client-gdext)
- **Issue:** `send_move(entity_id_u64: u64, ...)` — gdext 0.5 does not implement `FromGodot` for `u64`; Godot's int type is i64
- **Fix:** Changed parameter to `entity_id_i64: i64` with cast to u64 internally
- **Files modified:** `client-gdext/src/net_client.rs`
- **Commit:** cbbe867

**2. [Rule 1 - Bug] gdext 0.5: VariantArray → VarArray**
- **Found during:** Task 3 (cargo build client-gdext)
- **Issue:** `VariantArray::new()` not in scope; gdext 0.5 uses `VarArray` type alias
- **Fix:** Used `VarArray::new()` with explicit import
- **Files modified:** `client-gdext/src/macro_view.rs`
- **Commit:** d8761dc

**3. [Rule 1 - Bug] gdext 0.5: set_mesh/add_child/set_multimesh take &Gd<T> not Gd<T>**
- **Found during:** Task 3 (cargo build client-gdext)
- **Issue:** gdext 0.5 AsArg pattern requires pass-by-reference for Gd<T> parameters
- **Fix:** Changed all `set_mesh(mesh)` → `set_mesh(&mesh)`, `add_child(node)` → `add_child(&node)`, etc.
- **Files modified:** `client-gdext/src/macro_view.rs`
- **Commit:** d8761dc

**4. [Rule 1 - Bug] gdext 0.5: ArrayMesh::ARRAY_MAX does not exist**
- **Found during:** Task 3 (cargo build)
- **Issue:** Plan pseudocode referenced `ArrayMesh::ARRAY_MAX` but this constant is not in gdext 0.5 API
- **Fix:** Used literal `13` (Godot Mesh.ARRAY_MAX = 13) for `surface_arrays.resize(13, ...)`
- **Files modified:** `client-gdext/src/macro_view.rs`
- **Commit:** d8761dc

**5. [Rule 1 - Bug] Camera2D.make_current() must be called AFTER add_child()**
- **Found during:** Task 3 (Godot headless smoke test)
- **Issue:** `make_current()` requires `is_inside_tree() == true`; calling it before `add_child()` produced "Condition '!enabled || !is_inside_tree()' is true" error
- **Fix:** Reordered: `add_child(&camera)` first, then `try_get_node_as::<Camera2D>("MapCamera").make_current()`
- **Files modified:** `client-gdext/src/macro_view.rs`
- **Commit:** d8761dc

**6. [Rule 1 - Bug] GDScript cannot access pub Rust fields — need #[func] getter**
- **Found during:** Task 3 (Godot headless smoke test — SCRIPT ERROR: Invalid access to property 'connected')
- **Issue:** `hud.gd` accessed `net_client.connected` but GDScript cannot read pub Rust struct fields directly
- **Fix:** Added `is_connected_to_server() -> bool` as `#[func]` in NetClient; updated hud.gd to call the function
- **Files modified:** `client-gdext/src/net_client.rs`, `client/godot-project/scripts/hud.gd`
- **Commit:** d8761dc

**7. [Rule 1 - Bug] gdext 0.5: set_name("str".into()) → ambiguous; use "str" literal**
- **Found during:** Task 3 (cargo build)
- **Issue:** `set_name("MapCamera".into())` — type annotation needed; gdext 0.5 accepts `&str` directly for StringName
- **Fix:** Changed all `.set_name("...".into())` to `.set_name("...")`
- **Files modified:** `client-gdext/src/macro_view.rs`
- **Commit:** d8761dc

### Known Deviations (Not Bugs)

**SVG parchment border overlay — deferred**

The plan specified a `TextureRect` SVG overlay in MacroView.tscn for the Eryndor parchment borders. No Eryndor SVG file exists in `Mapa/` or the repository. The Azgaar `.map` export file is present but SVG export was not done. The TextureRect node was not added to the scene.

- **Impact:** No parchment border overlay in P2. Cells render with biome colors only.
- **Resolution path:** Export an SVG from the Azgaar map file at `Mapa/Eryndor 2026-05-28-07-06.map`, copy to `client/godot-project/assets/eryndor_borders.svg`, add TextureRect to MacroView.tscn.
- **Deferred to:** Phase 3 or as a quickfix when SVG is available.

## Threat Model Implementation

| Threat ID | Status |
|-----------|--------|
| T-02-11 | Implemented: SkipServerVerification in net_client.rs with TODO P3+ comment for CA-pinned cert |
| T-02-12 | Implemented: apply_delta_event() ignores EntityMoved/EntityDespawned for unknown IDs |
| T-02-13 | Implemented: recv_framed() rejects frames with length prefix > MAX_FRAME_BYTES=4096 before allocation |
| T-02-14 | Implemented: load_cells_bin() catches all errors, logs, returns empty Vec (no panic) |
| T-02-SC | N/A: no new Cargo.toml entries in this plan |

## Verification

- `cargo build --workspace`: Finished (0 errors, 9 warnings — all unused mut, non-blocking)
- `cargo build --package server-sim`: Finished (0 errors)
- `cargo build --package client-gdext`: Finished (0 errors)
- Godot headless smoke test: `godot --headless --path client/godot-project --quit`
  - Output: "Initialize godot-rust (API v4.5.stable.official)" + "MacroView: cells.bin empty or missing"
  - No extension load errors, no class-not-found errors, no script errors
  - Exit code: 0 (clean)
- DLL exists: `target/debug/client_gdext.dll` (built and loaded by Godot)
- `client/godot-project/project.godot` contains `main_scene = "res://scenes/Main.tscn"`
- `client/godot-project/scenes/MacroView.tscn` contains MacroView and NetClient nodes
- Biome palette: 23 entries (BIOME_COLORS[0..22] — ocean + 22 Azgaar biomes)
- Fan triangulation: N vertices → N-2 triangles (i in 1..N-2)

## Self-Check: PASSED

- server-sim/src/import/cells_export.rs: EXISTS (contains pub fn export_cells_bin)
- server-sim/src/main.rs: contains export_cells_bin call
- client-gdext/src/net_client.rs: contains pub struct NetClient with rt, event_rx, action_tx
- client-gdext/src/macro_view.rs: contains pub struct MacroView with BIOME_COLORS (23 entries)
- client/godot-project/project.godot: EXISTS (contains main_scene)
- client/godot-project/scenes/MacroView.tscn: EXISTS
- client/godot-project/scenes/HUD.tscn: EXISTS
- Commits: cbbe867 (Task 2), d8761dc (Task 3)
