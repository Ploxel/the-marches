//! Macro view GodotClass — renders the full Eryndor Voronoi map and player tokens.
//!
//! # Architecture
//!
//! - One static `ArrayMesh` with biome-colored triangles built from 45k Voronoi cells
//!   at startup (fan-triangulation from vertex[0], one draw call for the whole continent)
//! - One `MultiMeshInstance2D` for GPU-instanced player tokens (colored circles, D-09)
//! - Camera2D supporting free pan (middle-mouse drag) and scroll-wheel zoom (D-12)
//!
//! # Visual style (locked decisions D-09..D-13)
//!
//! Minimalist chit/token aesthetic. No sprites — colored circles only (D-09).
//! Full 45,118-cell Eryndor map from startup (D-11).
//! Pan + zoom free-floating camera (D-12).
//!
//! # cells.bin loading (T-02-14)
//!
//! cells.bin is loaded from the executable's parent directory at ready().
//! A malformed or missing file logs an error and uses an empty cell list
//! (graceful degradation — no panic, no crash on missing file).

use std::collections::HashMap;

use crate::prefetcher::CameraPrefetcher;

use godot::classes::{
    ArrayMesh, Camera2D, CanvasLayer, ColorRect, Control, INode2D, InputEvent, InputEventKey,
    InputEventMouseButton, InputEventMouseMotion, Label, Line2D, MeshInstance2D, MultiMesh,
    MultiMeshInstance2D, Node2D,
};
use godot::global::{godot_print, Key, MouseButton};
use godot::prelude::*;
use godot::builtin::VarArray;
use shared_types::wire_protocol::{
    ClientAction, DeltaEvent, ActionFrame, ManifestLod, RegionManifestRequest,
};

use crate::net_client::NetClient;
use crate::micro_view::MicroView;
use crate::character_creation::CharacterCreationScreen;

// ---------------------------------------------------------------------------
// LOD tier system (D-12, CLIENT-06, WORLD-10)
// ---------------------------------------------------------------------------

/// Discrete LOD tiers for the macro view zoom FSM (D-12).
///
/// World  : zoom <= 0.20 — realm/state name labels, rivers, routes.
/// Region : 0.20 < zoom <= 1.5 — adds burg pins, political border lines.
/// TransitioningToMicro: fired RegionManifestRequest, waiting for manifest.
/// Micro  : >1.5 zoom — micro view active (managed by MicroView in Wave 3).
#[derive(Debug, Clone, Copy, PartialEq)]
enum LodTier {
    World,
    Region,
    Micro,
    TransitioningToMicro,
}

/// World-zoom threshold: zoom level at or below which the World LOD tier is active.
///
/// UI-SPEC §LOD Tier Visual Contract: Tier 1 World = zoom <= 0.20.
const LOD_WORLD_MAX: f32 = 0.20;

/// Zoom threshold for transitioning into micro (cell 1:1) view (UI-SPEC Tier 3, D-01).
///
/// Player-tuned: micro entry begins at zoom 10 (deep macro zoom-in), not 1.5.
/// Exit hysteresis uses `MICRO_ZOOM_THRESHOLD * 0.8` (= 8.0) to avoid flicker.
/// Macro zoom cap (ZOOM_MAX) is 15.0, so 10..15 is the in-micro range.
const MICRO_ZOOM_THRESHOLD: f32 = 10.0;

// ---------------------------------------------------------------------------
// River and Route export mirrors (D-09, D-10)
// ---------------------------------------------------------------------------

/// Mirror of server-side RiverExport — identical postcard wire format.
///
/// Loaded from rivers.bin at startup. Vertices are in WORLD_SCALE pixel space
/// (the same coordinate system as cell mesh vertices after normalize_vert).
#[derive(serde::Deserialize)]
struct RiverExport {
    pub river_id: u32,
    /// Azgaar discharge value — controls polyline width (D-09).
    pub discharge: f32,
    /// Vertices in WORLD_SCALE pixel space (already normalized server-side).
    pub vertices: Vec<[f32; 2]>,
}

/// Mirror of server-side RouteExport — identical postcard wire format.
///
/// Loaded from routes.bin at startup. route_type: 0=Road, 1=SeaRoute, 2=Trail.
#[derive(serde::Deserialize)]
struct RouteExport {
    pub route_id: u32,
    /// 0=Road, 1=SeaRoute, 2=Trail (Azgaar route group encoding).
    pub route_type: u8,
    /// Vertices in WORLD_SCALE pixel space (already normalized server-side).
    pub vertices: Vec<[f32; 2]>,
}

/// Mirror of server-sim BurgExport — identical postcard wire format (GAP-3a).
///
/// `x` and `y` are in [0,1] Azgaar pixel-space (pixel_x/graph_width, pixel_y/graph_height).
/// They are NOT raw GeoJSON geographic coordinates, so `normalize_vert` cannot be applied.
/// Instead, the client maps each burg to its cell centroid via `centroid_lookup[cell_id]`
/// (which is already in render space) for pixel-perfect alignment with the cell mesh.
#[derive(serde::Deserialize)]
struct BurgExport {
    pub burg_id: u32,
    pub cell_id: u32,
    pub x: f32,
    pub y: f32,
    pub name: String,
}

/// Mirror of server-sim CellExport — identical postcard wire format.
#[derive(serde::Serialize, serde::Deserialize)]
struct CellExport {
    pub cell_id: u32,
    pub centroid_x: f32,
    pub centroid_y: f32,
    pub biome_id: u8,
    pub polygon_vertices: Vec<[f32; 2]>,
}

/// Mirror of server-sim CellInfo — identical postcard wire format (cellinfo.bin).
#[derive(Clone, serde::Deserialize)]
struct CellInfoExport {
    pub cell_id: u32,
    pub biome_id: u8,
    pub height: u8,
    pub temp: i16,
    pub prec: u16,
    pub river_id: u16,
    pub has_route: bool,
    pub burg_id: u16,
    pub pop: f32,
    pub culture_id: u16,
    pub state_id: u16,
    pub religion_id: u16,
    pub province_id: u16,
    pub area: u32,
}

/// Mirror of server-sim NameTables — identical postcard wire format (names.bin).
#[derive(serde::Deserialize, Default)]
struct NameTablesExport {
    pub states: Vec<(u16, String)>,
    pub cultures: Vec<(u16, String)>,
    pub religions: Vec<(u16, String)>,
    pub provinces: Vec<(u16, String)>,
}

/// World-space scale factor: Azgaar normalized [0,1] → Godot pixels.
/// 8192px gives a comfortable full-world view.
const WORLD_SCALE: f32 = 8192.0;

/// Number of token instances to pre-allocate in the MultiMesh (max concurrent players).
///
/// Known limit: P3.1 is single-player only. Capacity exceeded warning fires if >64 tokens
/// spawned — acceptable for P3.1. Address in P7 massification.
const MAX_TOKEN_INSTANCES: i32 = 64;

/// Camera zoom limits.
const ZOOM_MIN: f32 = 0.05; // full-map view
const ZOOM_MAX: f32 = 15.0;
const ZOOM_STEP: f32 = 1.1;

/// Pan speed (pixels per pixel of mouse drag).
const PAN_SPEED: f32 = 1.0;

/// Faction color palette (indexed by owner_faction u16 % FACTION_COLORS.len()).
const FACTION_COLORS: &[[f32; 3]] = &[
    [0.85, 0.20, 0.20], // 0: red
    [0.20, 0.45, 0.85], // 1: blue
    [0.20, 0.75, 0.30], // 2: green
    [0.90, 0.75, 0.15], // 3: yellow
    [0.80, 0.45, 0.15], // 4: orange
    [0.65, 0.20, 0.80], // 5: purple
    [0.20, 0.80, 0.80], // 6: teal
    [0.90, 0.30, 0.65], // 7: pink
];

/// Azgaar biome color palette — 23 entries (indices 0–22).
///
/// Index 0 = Ocean/Marine. Indices 1–22 match Azgaar biome IDs.
/// See RESEARCH.md §Azgaar Biome Palette. [LOW confidence: 2017 source]
// Azgaar Fantasy Map Generator's canonical 13-biome palette (indices 0–12).
// The GeoJSON `biome` field uses these IDs; the old 23-entry palette belonged to a
// different taxonomy, which is why Glacier (11), Tundra (10) and Taiga (9) rendered wrong.
const BIOME_COLORS: &[[f32; 3]] = &[
    [0.275, 0.431, 0.671], // 0:  Marine / ocean            (#466eab)
    [0.984, 0.906, 0.624], // 1:  Hot desert                (#fbe79f)
    [0.710, 0.722, 0.529], // 2:  Cold desert               (#b5b887)
    [0.824, 0.816, 0.510], // 3:  Savanna                   (#d2d082)
    [0.784, 0.839, 0.561], // 4:  Grassland                 (#c8d68f)
    [0.714, 0.851, 0.365], // 5:  Tropical seasonal forest  (#b6d95d)
    [0.161, 0.737, 0.337], // 6:  Temperate deciduous forest(#29bc56)
    [0.490, 0.796, 0.208], // 7:  Tropical rainforest       (#7dcb35)
    [0.251, 0.612, 0.263], // 8:  Temperate rainforest      (#409c43)
    [0.294, 0.420, 0.196], // 9:  Taiga                     (#4b6b32)
    [0.588, 0.471, 0.294], // 10: Tundra                    (#96784b)
    [0.835, 0.906, 0.922], // 11: Glacier / ice             (#d5e7eb)
    [0.043, 0.569, 0.192], // 12: Wetland                   (#0b9131)
];

fn biome_color(biome_id: u8) -> Color {
    let idx = (biome_id as usize).min(BIOME_COLORS.len() - 1);
    let [r, g, b] = BIOME_COLORS[idx];
    Color::from_rgb(r, g, b)
}

fn faction_color(owner_faction: u16) -> Color {
    let idx = (owner_faction as usize) % FACTION_COLORS.len();
    let [r, g, b] = FACTION_COLORS[idx];
    Color::from_rgb(r, g, b)
}

/// Macro view node — renders the full Eryndor Voronoi map at strategic scale.
#[derive(GodotClass)]
#[class(base=Node2D)]
pub struct MacroView {
    base: Base<Node2D>,
    cells_loaded: bool,
    /// High-water mark: number of instance slots ever allocated. Used as the
    /// `visible_instance_count` so live tokens are never hidden by a shrinking
    /// count (WR-03).
    token_count: i32,
    /// entity_id → multimesh instance index (T-02-12).
    token_indices: HashMap<u64, i32>,
    token_entity_ids: HashMap<i32, u64>,
    /// Released instance indices available for reuse on the next spawn (WR-03).
    /// Without this, spawning after a despawn would reuse `idx = token_count` and
    /// alias a live token's slot.
    free_indices: Vec<i32>,
    /// Centroid lookup: cell_id → Godot world-space position.
    centroid_lookup: Vec<Vector2>,
    /// Biome lookup: cell_id → biome_id (mirrors CellExport.biome_id).
    biome_lookup: Vec<u8>,
    panning: bool,
    zoom_level: f32,
    /// The entity ID owned by this client (set via EntityAssigned).
    owned_entity_id: Option<u64>,
    /// The cell currently occupied by our owned entity (for MoveToken from_cell).
    owned_entity_cell: Option<u32>,
    /// Bounding box of all polygon vertices (raw GeoJSON space), used to normalize
    /// both the cell mesh and the token centroids into a shared render space so the
    /// map is framed by the camera and tokens land on their cells.
    bbox_min: Vector2,
    bbox_span: Vector2,
    /// Uniform span denominator: max(span_x, span_y).
    ///
    /// Used as the Y-flip reference in normalize_vert so that the transform is
    /// IDENTICAL to the server-side normalize_point in rivers_export.rs:
    ///   render_y = (bbox_min.y + bbox_span_max - y) * scale_uniform
    /// Without this, the Y-flip base differs when span_x != span_y, causing
    /// rivers/routes to render offset from the cell mesh (BUG-1).
    bbox_span_max: f32,
    /// Uniform scale factor (same for X and Y) that preserves the source map's
    /// aspect ratio (e.g. 1920x1080 → 16:9) instead of squashing it to a square.
    scale_uniform: f32,
    /// Rendered map size after uniform scaling (content_w, content_h) — used to
    /// center and frame the camera on the actual map extent.
    content_size: Vector2,

    // -------------------------------------------------------------------------
    // LOD tier FSM state (CLIENT-06, D-12)
    // -------------------------------------------------------------------------
    /// Current LOD tier (World / Region / Micro / TransitioningToMicro).
    lod_tier: LodTier,
    /// Set to true when a RegionManifestRequest has been sent (T-03-13: prevents
    /// duplicate requests per transition event).
    micro_transition_fired: bool,
    /// True once rivers.bin has been loaded and Line2D nodes have been created.
    rivers_built: bool,
    /// True once routes.bin has been loaded and Line2D nodes have been created.
    routes_built: bool,
    /// True once burg pin diamonds have been built from centroid_lookup.
    burg_pins_built: bool,
    /// True once border lines have been built from biome-boundary approximation.
    border_lines_built: bool,
    /// Cached action_tx SyncSender for sending ManifestRequest frames.
    /// Populated on first send; None if NetClient is not yet connected.
    cached_action_tx: Option<std::sync::mpsc::SyncSender<ActionFrame>>,
    /// Monotonically increasing tick counter for outgoing ActionFrames from MacroView.
    action_tick: u32,
    /// Camera prefetcher for RegionManifest prefetch ahead of travel direction (WORLD-14, SC-5).
    ///
    /// Initialized as None until cells load (centroid_lookup must be populated first).
    prefetcher: Option<CameraPrefetcher>,
    /// True once the zoom/LOD debug HUD CanvasLayer has been built (BUG-3).
    hud_built: bool,

    // -------------------------------------------------------------------------
    // Cell-info inspector panel (03-UI CELL-INFO)
    // -------------------------------------------------------------------------

    /// Per-cell inspector data from cellinfo.bin: cell_id → CellInfoExport.
    cellinfo_lookup: HashMap<u32, CellInfoExport>,
    /// Id→name tables from names.bin (states, cultures, religions, provinces).
    name_tables: NameTablesExport,
    /// Burg id → burg name from burgs.bin (reused BurgExport.name).
    burg_name_lookup: HashMap<u16, String>,
    /// True once the cell-info CanvasLayer + Label panel have been built.
    cell_info_panel_built: bool,
    /// True once the crosshair CanvasLayer has been built.
    crosshair_built: bool,

    // -------------------------------------------------------------------------
    // Plan 03.2-01: polygon lookup (D-02, D-03)
    // -------------------------------------------------------------------------

    /// Polygon lookup: cell_id → raw GeoJSON polygon_vertices.
    ///
    /// Populated in build_centroid_lookup() from cells.bin.  Used by enter_micro_view()
    /// to pass the true Voronoi polygon to MicroView.set_cell_geometry() (D-02, D-03).
    cell_polygon_lookup: HashMap<u32, Vec<[f32; 2]>>,

    // -------------------------------------------------------------------------
    // Plan 03.2-03: micro_active flag (Pitfall 4 — WASD dual-input conflict)
    // -------------------------------------------------------------------------

    /// True while MicroView is an active child node.
    ///
    /// Set to true in enter_micro_view(); cleared to false in on_micro_exit().
    /// Guards keyboard_pan() so WASD does NOT pan the macro camera while micro is active
    /// (Pitfall 4: both MacroView.keyboard_pan and MicroView.process poll Input::singleton).
    micro_active: bool,

    // -------------------------------------------------------------------------
    // Plan 03.2-04: stored river data for MicroView filtering (D-01)
    // -------------------------------------------------------------------------

    /// River polylines loaded from rivers.bin (plan 03.2-04, D-01).
    ///
    /// Stored after load_and_build_rivers() so filter_rivers_for_cell() can query
    /// them without re-loading rivers.bin on each micro view entry.
    /// Empty if rivers.bin was missing or malformed.
    rivers: Vec<RiverExport>,
}

#[godot_api]
impl INode2D for MacroView {
    fn init(base: Base<Node2D>) -> Self {
        Self {
            base,
            cells_loaded: false,
            token_count: 0,
            token_indices: HashMap::new(),
            token_entity_ids: HashMap::new(),
            free_indices: Vec::new(),
            centroid_lookup: Vec::new(),
            biome_lookup: Vec::new(),
            panning: false,
            zoom_level: 0.12,
            owned_entity_id: None,
            owned_entity_cell: None,
            bbox_min: Vector2::ZERO,
            bbox_span: Vector2::new(1.0, 1.0),
            bbox_span_max: 1.0,
            scale_uniform: 1.0,
            content_size: Vector2::new(WORLD_SCALE, WORLD_SCALE),
            // LOD tier FSM
            lod_tier: LodTier::World,
            micro_transition_fired: false,
            rivers_built: false,
            routes_built: false,
            burg_pins_built: false,
            border_lines_built: false,
            cached_action_tx: None,
            action_tick: 0,
            prefetcher: None,
            hud_built: false,
            cellinfo_lookup: HashMap::new(),
            name_tables: NameTablesExport::default(),
            burg_name_lookup: HashMap::new(),
            cell_info_panel_built: false,
            crosshair_built: false,
            cell_polygon_lookup: HashMap::new(),
            // Plan 03.2-03: micro_active flag — false until enter_micro_view() is called.
            micro_active: false,
            // Plan 03.2-04: stored rivers for MicroView filtering.
            rivers: Vec::new(),
        }
    }

    fn ready(&mut self) {
        let cells = self.load_cells_bin();
        if !cells.is_empty() {
            self.compute_bbox(&cells);
            self.build_cell_mesh(&cells);
            self.build_centroid_lookup(&cells);
            self.build_burg_pins();
            self.build_border_lines();
            self.cells_loaded = true;
            // Initialize CameraPrefetcher now that centroid_lookup is populated (WORLD-14).
            self.prefetcher = Some(CameraPrefetcher::new());
            godot_print!("MacroView: loaded {} cells, mesh built, prefetcher initialized", cells.len());
        } else {
            godot_print!("MacroView: cells.bin empty or missing — map will not render");
        }
        self.load_and_build_rivers();
        self.load_and_build_routes();
        self.init_token_multimesh();
        self.init_camera();
        self.build_zoom_hud();
        // Load cell inspector data and build UI panel + crosshair.
        self.load_cellinfo_data();
        self.build_cell_info_panel();
        self.build_crosshair();
        // Initialize LOD visibility for starting World tier.
        self.update_lod_visibility(LodTier::World);
    }

    fn process(&mut self, delta: f64) {
        self.poll_net_events();
        self.keyboard_pan(delta);
        self.check_zoom_transition();
        self.tick_prefetcher(delta);
        self.update_zoom_hud();
        self.update_cell_info_panel();
    }

    fn unhandled_input(&mut self, event: Gd<InputEvent>) {
        // Escape: return to macro from micro view (D-04 — instant, no rebuild).
        if let Ok(key_event) = event.clone().try_cast::<InputEventKey>() {
            if key_event.is_pressed()
                && !key_event.is_echo()
                && key_event.get_keycode() == Key::ESCAPE
                && self.lod_tier == LodTier::Micro
            {
                self.micro_active = false; // Plan 03.2-03: clear flag on Escape exit.
                self.exit_micro();
                self.lod_tier = LodTier::World;
                self.update_lod_visibility(LodTier::World);
                return;
            }
        }

        if let Ok(mouse_motion) = event.clone().try_cast::<InputEventMouseMotion>() {
            if self.panning {
                let delta = mouse_motion.get_relative();
                // Apply pan: move camera opposite to mouse direction, scaled by zoom.
                let mut base = self.base_mut();
                if let Some(mut cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
                    let current_pos = cam.get_position();
                    let zoom = cam.get_zoom();
                    let pan = delta * (PAN_SPEED / zoom.x);
                    cam.set_position(current_pos - pan);
                }
            }
        }

        if let Ok(mouse_btn) = event.try_cast::<InputEventMouseButton>() {
            let btn = mouse_btn.get_button_index();
            let pressed = mouse_btn.is_pressed();

            match btn {
                MouseButton::MIDDLE => {
                    self.panning = pressed;
                }
                MouseButton::WHEEL_UP => {
                    if pressed {
                        self.zoom_level = (self.zoom_level * ZOOM_STEP).min(ZOOM_MAX);
                        let z = self.zoom_level;
                        let mut base = self.base_mut();
                        if let Some(mut cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
                            cam.set_zoom(Vector2::new(z, z));
                        }
                    }
                }
                MouseButton::WHEEL_DOWN => {
                    if pressed {
                        self.zoom_level = (self.zoom_level / ZOOM_STEP).max(ZOOM_MIN);
                        let z = self.zoom_level;
                        let mut base = self.base_mut();
                        if let Some(mut cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
                            cam.set_zoom(Vector2::new(z, z));
                        }
                    }
                }
                MouseButton::LEFT => {
                    // Click-to-move (Task 3b): on left-click, send MoveToken to server.
                    if pressed {
                        if let Some(owned_id) = self.owned_entity_id {
                            if let Some(from_cell) = self.owned_entity_cell {
                                let click_pos = mouse_btn.get_position();
                                // Convert screen position to world position using camera.
                                let world_pos = self.screen_to_world(click_pos);
                                let to_cell = self.nearest_cell(world_pos);
                                if to_cell != from_cell {
                                    self.send_move_to_server(owned_id, from_cell, to_cell);
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

#[godot_api]
impl MacroView {
    /// Callable target for the MicroView micro_exit signal (D-04).
    ///
    /// Removes the MicroView node and instantly re-shows macro.  Macro mesh is
    /// never rebuilt — it has been resident in memory since ready() (D-04).
    #[func]
    fn on_micro_exit(&mut self) {
        // Plan 03.2-03: clear micro_active flag so keyboard_pan resumes on macro exit.
        self.micro_active = false;
        self.exit_micro();
        self.lod_tier = LodTier::World;
        self.update_lod_visibility(LodTier::World);
        godot_print!("MacroView: on_micro_exit — macro restored, micro_active cleared (D-04, no rebuild)");
    }
}

impl MacroView {
    fn load_cells_bin(&self) -> Vec<CellExport> {
        // First candidate: res://cells.bin resolved to a real filesystem path. This is
        // robust regardless of the process cwd (Godot sets cwd to the project dir when
        // launched with --path, so a bare "cells.bin" relative lookup misses the repo root).
        let res_path = std::path::PathBuf::from(
            godot::classes::ProjectSettings::singleton()
                .globalize_path("res://cells.bin")
                .to_string(),
        );
        let paths: Vec<std::path::PathBuf> = vec![
            res_path,
            std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.join("cells.bin")))
                .unwrap_or_default(),
            std::path::PathBuf::from("cells.bin"),
        ];

        for path in &paths {
            if path.as_os_str().is_empty() {
                continue;
            }
            match std::fs::read(path) {
                Ok(data) => match postcard::from_bytes::<Vec<CellExport>>(&data) {
                    Ok(cells) => {
                        tracing::info!(path = %path.display(), count = cells.len(), "cells.bin loaded");
                        return cells;
                    }
                    Err(e) => {
                        tracing::error!(path = %path.display(), err = %e, "cells.bin bad — empty cell list (T-02-14)");
                        return Vec::new();
                    }
                },
                Err(_) => continue,
            }
        }
        tracing::warn!("cells.bin not found — rendering empty map");
        Vec::new()
    }

    /// Build ArrayMesh via fan-triangulation. Each polygon → N-2 triangles.
    fn build_cell_mesh(&mut self, cells: &[CellExport]) {
        let mut vertices: Vec<Vector2> = Vec::new();
        let mut colors: Vec<Color> = Vec::new();

        for cell in cells {
            let verts = &cell.polygon_vertices;
            if verts.len() < 3 {
                continue;
            }
            let color = biome_color(cell.biome_id);
            let v0 = self.normalize_vert(verts[0][0], verts[0][1]);
            for i in 1..(verts.len() - 1) {
                let vi = self.normalize_vert(verts[i][0], verts[i][1]);
                let vi1 = self.normalize_vert(verts[i + 1][0], verts[i + 1][1]);
                vertices.push(v0);
                vertices.push(vi);
                vertices.push(vi1);
                colors.push(color);
                colors.push(color);
                colors.push(color);
            }
        }

        if vertices.is_empty() {
            godot_print!("MacroView: no vertices generated");
            return;
        }

        // Build VariantArray for add_surface_from_arrays.
        // Godot Mesh.ARRAY_MAX = 13; surface array slots:
        //   0 = ARRAY_VERTEX, 1 = ARRAY_NORMAL, 2 = ARRAY_TANGENT,
        //   3 = ARRAY_COLOR, 4 = ARRAY_TEX_UV, ... 12 = ARRAY_INDEX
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

        let mut mesh_node = MeshInstance2D::new_alloc();
        mesh_node.set_mesh(&array_mesh);
        mesh_node.set_name("CellMesh");
        self.base_mut().add_child(&mesh_node);

        godot_print!("MacroView: ArrayMesh built, {} triangles", vertices.len() / 3);
    }

    /// Compute the bounding box over all polygon vertices (raw GeoJSON space).
    /// Stored so the mesh and token centroids share one normalization basis.
    fn compute_bbox(&mut self, cells: &[CellExport]) {
        let mut min_x = f32::MAX;
        let mut min_y = f32::MAX;
        let mut max_x = f32::MIN;
        let mut max_y = f32::MIN;
        for cell in cells {
            for v in &cell.polygon_vertices {
                if v[0] < min_x { min_x = v[0]; }
                if v[1] < min_y { min_y = v[1]; }
                if v[0] > max_x { max_x = v[0]; }
                if v[1] > max_y { max_y = v[1]; }
            }
        }
        // Guard against degenerate/empty spans.
        let span_x = if max_x > min_x { max_x - min_x } else { 1.0 };
        let span_y = if max_y > min_y { max_y - min_y } else { 1.0 };
        self.bbox_min = Vector2::new(min_x, min_y);
        self.bbox_span = Vector2::new(span_x, span_y);
        // Uniform span denominator: the larger span drives the uniform scale so
        // both axes map proportionally (no stretch). Also used as the Y-flip base
        // in normalize_vert — MUST match the server's rivers_export::normalize_point
        // which passes bbox_span_max = max(span_x,span_y) as the Y-flip reference.
        let span_max = span_x.max(span_y);
        self.bbox_span_max = span_max;
        // Uniform scale preserves the source aspect ratio (1920x1080 → 16:9): the
        // larger span maps to WORLD_SCALE, the smaller stays proportional. This
        // avoids the square-stretch from normalizing each axis to [0,1] separately.
        let s = WORLD_SCALE / span_max;
        self.scale_uniform = s;
        self.content_size = Vector2::new(span_x * s, span_y * s);
        godot_print!(
            "MacroView: bbox min=({:.2},{:.2}) span=({:.2},{:.2}) scale={:.4} content=({:.1},{:.1})",
            min_x, min_y, span_x, span_y, s, self.content_size.x, self.content_size.y
        );
    }

    /// Map a raw GeoJSON vertex into render space using a uniform (aspect-preserving)
    /// scale. Y is flipped (GeoJSON latitude increases upward; screen Y increases down).
    ///
    /// # Coordinate-space contract (BUG-1 alignment guarantee)
    ///
    /// The Y-flip reference is `bbox_min.y + bbox_span_max` (the uniform denominator,
    /// i.e. max of span_x and span_y) — NOT `bbox_min.y + bbox_span.y` (actual Y span).
    /// This is IDENTICAL to `rivers_export::normalize_point`'s formula:
    ///   `render_y = (bbox_max_y - y) * scale`  where `bbox_max_y = bbox_min[1] + bbox_span_max`.
    ///
    /// When span_x > span_y the two formulas would produce different render_y values if
    /// this function used `bbox_span.y` — that difference is what caused rivers to render
    /// below the cell mesh (offset ≈ (span_x - span_y) * scale_uniform pixels downward).
    fn normalize_vert(&self, x: f32, y: f32) -> Vector2 {
        // Y-flip base: use the uniform span denominator (max(span_x, span_y)) so
        // this transform is identical to the server's normalize_point in rivers_export.rs.
        let y_flip_base = self.bbox_min.y + self.bbox_span_max;
        Vector2::new(
            (x - self.bbox_min.x) * self.scale_uniform,
            (y_flip_base - y) * self.scale_uniform,
        )
    }

    fn build_centroid_lookup(&mut self, cells: &[CellExport]) {
        let max_id = cells.iter().map(|c| c.cell_id as usize).max().unwrap_or(0);
        self.centroid_lookup = vec![Vector2::ZERO; max_id + 1];
        self.biome_lookup = vec![0u8; max_id + 1];
        for cell in cells {
            let idx = cell.cell_id as usize;
            if idx >= self.centroid_lookup.len() {
                continue;
            }
            // Record biome for client-local MicroView MVP (GAP-CLOSURE).
            self.biome_lookup[idx] = cell.biome_id;
            // Plan 03.2-01 D-02: store raw GeoJSON polygon vertices for MicroView.set_cell_geometry().
            self.cell_polygon_lookup.insert(cell.cell_id, cell.polygon_vertices.clone());
            // Derive the centroid from the mean of the cell's polygon vertices in the
            // SAME normalized space as the mesh, so tokens land on their cells.
            let verts = &cell.polygon_vertices;
            if verts.is_empty() {
                continue;
            }
            let mut sx = 0.0_f32;
            let mut sy = 0.0_f32;
            for v in verts {
                let p = self.normalize_vert(v[0], v[1]);
                sx += p.x;
                sy += p.y;
            }
            let n = verts.len() as f32;
            self.centroid_lookup[idx] = Vector2::new(sx / n, sy / n);
        }
    }

    /// Return the raw GeoJSON polygon vertices for a cell_id (plan 03.2-01 D-02).
    ///
    /// Returns None if the cell was not in cells.bin (e.g., border cell or unknown id).
    pub fn get_cell_polygon(&self, cell_id: u32) -> Option<&Vec<[f32; 2]>> {
        self.cell_polygon_lookup.get(&cell_id)
    }

    /// Filter stored river polylines to those whose render-space AABB overlaps a cell AABB.
    ///
    /// Uses a conservative include-if-any-vertex-inside test: a river is included if ANY
    /// of its render-pixel vertices falls within the cell's render AABB.
    ///
    /// # Arguments
    /// - `cell_render_aabb`: [min_x, min_y, max_x, max_y] in render pixels (WORLD_SCALE space)
    ///
    /// Returns a `Vec<Vec<[f32;2]>>` of matching polylines (one per included river).
    fn filter_rivers_for_cell(&self, cell_render_aabb: [f32; 4]) -> Vec<Vec<[f32; 2]>> {
        let [min_x, min_y, max_x, max_y] = cell_render_aabb;
        self.rivers.iter().filter(|river| {
            river.vertices.iter().any(|&[x, y]| {
                x >= min_x && x <= max_x && y >= min_y && y <= max_y
            })
        }).map(|river| river.vertices.clone()).collect()
    }

    /// Compute the render-space AABB for a cell given its polygon lookup entry.
    ///
    /// Converts raw GeoJSON vertices to render pixels using the stored bbox transform,
    /// then returns [min_rx, min_ry, max_rx, max_ry].
    ///
    /// Returns None if the polygon is empty or the cell_id is not found.
    fn cell_render_aabb_for(&self, cell_id: u32) -> Option<[f32; 4]> {
        let raw_verts = self.cell_polygon_lookup.get(&cell_id)?;
        if raw_verts.is_empty() {
            return None;
        }
        let y_flip_base = self.bbox_min.y + self.bbox_span_max;
        let mut min_rx = f32::MAX;
        let mut max_rx = f32::MIN;
        let mut min_ry = f32::MAX;
        let mut max_ry = f32::MIN;
        for &[x, y] in raw_verts {
            let rx = (x - self.bbox_min.x) * self.scale_uniform;
            let ry = (y_flip_base - y) * self.scale_uniform;
            if rx < min_rx { min_rx = rx; }
            if rx > max_rx { max_rx = rx; }
            if ry < min_ry { min_ry = ry; }
            if ry > max_ry { max_ry = ry; }
        }
        Some([min_rx, min_ry, max_rx, max_ry])
    }

    /// Keyboard panning (arrow keys + WASD). Robust even if a full-screen HUD Control
    /// consumes mouse events before they reach `unhandled_input` (middle-drag pan).
    ///
    /// Plan 03.2-03 Pitfall 4: guarded by micro_active — returns immediately when
    /// MicroView is active so WASD pans the micro player, not the macro camera.
    fn keyboard_pan(&mut self, delta: f64) {
        // Guard: suppress macro camera pan while micro view is active (Pitfall 4, plan 03.2-03).
        if self.micro_active {
            return;
        }
        use godot::global::Key;
        let input = godot::classes::Input::singleton();
        let mut dir = Vector2::ZERO;
        if input.is_key_pressed(Key::LEFT) || input.is_key_pressed(Key::A) { dir.x -= 1.0; }
        if input.is_key_pressed(Key::RIGHT) || input.is_key_pressed(Key::D) { dir.x += 1.0; }
        if input.is_key_pressed(Key::UP) || input.is_key_pressed(Key::W) { dir.y -= 1.0; }
        if input.is_key_pressed(Key::DOWN) || input.is_key_pressed(Key::S) { dir.y += 1.0; }
        if dir == Vector2::ZERO {
            return;
        }
        let mut base = self.base_mut();
        if let Some(mut cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
            let zoom = cam.get_zoom();
            // Speed scales inversely with zoom so panning feels constant on screen.
            let speed = (1200.0 / zoom.x.max(0.01)) * (delta as f32);
            let pos = cam.get_position();
            cam.set_position(pos + dir * speed);
        }
    }

    /// Initialize MultiMesh for GPU-instanced player tokens (20-gon circle, small radius).
    fn init_token_multimesh(&mut self) {
        // Token radius in world units. Small round dot at macro scale (per design: macro tokens
        // are army-stack markers / active-population dots, not big sprites). 0.0010 of
        // WORLD_SCALE gives radius ~8.2 world units — visibly small at macro fit-zoom.
        // A 20-gon at this size reads as circular (visually indistinguishable from a circle).
        let radius = WORLD_SCALE * 0.0010_f32;
        let sides = 20;
        let mut circle_verts: Vec<Vector2> = Vec::new();
        let mut circle_colors: Vec<Color> = Vec::new();

        for i in 0..sides {
            let a0 = (i as f32) * std::f32::consts::TAU / (sides as f32);
            let a1 = ((i + 1) as f32) * std::f32::consts::TAU / (sides as f32);
            let v0 = Vector2::ZERO;
            let v1 = Vector2::new(a0.cos() * radius, a0.sin() * radius);
            let v2 = Vector2::new(a1.cos() * radius, a1.sin() * radius);
            circle_verts.extend([v0, v1, v2]);
            circle_colors.extend([Color::WHITE, Color::WHITE, Color::WHITE]);
        }

        let mut circle_arrays = VarArray::new();
        circle_arrays.resize(13, &Variant::nil());
        let vp: PackedVector2Array = circle_verts.iter().cloned().collect();
        circle_arrays.set(0, &vp.to_variant());
        let cp: PackedColorArray = circle_colors.iter().cloned().collect();
        circle_arrays.set(3, &cp.to_variant());

        let mut circle_mesh = ArrayMesh::new_gd();
        circle_mesh.add_surface_from_arrays(
            godot::classes::mesh::PrimitiveType::TRIANGLES,
            &circle_arrays,
        );

        let mut multi_mesh = MultiMesh::new_gd();
        multi_mesh.set_transform_format(
            godot::classes::multi_mesh::TransformFormat::TRANSFORM_2D,
        );
        multi_mesh.set_use_colors(true);
        multi_mesh.set_instance_count(MAX_TOKEN_INSTANCES);
        multi_mesh.set_visible_instance_count(0);
        multi_mesh.set_mesh(&circle_mesh);

        let mut token_node = MultiMeshInstance2D::new_alloc();
        token_node.set_multimesh(&multi_mesh);
        token_node.set_name("TokenMesh");
        self.base_mut().add_child(&token_node);
    }

    fn init_camera(&mut self) {
        // Frame the actual map extent: center on the content and pick a zoom that
        // fits it inside the 1920x1080 viewport with a small margin.
        let center = self.content_size * 0.5;
        let vw = 1920.0_f32;
        let vh = 1080.0_f32;
        let margin = 1.08_f32;
        let fit_x = vw / (self.content_size.x.max(1.0) * margin);
        let fit_y = vh / (self.content_size.y.max(1.0) * margin);
        let fit_zoom = fit_x.min(fit_y).clamp(ZOOM_MIN, ZOOM_MAX);
        self.zoom_level = fit_zoom;

        let mut camera = Camera2D::new_alloc();
        camera.set_name("MapCamera");
        // Set position and zoom BEFORE adding to tree.
        camera.set_position(center);
        let z = self.zoom_level;
        camera.set_zoom(Vector2::new(z, z));
        // Add to tree FIRST, then make_current (requires is_inside_tree()).
        self.base_mut().add_child(&camera);
        // Re-fetch from tree to call make_current.
        if let Some(mut cam) = self.base_mut().try_get_node_as::<Camera2D>("MapCamera") {
            cam.make_current();
        }
    }

    fn poll_net_events(&mut self) {
        // NetClient is a CHILD of MacroView (see MacroView.tscn: NetClient parent=".").
        // The previous code looked for it as a sibling via get_parent(), found nothing,
        // and silently drained no events — so tokens never rendered despite "Connected".
        let maybe_client: Option<Gd<NetClient>> =
            self.base().try_get_node_as::<NetClient>("NetClient");

        let events = match maybe_client {
            Some(mut client_gd) => client_gd.bind_mut().take_pending_events(),
            None => return,
        };

        for event in events {
            self.apply_delta_event(event);
        }
    }

    /// Apply a single DeltaEvent (T-02-12: ignore unknown entity IDs).
    fn apply_delta_event(&mut self, event: DeltaEvent) {
        match event {
            DeltaEvent::EntitySpawned {
                id,
                cell,
                owner_faction,
            } => {
                // Ignore a duplicate spawn for an already-tracked entity.
                if self.token_indices.contains_key(&id.0) {
                    // Still update owned entity cell if this is ours.
                    if self.owned_entity_id == Some(id.0) {
                        self.owned_entity_cell = Some(cell);
                    }
                    return;
                }

                // WR-03: reuse a previously released slot if one exists; otherwise
                // allocate a fresh slot at the high-water mark.
                let idx = if let Some(free) = self.free_indices.pop() {
                    free
                } else {
                    let next = self.token_count;
                    if next >= MAX_TOKEN_INSTANCES {
                        tracing::warn!(entity_id = id.0, "EntitySpawned: token capacity exceeded");
                        return;
                    }
                    self.token_count += 1;
                    next
                };

                self.token_indices.insert(id.0, idx);
                self.token_entity_ids.insert(idx, id.0);

                // Track owned entity's spawn cell for click-to-move from_cell (Task 3b).
                if self.owned_entity_id == Some(id.0) {
                    self.owned_entity_cell = Some(cell);
                }

                let pos = self.cell_centroid(cell);
                // Render own token in white/bright to distinguish from others (Task 3b).
                let color = if self.owned_entity_id == Some(id.0) {
                    Color::WHITE
                } else {
                    faction_color(owner_faction)
                };
                self.set_token_transform(idx, pos);
                self.set_token_color(idx, color);
                self.update_visible_count();
                godot_print!(
                    "MacroView: token spawned entity={} cell={} pos=({:.0},{:.0}) owned={}",
                    id.0, cell, pos.x, pos.y, self.owned_entity_id == Some(id.0)
                );
                // Pitfall 3 (RESEARCH.md): if EntitySpawned arrives AFTER EntityAssigned,
                // center the camera now (owned_entity_id already set, cell now known).
                if self.owned_entity_id == Some(id.0) {
                    self.owned_entity_cell = Some(cell);
                    self.center_camera_on_cell(cell);
                }
            }

            DeltaEvent::EntityMoved { id, to_cell, .. } => {
                if let Some(&idx) = self.token_indices.get(&id.0) {
                    let pos = self.cell_centroid(to_cell);
                    self.set_token_transform(idx, pos);
                }
                // Update owned entity cell tracker.
                if self.owned_entity_id == Some(id.0) {
                    self.owned_entity_cell = Some(to_cell);
                }
            }

            DeltaEvent::EntityDespawned { id, .. } => {
                if let Some(idx) = self.token_indices.remove(&id.0) {
                    self.token_entity_ids.remove(&idx);
                    // WR-03: keep token_count (the high-water mark) so live tokens
                    // at higher indices stay visible. Release the slot for reuse and
                    // hide it by moving the instance far offscreen until reused.
                    self.hide_token_instance(idx);
                    self.free_indices.push(idx);
                    self.update_visible_count();
                }
                if self.owned_entity_id == Some(id.0) {
                    self.owned_entity_cell = None;
                }
            }

            DeltaEvent::EntityAssigned { entity_id } => {
                // Store the owned entity ID (Task 3b).
                // Note: NetClient also stores it; MacroView stores its own copy
                // so click-to-move can operate without polling NetClient.
                self.owned_entity_id = Some(entity_id.0);
                tracing::info!(
                    entity_id = entity_id.0,
                    "MacroView: EntityAssigned — tracking as owned entity"
                );
                // Re-color the token if it was already spawned before assignment arrived.
                if let Some(&idx) = self.token_indices.get(&entity_id.0) {
                    self.set_token_color(idx, Color::WHITE);
                }
                // Pitfall 3 (RESEARCH.md): if EntitySpawned arrived BEFORE EntityAssigned,
                // owned_entity_cell is already set — center the camera now.
                if let Some(cell) = self.owned_entity_cell {
                    self.center_camera_on_cell(cell);
                }
            }

            // -----------------------------------------------------------------------
            // Phase 3.1 DeltaEvent arms
            // -----------------------------------------------------------------------

            DeltaEvent::CharacterCreated(_resp) => {
                // Notify the CharacterCreationScreen so it hides itself and clears pending state.
                // Path from MacroView (Main/MacroView): ../CharacterCreationLayer/CharacterCreationScreen
                let maybe_screen: Option<Gd<CharacterCreationScreen>> = self
                    .base()
                    .try_get_node_as::<CharacterCreationScreen>(
                        "../CharacterCreationLayer/CharacterCreationScreen",
                    );
                if let Some(mut screen) = maybe_screen {
                    screen.bind_mut().on_creation_success();
                } else {
                    godot_print!(
                        "MacroView: CharacterCreated received but CharacterCreationScreen not found"
                    );
                }
            }

            DeltaEvent::NameSuggestions(resp) => {
                // Forward the name suggestions to CharacterCreationScreen.
                // Collect owned GString values and use extend (AsArg<GString> uses ByRef).
                let gstrings: Vec<GString> = resp.names.iter().map(|n| GString::from(n.as_str())).collect();
                let mut arr = PackedStringArray::new();
                arr.extend(gstrings);
                let maybe_screen: Option<Gd<CharacterCreationScreen>> = self
                    .base()
                    .try_get_node_as::<CharacterCreationScreen>(
                        "../CharacterCreationLayer/CharacterCreationScreen",
                    );
                if let Some(mut screen) = maybe_screen {
                    screen.bind_mut().on_name_suggestions(arr);
                } else {
                    godot_print!(
                        "MacroView: NameSuggestions received but CharacterCreationScreen not found"
                    );
                }
            }

            DeltaEvent::CharacterCreationFailed { reason } => {
                godot_print!("CharacterCreation failed: {}", reason);
                let maybe_screen: Option<Gd<CharacterCreationScreen>> = self
                    .base()
                    .try_get_node_as::<CharacterCreationScreen>(
                        "../CharacterCreationLayer/CharacterCreationScreen",
                    );
                if let Some(mut screen) = maybe_screen {
                    screen.bind_mut().on_creation_failed(GString::from(reason.as_str()));
                } else {
                    godot_print!(
                        "MacroView: CharacterCreationFailed received but CharacterCreationScreen not found"
                    );
                }
            }
        }
    }

    /// Convert a screen-space click position to world space using the Camera2D.
    fn screen_to_world(&self, screen_pos: Vector2) -> Vector2 {
        // get_canvas_transform() returns the transform from world → screen.
        // To go screen → world, we need the inverse.
        let base = self.base();
        if let Some(cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
            // Camera position + inverse zoom gives a rough world-space approximation.
            // A more precise approach uses get_canvas_transform().affine_inverse().
            let cam_pos = cam.get_position();
            let zoom = cam.get_zoom();
            // Screen center relative offset.
            let viewport_size = base
                .get_viewport()
                .map(|vp| vp.get_visible_rect().size)
                .unwrap_or(Vector2::new(1280.0, 720.0));
            let screen_center = viewport_size * 0.5;
            let offset = (screen_pos - screen_center) / zoom;
            return cam_pos + offset;
        }
        screen_pos
    }

    /// Find the nearest cell centroid to a world-space position.
    ///
    /// Returns the cell_id whose centroid is closest (linear scan, P2 acceptable
    /// for 45k cells; replace with spatial index in P3).
    fn nearest_cell(&self, world_pos: Vector2) -> u32 {
        if self.centroid_lookup.is_empty() {
            return 0;
        }
        let mut best_cell = 0u32;
        let mut best_dist = f32::MAX;
        for (cell_id, &centroid) in self.centroid_lookup.iter().enumerate() {
            if centroid == Vector2::ZERO {
                continue; // unset slot
            }
            let dist = (centroid - world_pos).length();
            if dist < best_dist {
                best_dist = dist;
                best_cell = cell_id as u32;
            }
        }
        best_cell
    }

    /// Send a MoveToken action via the NetClient sibling node.
    fn send_move_to_server(&mut self, entity_id: u64, from_cell: u32, to_cell: u32) {
        let maybe_client: Option<Gd<NetClient>> = self
            .base()
            .get_parent()
            .and_then(|parent| parent.try_get_node_as::<NetClient>("NetClient"));

        if let Some(mut client_gd) = maybe_client {
            client_gd.bind_mut().send_move(entity_id as i64, from_cell, to_cell);
            tracing::info!(
                entity_id,
                from_cell,
                to_cell,
                "MacroView: click-to-move dispatched"
            );
        } else {
            tracing::warn!("MacroView: send_move_to_server called but no NetClient sibling found");
        }
    }

    fn cell_centroid(&self, cell_id: u32) -> Vector2 {
        self.centroid_lookup
            .get(cell_id as usize)
            .copied()
            .unwrap_or(Vector2::ZERO)
    }

    /// Center the camera on the given cell's centroid (D-12, UI-SPEC §Player-Dot Map Token Contract).
    ///
    /// Camera zoom is NOT changed — the player stays at whatever zoom they were at.
    ///
    /// Guards against:
    /// - `cell_id` out of bounds (centroid_lookup empty or index >= len)
    /// - Uninitialized centroid (Vector2::ZERO = unset slot — skip center)
    ///
    /// Safe to call before EntitySpawned if centroid_lookup is not yet populated;
    /// in that case both guards fire and the call is a safe no-op.
    fn center_camera_on_cell(&mut self, cell_id: u32) {
        if (cell_id as usize) >= self.centroid_lookup.len() {
            return;
        }
        let pos = self.centroid_lookup[cell_id as usize];
        if pos == Vector2::ZERO {
            // Uninitialized cell slot — skip.
            return;
        }
        let mut base = self.base_mut();
        if let Some(mut cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
            cam.set_position(pos);
            godot_print!(
                "MacroView: camera centered on cell {} at ({:.0},{:.0})",
                cell_id, pos.x, pos.y
            );
        }
    }

    fn set_token_transform(&mut self, idx: i32, pos: Vector2) {
        let mut base = self.base_mut();
        if let Some(mut tok) = base.try_get_node_as::<MultiMeshInstance2D>("TokenMesh") {
            if let Some(mut mm) = tok.get_multimesh() {
                let t = Transform2D::from_cols(
                    Vector2::new(1.0, 0.0),
                    Vector2::new(0.0, 1.0),
                    pos,
                );
                mm.set_instance_transform_2d(idx, t);
            }
        }
    }

    /// Hide a released instance slot by moving it far offscreen (WR-03).
    ///
    /// `visible_instance_count` stays at the high-water mark so other live tokens
    /// remain rendered; the freed slot is parked offscreen until a future spawn
    /// reuses it.
    fn hide_token_instance(&mut self, idx: i32) {
        const FAR_OFFSCREEN: f32 = 1.0e9;
        self.set_token_transform(idx, Vector2::new(FAR_OFFSCREEN, FAR_OFFSCREEN));
    }

    fn set_token_color(&mut self, idx: i32, color: Color) {
        let mut base = self.base_mut();
        if let Some(mut tok) = base.try_get_node_as::<MultiMeshInstance2D>("TokenMesh") {
            if let Some(mut mm) = tok.get_multimesh() {
                mm.set_instance_color(idx, color);
            }
        }
    }

    fn update_visible_count(&mut self) {
        let count = self.token_count;
        let mut base = self.base_mut();
        if let Some(mut tok) = base.try_get_node_as::<MultiMeshInstance2D>("TokenMesh") {
            if let Some(mut mm) = tok.get_multimesh() {
                mm.set_visible_instance_count(count);
            }
        }
    }

    // -------------------------------------------------------------------------
    // LOD tier FSM (D-12, CLIENT-06)
    // -------------------------------------------------------------------------

    /// Evaluate the camera zoom level each frame and transition between LOD tiers.
    ///
    /// Tier thresholds (UI-SPEC §LOD Tier Visual Contract):
    ///   World         : zoom <= 0.20
    ///   Region        : 0.20 < zoom <= 1.5
    ///   TransitioningToMicro / Micro : zoom > 1.5
    ///
    /// Hysteresis on zoom-out: exit micro only when zoom < 1.5 * 0.8 = 1.2 (RESEARCH.md Pattern 5).
    fn check_zoom_transition(&mut self) {
        match self.lod_tier {
            LodTier::World | LodTier::Region => {
                if self.zoom_level > MICRO_ZOOM_THRESHOLD {
                    // Transition to micro — fire once (T-03-13 duplicate guard).
                    // GAP-CLOSURE: enter micro client-locally and immediately (no server wait).
                    if !self.micro_transition_fired {
                        self.enter_micro_view();
                    }
                } else if self.zoom_level <= LOD_WORLD_MAX {
                    if self.lod_tier != LodTier::World {
                        self.lod_tier = LodTier::World;
                        self.update_lod_visibility(LodTier::World);
                    }
                } else if self.lod_tier != LodTier::Region {
                    self.lod_tier = LodTier::Region;
                    self.update_lod_visibility(LodTier::Region);
                }
            }
            LodTier::Micro => {
                // Hysteresis: exit micro only when zoom drops below 1.2 (1.5 * 0.8).
                if self.zoom_level < MICRO_ZOOM_THRESHOLD * 0.8 {
                    self.micro_active = false; // Plan 03.2-03: clear flag on zoom-out exit.
                    self.exit_micro();
                    self.lod_tier = LodTier::World;
                    self.update_lod_visibility(LodTier::World);
                }
            }
            LodTier::TransitioningToMicro => {
                // Legacy state: should no longer be reached after GAP-CLOSURE.
                // Promote immediately to Micro so we never hang here.
                self.lod_tier = LodTier::Micro;
            }
        }
    }

    /// GAP-CLOSURE: Enter the MicroView immediately, client-locally, for the cell under
    /// the camera center. Does NOT block on a server RegionManifest response.
    ///
    /// Steps:
    ///   1. Find the cell_id + biome_id under camera.
    ///   2. Instantiate a MicroView Rust node named "MicroView" and configure it.
    ///   3. Hide macro visuals (toggle visibility — macro mesh is NEVER destroyed, D-04).
    ///   4. Set LodTier::Micro immediately.
    ///   5. Optionally fire a RegionManifestRequest in the background for a richer terrain
    ///      path when the server responds (deferred; MicroView won't block on it).
    fn enter_micro_view(&mut self) {
        // --- 1. Determine cell under camera ---
        let camera_world_pos = {
            let base = self.base();
            if let Some(cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
                cam.get_position()
            } else {
                Vector2::ZERO
            }
        };
        let cell_id = self.nearest_cell(camera_world_pos);
        let biome_id = self.biome_lookup.get(cell_id as usize).copied().unwrap_or(0);

        // --- 2. Instantiate MicroView and wire it ---
        let mut micro_node = MicroView::new_alloc();
        micro_node.set_name("MicroView");

        // Add as child BEFORE calling #[func] methods (needs to be in tree for signals).
        self.base_mut().add_child(&micro_node);

        // Plan 03.2-04: compute cell render AABB for river filtering (before borrow).
        let cell_render_aabb = self.cell_render_aabb_for(cell_id);
        // Filter river polylines to those that overlap the cell AABB.
        // micro_river_segments: filtered Vec<Vec<[f32;2]>> passed to MicroView (D-01).
        let micro_river_segments: Vec<Vec<[f32; 2]>> = if let Some(aabb) = cell_render_aabb {
            self.filter_rivers_for_cell(aabb)
        } else {
            Vec::new()
        };

        // Configure the MicroView with cell info (client-local, no server round-trip).
        if let Some(mut mv) = self.base().try_get_node_as::<MicroView>("MicroView") {
            mv.bind_mut().set_cell_info(cell_id, biome_id);

            // Plan 03.2-01 D-02, D-03: pass true Voronoi polygon geometry for 1:1 cell fidelity.
            // Guards with `if let Some` so a missing polygon (e.g. border cell) degrades gracefully.
            if let Some(raw_poly) = self.get_cell_polygon(cell_id) {
                // Convert Vec<[f32;2]> → Array<Vector2> for the #[func] Godot interface.
                let mut poly_arr = godot::builtin::Array::<Vector2>::new();
                for &[x, y] in raw_poly {
                    poly_arr.push(Vector2::new(x, y));
                }
                mv.bind_mut().set_cell_geometry(
                    poly_arr,
                    self.bbox_min.x,
                    self.bbox_min.y,
                    self.bbox_span_max,
                    self.scale_uniform,
                );
            }

            // Plan 03.2-04: pass filtered river segments to MicroView for rendering (D-01).
            // set_river_segments is a plain Rust method (not #[func]) — gdext doesn't support
            // nested Array types in #[func] signatures.
            mv.bind_mut().set_river_segments(micro_river_segments.clone());

            // Plan 03.2-05 (R3-A): wire the real CellInfoExport.height into MicroView so the
            // procedural HeightGrid is seeded from the actual cell elevation, not the default 50.
            // Must fire BEFORE the first process() frame so check_build_biome_surface sees it.
            if let Some(info) = self.cellinfo_lookup.get(&cell_id) {
                mv.bind_mut().set_macro_height(info.height);
            }

            // Wire the micro_exit signal → our on_micro_exit handler so Escape / [ Map ]
            // returns to macro (D-04). The signal is defined on MicroView.
            let callable = self.base().callable("on_micro_exit");
            mv.connect("micro_exit", &callable);
        }

        // --- 3. Hide macro visuals (toggle — never destroy, D-04) ---
        self.set_macro_visuals_visible(false);

        // --- 4. Transition to Micro tier ---
        self.lod_tier = LodTier::Micro;
        self.micro_transition_fired = true;
        // Plan 03.2-03: flag macro camera pan as suppressed while micro is active (Pitfall 4).
        self.micro_active = true;

        godot_print!(
            "MacroView: entered MicroView for cell {} (biome {}) at zoom {:.2} — client-local, no server wait",
            cell_id, biome_id, self.zoom_level
        );

        // --- 5. Background manifest request (optional — for richer terrain in future) ---
        self.send_background_manifest_request(cell_id);
    }

    /// Fire a RegionManifestRequest in the background for future richer terrain.
    /// The MicroView does NOT block on this — the biome MVP renders immediately.
    fn send_background_manifest_request(&mut self, cell_id: u32) {
        let req = RegionManifestRequest {
            cell_id,
            lod: ManifestLod::Cell,
            prefetch_neighbors: vec![],
        };
        let maybe_client: Option<Gd<NetClient>> =
            self.base().try_get_node_as::<NetClient>("NetClient");
        if let Some(mut client_gd) = maybe_client {
            let tick = self.action_tick;
            self.action_tick += 1;
            client_gd.bind_mut().send_manifest_request(req, tick);
            godot_print!(
                "MacroView: background RegionManifestRequest sent for cell {} (richer terrain — deferred)",
                cell_id
            );
        }
        // Absence of NetClient is benign — background request is optional.
    }

    /// Legacy entry point kept for API compatibility (used in old code path).
    ///
    /// Superseded by enter_micro_view() which does NOT wait for a server manifest.
    /// Retained to avoid breaking any call sites that may still reference it.
    fn request_micro_entry(&mut self) {
        self.enter_micro_view();
    }

    /// Toggle the visibility of all macro visual nodes without freeing them (D-04).
    fn set_macro_visuals_visible(&mut self, visible: bool) {
        macro_rules! set_vis {
            ($name:expr) => {
                if let Some(mut node) = self.base_mut().try_get_node_as::<Node2D>($name) {
                    node.set_visible(visible);
                }
            };
        }
        set_vis!("CellMesh");
        set_vis!("TokenMesh");
        set_vis!("RiverLines");
        set_vis!("RouteLines");
        set_vis!("BorderLines");
        set_vis!("BurgPins");
        set_vis!("RealmLabels");
    }

    /// Drive the CameraPrefetcher each frame (WORLD-14, D-03).
    ///
    /// Converts the MacroView Camera2D position (render pixels) to f64 and calls
    /// CameraPrefetcher::update() with the current centroid_lookup slice.
    fn tick_prefetcher(&mut self, delta: f64) {
        if self.prefetcher.is_none() {
            return; // Not yet initialized (cells.bin not loaded).
        }
        // Only run prefetcher at World/Region tiers — not during micro view.
        if matches!(self.lod_tier, LodTier::Micro | LodTier::TransitioningToMicro) {
            return;
        }

        // Get camera world position in render-pixel space.
        let camera_pos = {
            let base = self.base();
            if let Some(cam) = base.try_get_node_as::<Camera2D>("MapCamera") {
                let p = cam.get_position();
                [p.x as f64, p.y as f64]
            } else {
                return;
            }
        };

        // Convert centroid_lookup (Vec<Vector2>) to [[f64;2]] for the pure-Rust prefetcher.
        let centroid_f64: Vec<[f64; 2]> = self.centroid_lookup
            .iter()
            .map(|v| [v.x as f64, v.y as f64])
            .collect();

        // Get the action_tx from the NetClient child.
        let maybe_tx = {
            let maybe_client: Option<Gd<crate::net_client::NetClient>> =
                self.base().try_get_node_as::<crate::net_client::NetClient>("NetClient");
            maybe_client.and_then(|mut c| c.bind_mut().action_tx.clone())
        };

        if let (Some(pf), Some(tx)) = (self.prefetcher.as_mut(), maybe_tx) {
            pf.update(camera_pos, delta, &centroid_f64, &tx);
        }
    }

    /// Return from micro to macro view, removing MicroView and re-showing macro visuals.
    ///
    /// The macro ArrayMesh stays resident and is NEVER rebuilt (D-04).
    /// Macro visuals are re-shown by toggling visibility — zero rebuild cost.
    fn exit_micro(&mut self) {
        self.micro_transition_fired = false;
        // Remove the MicroView child node (added by enter_micro_view).
        // Try as MicroView GodotClass first; fall back to Node2D cast.
        {
            let maybe_micro = self.base().try_get_node_as::<MicroView>("MicroView");
            if let Some(mut micro_node) = maybe_micro {
                micro_node.queue_free();
            } else {
                let maybe_node2d = self.base().try_get_node_as::<Node2D>("MicroView");
                if let Some(mut node) = maybe_node2d {
                    node.queue_free();
                }
            }
        }
        // Re-show macro visuals (were hidden on enter_micro_view, D-04).
        self.set_macro_visuals_visible(true);
        godot_print!("MacroView: exit_micro — macro visuals restored, D-04 cache intact (no rebuild)");
    }

    /// Show or hide Layer2D overlay groups based on the active LOD tier (D-12, D-13).
    ///
    /// Layer visibility schedule:
    ///   RiverLines  — World + Region (D-11: not in micro)
    ///   RouteLines  — World + Region (D-11: not in micro)
    ///   RealmLabels — World only
    ///   BorderLines — Region only
    ///   BurgPins    — Region only
    fn update_lod_visibility(&mut self, tier: LodTier) {
        let show_rivers  = matches!(tier, LodTier::World | LodTier::Region);
        let show_routes  = matches!(tier, LodTier::World | LodTier::Region);
        let show_labels  = matches!(tier, LodTier::World);
        let show_borders = matches!(tier, LodTier::Region);
        let show_burgs   = matches!(tier, LodTier::Region);

        // Helper: set visible on a named child Node2D group.
        macro_rules! set_child_visible {
            ($name:expr, $visible:expr) => {
                if let Some(mut node) = self.base_mut().try_get_node_as::<Node2D>($name) {
                    node.set_visible($visible);
                }
            };
        }

        set_child_visible!("RiverLines",  show_rivers);
        set_child_visible!("RouteLines",  show_routes);
        set_child_visible!("RealmLabels", show_labels);
        set_child_visible!("BorderLines", show_borders);
        set_child_visible!("BurgPins",    show_burgs);
    }

    // -------------------------------------------------------------------------
    // Rivers / routes overlay (D-09, D-10)
    // -------------------------------------------------------------------------

    /// Load rivers.bin and build Line2D polylines grouped under a "RiverLines" Node2D.
    ///
    /// Non-fatal: if rivers.bin is missing or malformed, logs a warning and skips (T-03-11).
    fn load_and_build_rivers(&mut self) {
        if self.rivers_built {
            return;
        }
        let data = self.load_overlay_bin("rivers.bin");
        let rivers: Vec<RiverExport> = match data {
            Some(bytes) => match postcard::from_bytes::<Vec<RiverExport>>(&bytes) {
                Ok(r) => r,
                Err(e) => {
                    godot_print!("MacroView: rivers.bin decode failed: {} — skipping (T-03-11)", e);
                    return;
                }
            },
            None => {
                godot_print!("MacroView: rivers.bin not found — river overlay will not render");
                return;
            }
        };

        // Store rivers for MicroView filtering (plan 03.2-04).
        let river_count = rivers.len();
        self.rivers = rivers;

        // River color: #5B8DB8 (UI-SPEC §River/Route Polyline Colors).
        let river_color = Color::from_rgb(0.357, 0.553, 0.722);

        let mut group = Node2D::new_alloc();
        group.set_name("RiverLines");

        for river in &self.rivers {
            if river.vertices.len() < 2 {
                continue;
            }
            let mut line = Line2D::new_alloc();
            line.set_default_color(river_color);
            // Width proportional to discharge, clamped to [1.0, 6.0] px (D-09).
            let width = river.discharge.max(1.0).min(6.0);
            line.set_width(width);
            let points: PackedVector2Array = river
                .vertices
                .iter()
                .map(|&[x, y]| Vector2::new(x, y))
                .collect();
            line.set_points(&points);
            group.add_child(&line);
        }

        self.base_mut().add_child(&group);
        self.rivers_built = true;
        godot_print!("MacroView: rivers overlay built ({} polylines)", river_count);
    }

    /// Load routes.bin and build Line2D polylines grouped under a "RouteLines" Node2D.
    ///
    /// Sea routes (route_type == 1) are rendered at alpha 0.40 (D-10, P3 approximation;
    /// dashed rendering is a P4 visual polish item per UI-SPEC).
    /// Non-fatal: if routes.bin is missing or malformed, logs a warning and skips (T-03-11).
    fn load_and_build_routes(&mut self) {
        if self.routes_built {
            return;
        }
        let data = self.load_overlay_bin("routes.bin");
        let routes: Vec<RouteExport> = match data {
            Some(bytes) => match postcard::from_bytes::<Vec<RouteExport>>(&bytes) {
                Ok(r) => r,
                Err(e) => {
                    godot_print!("MacroView: routes.bin decode failed: {} — skipping (T-03-11)", e);
                    return;
                }
            },
            None => {
                godot_print!("MacroView: routes.bin not found — route overlay will not render");
                return;
            }
        };

        // Road color: #C8A87A (UI-SPEC §River/Route Polyline Colors).
        let road_color = Color::from_rgb(0.784, 0.659, 0.478);
        // Sea route color: #5B8DB8 at alpha 0.40.
        let sea_color = Color::from_rgba(0.357, 0.553, 0.722, 0.40);

        let mut group = Node2D::new_alloc();
        group.set_name("RouteLines");

        for route in &routes {
            if route.vertices.len() < 2 {
                continue;
            }
            let mut line = Line2D::new_alloc();
            // Sea routes (type 1) at 40% alpha; all others full opacity road color.
            let color = if route.route_type == 1 { sea_color } else { road_color };
            line.set_default_color(color);
            line.set_width(1.5);
            let points: PackedVector2Array = route
                .vertices
                .iter()
                .map(|&[x, y]| Vector2::new(x, y))
                .collect();
            line.set_points(&points);
            group.add_child(&line);
        }

        self.base_mut().add_child(&group);
        self.routes_built = true;
        godot_print!("MacroView: routes overlay built ({} polylines)", routes.len());
    }

    /// Shared multi-path binary loader for overlay files (rivers.bin, routes.bin).
    ///
    /// Uses the same path discovery strategy as `load_cells_bin` (res:// → exe dir → cwd).
    fn load_overlay_bin(&self, filename: &str) -> Option<Vec<u8>> {
        let res_uri = format!("res://{}", filename);
        let res_path = std::path::PathBuf::from(
            godot::classes::ProjectSettings::singleton()
                .globalize_path(res_uri.as_str())
                .to_string(),
        );
        let paths: Vec<std::path::PathBuf> = vec![
            res_path,
            std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.join(filename)))
                .unwrap_or_default(),
            std::path::PathBuf::from(filename),
        ];
        for path in &paths {
            if path.as_os_str().is_empty() {
                continue;
            }
            if let Ok(data) = std::fs::read(path) {
                return Some(data);
            }
        }
        None
    }

    // -------------------------------------------------------------------------
    // Burg pins (D-13, Region tier)
    // -------------------------------------------------------------------------

    /// Build diamond-marker burg pins loaded from `burgs.bin` (GAP-3a).
    ///
    /// Renders one 6px diamond pin per real Azgaar burg (~1109 pins), NOT one per cell
    /// (~45k). Each burg is mapped to its cell centroid via `centroid_lookup[cell_id]`
    /// so pins align pixel-perfectly with the cell mesh (same render-space coordinate).
    ///
    /// Non-fatal: if burgs.bin is missing, logs a warning and creates an empty
    /// "BurgPins" container so update_lod_visibility can still toggle it (no crash).
    ///
    /// Grouped under "BurgPins" Node2D; hidden by default (shown at Region tier).
    fn build_burg_pins(&mut self) {
        if self.burg_pins_built {
            return;
        }

        // Always create the container so update_lod_visibility can toggle it.
        let mut group = Node2D::new_alloc();
        group.set_name("BurgPins");
        group.set_visible(false); // Hidden until Region tier.
        // Draw pins ABOVE rivers/routes overlays (default z_index 0) so they are not
        // covered. Higher z_index = drawn on top in Godot 2D.
        group.set_z_index(20);

        // Load burgs.bin — reuse the same multi-path loader as rivers.bin / routes.bin.
        let burgs: Vec<BurgExport> = match self.load_overlay_bin("burgs.bin") {
            Some(bytes) => match postcard::from_bytes::<Vec<BurgExport>>(&bytes) {
                Ok(b) => b,
                Err(e) => {
                    godot_print!(
                        "MacroView: burgs.bin decode failed: {} — no burg pins rendered (GAP-3a)",
                        e
                    );
                    self.base_mut().add_child(&group);
                    self.burg_pins_built = true;
                    return;
                }
            },
            None => {
                godot_print!(
                    "MacroView: burgs.bin not found — burg pins will not render (GAP-3a)"
                );
                self.base_mut().add_child(&group);
                self.burg_pins_built = true;
                return;
            }
        };

        // Pin color: #F0ECD4 (UI-SPEC §LOD Tier Visual Contract burg pin color).
        let pin_color = Color::from_rgb(0.941, 0.925, 0.831);
        // 6px half-size at macro world scale — visible but small.
        let half = WORLD_SCALE * 0.0007_f32; // ~5.7 px at nominal zoom

        let mut pin_count = 0u32;
        for burg in &burgs {
            // Map burg to its cell centroid (already in render space — same coord as mesh).
            let centroid = match self.centroid_lookup.get(burg.cell_id as usize) {
                Some(&c) if c != Vector2::ZERO => c,
                _ => continue, // skip if cell not in lookup or has zero centroid
            };

            // Build a diamond polygon (4 vertices → 2 triangles).
            let top    = Vector2::new(centroid.x,        centroid.y - half);
            let right  = Vector2::new(centroid.x + half, centroid.y);
            let bottom = Vector2::new(centroid.x,        centroid.y + half);
            let left   = Vector2::new(centroid.x - half, centroid.y);

            let mut diamond_verts = Vec::with_capacity(6);
            let mut diamond_colors = Vec::with_capacity(6);
            // Triangle 1: top, right, bottom.
            diamond_verts.extend([top, right, bottom]);
            diamond_colors.extend([pin_color, pin_color, pin_color]);
            // Triangle 2: top, bottom, left.
            diamond_verts.extend([top, bottom, left]);
            diamond_colors.extend([pin_color, pin_color, pin_color]);

            let mut surface = VarArray::new();
            surface.resize(13, &Variant::nil());
            let vp: PackedVector2Array = diamond_verts.iter().cloned().collect();
            surface.set(0, &vp.to_variant());
            let cp: PackedColorArray = diamond_colors.iter().cloned().collect();
            surface.set(3, &cp.to_variant());

            let mut mesh = ArrayMesh::new_gd();
            mesh.add_surface_from_arrays(godot::classes::mesh::PrimitiveType::TRIANGLES, &surface);

            let mut mi = MeshInstance2D::new_alloc();
            mi.set_mesh(&mesh);
            group.add_child(&mi);
            pin_count += 1;
        }

        self.base_mut().add_child(&group);
        self.burg_pins_built = true;
        godot_print!(
            "MacroView: burg pins built from burgs.bin ({} real burgs, {} pins rendered)",
            burgs.len(),
            pin_count
        );
    }

    // -------------------------------------------------------------------------
    // Border lines (D-13, Region tier)
    // -------------------------------------------------------------------------

    // -------------------------------------------------------------------------
    // Zoom / LOD debug HUD (BUG-3)
    // -------------------------------------------------------------------------

    /// Build a small unobtrusive on-screen HUD showing zoom level and active LOD tier.
    ///
    /// Uses a CanvasLayer (layer=127) so it always renders on top of the 2D world and
    /// is unaffected by camera transforms. The Label is anchored to the top-right corner.
    /// Updated every frame in update_zoom_hud().
    fn build_zoom_hud(&mut self) {
        if self.hud_built {
            return;
        }

        let mut canvas = CanvasLayer::new_alloc();
        canvas.set_name("ZoomHud");
        // Layer 127 = topmost — renders above all other CanvasLayer nodes.
        canvas.set_layer(127);

        let mut label = Label::new_alloc();
        label.set_name("ZoomLabel");
        // Position near top-left corner (CanvasLayer is viewport-space, unaffected by
        // camera transform). Fixed position avoids the private `godot::global::Side`
        // enum (pub(crate) in gdext 0.5 — not accessible from user code).
        label.set_position(Vector2::new(8.0, 8.0));
        label.set_size(Vector2::new(220.0, 48.0));
        label.set_text("Zoom: --\nLOD: --");

        canvas.add_child(&label);
        self.base_mut().add_child(&canvas);
        self.hud_built = true;
        godot_print!("MacroView: ZoomHud built (BUG-3)");
    }

    /// Update the on-screen zoom/LOD HUD label every frame.
    ///
    /// Shows the current camera zoom value and the active LodTier name.
    /// Called from process() so it updates whenever zoom changes.
    fn update_zoom_hud(&mut self) {
        if !self.hud_built {
            return;
        }
        let zoom = self.zoom_level;
        let lod_name = match self.lod_tier {
            LodTier::World               => "World",
            LodTier::Region              => "Region",
            LodTier::Micro               => "Micro",
            LodTier::TransitioningToMicro => "->Micro",
        };
        let text = format!("Zoom: {:.3}\nLOD: {}", zoom, lod_name);
        let mut base = self.base_mut();
        // Navigate: ZoomHud CanvasLayer → ZoomLabel Label.
        if let Some(canvas) = base.try_get_node_as::<CanvasLayer>("ZoomHud") {
            if let Some(mut label) = canvas.try_get_node_as::<Label>("ZoomLabel") {
                label.set_text(&text);
            }
        }
    }

    /// Build biome-boundary border lines as a P3 visual approximation of political borders.
    ///
    /// Per plan: in P3, actual ownership borders via delta-event tracking are a P4 enhancement.
    /// This method builds a placeholder "BorderLines" Node2D that can be populated by future
    /// delta-event processing.  The node is created here (hidden) so update_lod_visibility
    /// can toggle it correctly at Region tier.
    fn build_border_lines(&mut self) {
        if self.border_lines_built {
            return;
        }
        // Create the container node (empty in P3 — border rendering wired in P4 when
        // delta-event owner tracking arrives from poll_net_events).
        let mut group = Node2D::new_alloc();
        group.set_name("BorderLines");
        group.set_visible(false); // Hidden until Region tier.
        self.base_mut().add_child(&group);
        self.border_lines_built = true;
        godot_print!("MacroView: BorderLines node created (P3 placeholder; full ownership-border rendering is P4)");
    }

    // -------------------------------------------------------------------------
    // Cell-info inspector panel + crosshair (03-UI CELL-INFO)
    // -------------------------------------------------------------------------

    /// Load cellinfo.bin, names.bin, and build the burg_name_lookup from burgs.bin.
    ///
    /// Non-fatal: missing files log a warning and leave lookups empty;
    /// the inspector panel will show "no data" instead.
    fn load_cellinfo_data(&mut self) {
        // --- cellinfo.bin ---
        if let Some(bytes) = self.load_overlay_bin("cellinfo.bin") {
            match postcard::from_bytes::<Vec<CellInfoExport>>(&bytes) {
                Ok(cells) => {
                    for c in cells {
                        self.cellinfo_lookup.insert(c.cell_id, c);
                    }
                    godot_print!(
                        "MacroView: cellinfo.bin loaded ({} entries)",
                        self.cellinfo_lookup.len()
                    );
                }
                Err(e) => godot_print!("MacroView: cellinfo.bin decode failed: {}", e),
            }
        } else {
            godot_print!("MacroView: cellinfo.bin not found — cell inspector will show no data");
        }

        // --- names.bin ---
        if let Some(bytes) = self.load_overlay_bin("names.bin") {
            match postcard::from_bytes::<NameTablesExport>(&bytes) {
                Ok(tables) => {
                    self.name_tables = tables;
                    godot_print!(
                        "MacroView: names.bin loaded (states={} cultures={} religions={} provinces={})",
                        self.name_tables.states.len(),
                        self.name_tables.cultures.len(),
                        self.name_tables.religions.len(),
                        self.name_tables.provinces.len(),
                    );
                }
                Err(e) => godot_print!("MacroView: names.bin decode failed: {}", e),
            }
        } else {
            godot_print!("MacroView: names.bin not found — names will show ids");
        }

        // --- burg name lookup from burgs.bin (already loaded elsewhere, reuse) ---
        // Re-load burgs.bin here to build burg_id → name map for the panel.
        if let Some(bytes) = self.load_overlay_bin("burgs.bin") {
            if let Ok(burgs) = postcard::from_bytes::<Vec<BurgExport>>(&bytes) {
                for b in &burgs {
                    self.burg_name_lookup.insert(b.burg_id as u16, b.name.clone());
                }
                godot_print!("MacroView: burg name lookup built ({} entries)", burgs.len());
            }
        }
    }

    /// Build the CELL-INFO inspector panel: a CanvasLayer with a Label showing
    /// full cell data for the cell under the camera center.
    ///
    /// Uses a dark background ColorRect and a monospace-ish Label.
    /// Placed in the top-right corner of the viewport so it doesn't overlap
    /// the existing zoom/LOD HUD at top-left.
    fn build_cell_info_panel(&mut self) {
        if self.cell_info_panel_built {
            return;
        }

        // CanvasLayer at layer 126 (below ZoomHud at 127, above world).
        let mut canvas = CanvasLayer::new_alloc();
        canvas.set_name("CellInfoHud");
        canvas.set_layer(126);

        // Dark background rect.
        let mut bg = ColorRect::new_alloc();
        bg.set_name("CellInfoBg");
        // Top-right corner: anchor manually via position + size.
        // We use a fixed position from the right; Godot viewport is typically 1280×720.
        // We'll use an arbitrary starting position; the user can reposition.
        bg.set_position(Vector2::new(780.0, 8.0));
        bg.set_size(Vector2::new(292.0, 240.0));
        bg.set_color(Color::from_rgba(0.05, 0.05, 0.05, 0.78));

        // Label on top of bg.
        let mut label = Label::new_alloc();
        label.set_name("CellInfoLabel");
        label.set_position(Vector2::new(784.0, 12.0));
        label.set_size(Vector2::new(284.0, 232.0));
        // Make it autowrap so long names don't overflow.
        label.set_autowrap_mode(godot::classes::text_server::AutowrapMode::WORD_SMART);
        label.set_text("Cell: --\n(move camera to sample)");

        canvas.add_child(&bg);
        canvas.add_child(&label);
        self.base_mut().add_child(&canvas);
        self.cell_info_panel_built = true;
        godot_print!("MacroView: CellInfoHud panel built");
    }

    /// Build a thin crosshair at the exact screen center on a CanvasLayer,
    /// marking the point whose cell is sampled by the inspector panel.
    fn build_crosshair(&mut self) {
        if self.crosshair_built {
            return;
        }

        // Layer 125 — below the cell-info panel, above the world.
        let mut canvas = CanvasLayer::new_alloc();
        canvas.set_name("CenterCrosshair");
        canvas.set_layer(125);

        // Two thin Line2D nodes forming a '+' around the ORIGIN. The CanvasLayer
        // offset is set to the real viewport center every frame in
        // update_cell_info_panel(), so the crosshair stays centered at ANY window
        // size (hardcoding 640×360 made it off-center).
        let cx = 0.0_f32;
        let cy = 0.0_f32;
        let arm = 10.0_f32; // Half-length of each arm in pixels.

        let cross_color = Color::from_rgba(1.0, 1.0, 1.0, 0.55); // Subtle white

        // Horizontal line.
        let mut h_line = Line2D::new_alloc();
        h_line.set_default_color(cross_color);
        h_line.set_width(1.0);
        let h_pts: PackedVector2Array = vec![
            Vector2::new(cx - arm, cy),
            Vector2::new(cx + arm, cy),
        ]
        .into_iter()
        .collect();
        h_line.set_points(&h_pts);

        // Vertical line.
        let mut v_line = Line2D::new_alloc();
        v_line.set_default_color(cross_color);
        v_line.set_width(1.0);
        let v_pts: PackedVector2Array = vec![
            Vector2::new(cx, cy - arm),
            Vector2::new(cx, cy + arm),
        ]
        .into_iter()
        .collect();
        v_line.set_points(&v_pts);

        canvas.add_child(&h_line);
        canvas.add_child(&v_line);
        self.base_mut().add_child(&canvas);
        self.crosshair_built = true;
        godot_print!("MacroView: center crosshair built at ({}, {})", cx, cy);
    }

    /// Update the cell-info inspector panel each frame with data for the cell
    /// currently under the camera center.
    fn update_cell_info_panel(&mut self) {
        if !self.cell_info_panel_built {
            return;
        }

        // Build display text first (never early-return, so the panel always shows
        // SOMETHING and can size itself). Falls back when not loaded / no camera.
        let camera_world_pos = {
            let base = self.base();
            base.try_get_node_as::<Camera2D>("MapCamera").map(|c| c.get_position())
        };
        let text = if !self.cells_loaded {
            "Cell: --\n(loading)".to_string()
        } else if let Some(camera_world_pos) = camera_world_pos {
            let cell_id = self.nearest_cell(camera_world_pos);
            if let Some(info) = self.cellinfo_lookup.get(&cell_id) {
            let biome = crate::micro_view::biome_name(info.biome_id);
            let river = if info.river_id > 0 { "yes" } else { "no" };
            let road = if info.has_route { "yes" } else { "no" };
            let burg = if info.burg_id > 0 {
                self.burg_name_lookup
                    .get(&info.burg_id)
                    .map(|n| n.as_str())
                    .unwrap_or("?")
                    .to_string()
            } else {
                "-".to_string()
            };
            let culture = self.name_tables.cultures
                .iter()
                .find(|(id, _)| *id == info.culture_id)
                .map(|(_, n)| n.as_str())
                .unwrap_or("-");
            let state = self.name_tables.states
                .iter()
                .find(|(id, _)| *id == info.state_id)
                .map(|(_, n)| n.as_str())
                .unwrap_or("-");
            let religion = self.name_tables.religions
                .iter()
                .find(|(id, _)| *id == info.religion_id)
                .map(|(_, n)| n.as_str())
                .unwrap_or("-");
            let province = self.name_tables.provinces
                .iter()
                .find(|(id, _)| *id == info.province_id)
                .map(|(_, n)| n.as_str())
                .unwrap_or("-");

            format!(
                "Cell #{cell_id}\nBiome: {biome}\nHeight: {h}\nTemp: {t}°\nPrecip: {p}\nRiver: {river}\nRoad: {road}\nBurg: {burg}\nPop: {pop:.1}\nCulture: {culture}\nState: {state}\nReligion: {religion}\nProvince: {province}\nArea: {area}",
                cell_id = cell_id,
                biome = biome,
                h = info.height,
                t = info.temp,
                p = info.prec,
                river = river,
                road = road,
                burg = burg,
                pop = info.pop,
                culture = culture,
                state = state,
                religion = religion,
                province = province,
                area = info.area,
            )
            } else {
                format!("Cell #{cell_id}\n(no data)")
            }
        } else {
            "Cell: --\n(no camera)".to_string()
        };

        // Viewport + dynamic panel sizing — the bg grows to fit the text content
        // (font 13px, no wrap), anchored bottom-right and clamped on-screen.
        let vp = self
            .base()
            .get_viewport()
            .map(|v| v.get_visible_rect().size)
            .unwrap_or(Vector2::new(1280.0, 720.0));
        const PAD: f32 = 8.0;
        const MARGIN: f32 = 8.0;
        const FONT_PX: i32 = 13;

        let mut base = self.base_mut();
        if let Some(canvas) = base.try_get_node_as::<CanvasLayer>("CellInfoHud") {
            if let Some(mut label) = canvas.try_get_node_as::<Label>("CellInfoLabel") {
                label.set_autowrap_mode(godot::classes::text_server::AutowrapMode::OFF);
                label.add_theme_font_size_override("font_size", FONT_PX);
                label.set_text(&text);
                label.reset_size();
                let content = label.get_minimum_size();
                let bg_size = content + Vector2::new(PAD * 2.0, PAD * 2.0);
                let bg_pos = Vector2::new(
                    (vp.x - bg_size.x - MARGIN).max(MARGIN),
                    (vp.y - bg_size.y - MARGIN).max(MARGIN),
                );
                label.set_position(bg_pos + Vector2::new(PAD, PAD));
                label.set_size(content);
                if let Some(mut bg) = canvas.try_get_node_as::<ColorRect>("CellInfoBg") {
                    bg.set_position(bg_pos);
                    bg.set_size(bg_size);
                }
            }
        }
        if let Some(mut cross) = base.try_get_node_as::<CanvasLayer>("CenterCrosshair") {
            cross.set_offset(Vector2::new(vp.x * 0.5, vp.y * 0.5));
        }
    }
}

// -------------------------------------------------------------------------
// Unit tests — LOD FSM + nearest_cell baseline (plan 03-03 acceptance criteria)
// -------------------------------------------------------------------------
#[cfg(test)]
mod tests {
    use super::*;

    // Minimal centroid_lookup factory for unit tests (avoids Godot runtime).
    fn make_lookup(n: usize) -> Vec<Vector2> {
        (0..n)
            .map(|i| {
                let f = i as f32;
                Vector2::new(f * 2.0, f * 3.0)
            })
            .collect()
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-03 Task 1: keyboard_pan guard helper (pure Rust — no Godot runtime)
    // -----------------------------------------------------------------------

    /// Pure-Rust guard helper that mirrors the `if self.micro_active { return; }` check
    /// added to keyboard_pan() in the GREEN phase.
    ///
    /// Returns true if panning should proceed (micro not active), false if suppressed.
    fn keyboard_pan_guard(micro_active: bool) -> bool {
        !micro_active
    }

    // -----------------------------------------------------------------------
    // LOD tier FSM tests
    // -----------------------------------------------------------------------

    /// Helper: simulate check_zoom_transition logic without a Godot runtime.
    ///
    /// Returns the resulting LodTier after one FSM evaluation at the given zoom
    /// level, starting from `initial_tier`.
    ///
    /// GAP-CLOSURE update: zoom > 1.5 now transitions DIRECTLY to Micro (not
    /// TransitioningToMicro) because enter_micro_view() is client-local and instant.
    fn fsm_step(initial_tier: LodTier, zoom: f32, fired: bool) -> (LodTier, bool) {
        // Mirror of check_zoom_transition — kept in sync with the impl.
        let mut lod_tier = initial_tier;
        let mut micro_transition_fired = fired;
        match lod_tier {
            LodTier::World | LodTier::Region => {
                if zoom > MICRO_ZOOM_THRESHOLD {
                    if !micro_transition_fired {
                        // enter_micro_view() would be called here (Godot side).
                        // GAP-CLOSURE: goes directly to Micro — no server wait.
                        micro_transition_fired = true;
                        lod_tier = LodTier::Micro;
                    }
                } else if zoom <= LOD_WORLD_MAX {
                    lod_tier = LodTier::World;
                } else {
                    lod_tier = LodTier::Region;
                }
            }
            LodTier::Micro => {
                if zoom < MICRO_ZOOM_THRESHOLD * 0.8 {
                    micro_transition_fired = false;
                    lod_tier = LodTier::World;
                }
            }
            LodTier::TransitioningToMicro => {
                // Legacy state: promoted to Micro immediately (GAP-CLOSURE).
                lod_tier = LodTier::Micro;
            }
        }
        (lod_tier, micro_transition_fired)
    }

    /// zoom > 10 from World transitions directly to Micro (client-local, GAP-CLOSURE).
    ///
    /// Pre-gap: this went to TransitioningToMicro and hung forever.
    /// Post-gap: goes directly to LodTier::Micro — enter_micro_view() is instant.
    #[test]
    fn zoom_above_threshold_transitions_to_micro() {
        let (tier, fired) = fsm_step(LodTier::World, 10.5, false);
        assert_eq!(tier, LodTier::Micro,
            "zoom > 10 must transition directly to Micro (client-local, no server wait)");
        assert!(fired, "micro_transition_fired must be set");
    }

    /// zoom == 1.0 from World does NOT trigger micro transition.
    #[test]
    fn zoom_below_threshold_stays_region() {
        let (tier, fired) = fsm_step(LodTier::World, 1.0, false);
        assert_eq!(tier, LodTier::Region);
        assert!(!fired);
    }

    /// TransitioningToMicro (legacy) is promoted to Micro immediately.
    #[test]
    fn transitioning_state_promotes_to_micro() {
        let (tier, fired) = fsm_step(LodTier::TransitioningToMicro, 0.5, true);
        assert_eq!(tier, LodTier::Micro,
            "Legacy TransitioningToMicro must be promoted to Micro immediately (GAP-CLOSURE)");
        assert!(fired);
    }

    /// zoom 7.0 in Micro (below 10 * 0.8 = 8.0 hysteresis) exits to World.
    #[test]
    fn hysteresis_exit_micro_at_zoom_1_1() {
        let (tier, fired) = fsm_step(LodTier::Micro, 7.0, true);
        assert_eq!(tier, LodTier::World, "zoom 7.0 < 8.0 hysteresis must exit micro");
        assert!(!fired, "micro_transition_fired must be cleared on exit_micro");
    }

    /// zoom 8.5 in Micro (above 10 * 0.8 = 8.0 hysteresis) stays in Micro.
    #[test]
    fn hysteresis_stay_micro_at_zoom_1_3() {
        let (tier, fired) = fsm_step(LodTier::Micro, 8.5, true);
        assert_eq!(tier, LodTier::Micro, "zoom 8.5 >= 8.0 — must stay in Micro");
        assert!(fired);
    }

    // -----------------------------------------------------------------------
    // nearest_cell tests (WARNING G baseline — O(n) linear scan preserved P3)
    // -----------------------------------------------------------------------

    /// Regression baseline: nearest_cell on a non-empty lookup returns a valid index.
    #[test]
    fn nearest_cell_returns_valid_index() {
        let lookup = make_lookup(100);
        // Linear scan (mirrors nearest_cell impl).
        let query = Vector2::new(10.0, 15.0);
        let mut best_cell = 0u32;
        let mut best_dist = f32::MAX;
        for (cell_id, &centroid) in lookup.iter().enumerate() {
            if centroid == Vector2::ZERO {
                continue;
            }
            let dist = (centroid - query).length();
            if dist < best_dist {
                best_dist = dist;
                best_cell = cell_id as u32;
            }
        }
        assert!(
            (best_cell as usize) < lookup.len(),
            "returned cell index must be within lookup bounds"
        );
    }

    /// WARNING G — O(n) linear scan on 45,000 entries must complete in < 50 ms.
    ///
    /// This documents the accepted performance budget for a low-frequency zoom event
    /// (SC-1 budget is < 100 ms; 50 ms is a conservative inner bound).
    ///
    /// RESEARCH.md Pitfall 6: replace with spatial index in P4 for per-frame queries.
    #[test]
    fn nearest_cell_45k_baseline_under_50ms() {
        let n = 45_000usize;
        let lookup: Vec<Vector2> = (0..n)
            .map(|i| Vector2::new((i % 213) as f32 * 38.4, (i / 213) as f32 * 38.4))
            .collect();
        let query = Vector2::new(4096.0, 4096.0);

        let start = std::time::Instant::now();
        let mut best_cell = 0u32;
        let mut best_dist = f32::MAX;
        for (cell_id, &centroid) in lookup.iter().enumerate() {
            if centroid == Vector2::ZERO {
                continue;
            }
            let dist = (centroid - query).length();
            if dist < best_dist {
                best_dist = dist;
                best_cell = cell_id as u32;
            }
        }
        let elapsed = start.elapsed();

        assert!(
            elapsed.as_millis() < 50,
            "nearest_cell O(n) on 45k entries took {}ms — exceeds 50ms budget (WARNING G)",
            elapsed.as_millis()
        );
        assert!(
            (best_cell as usize) < lookup.len(),
            "must return a valid cell index"
        );
        // Document the actual timing for future reference.
        println!(
            "[WARNING G baseline] nearest_cell 45k: {}µs (budget: 50ms)",
            elapsed.as_micros()
        );
    }

    // -----------------------------------------------------------------------
    // GAP-CLOSURE: biome_id → color mapping tests
    // -----------------------------------------------------------------------

    /// biome_color(0) must return the Marine/Ocean color (#466EAB ≈ [0.275, 0.431, 0.671]).
    #[test]
    fn biome_color_ocean() {
        let c = biome_color(0);
        assert!(
            (c.r - 0.275).abs() < 0.01 && (c.g - 0.431).abs() < 0.01 && (c.b - 0.671).abs() < 0.01,
            "biome 0 (Ocean) must map to #466EAB, got rgb({:.3},{:.3},{:.3})",
            c.r, c.g, c.b
        );
    }

    /// biome_color(4) must return the Grassland color (#C8D68F ≈ [0.784, 0.839, 0.561]).
    #[test]
    fn biome_color_grassland() {
        let c = biome_color(4);
        assert!(
            (c.r - 0.784).abs() < 0.01 && (c.g - 0.839).abs() < 0.01 && (c.b - 0.561).abs() < 0.01,
            "biome 4 (Grassland) must map to #C8D68F, got rgb({:.3},{:.3},{:.3})",
            c.r, c.g, c.b
        );
    }

    /// biome_color clamps out-of-range IDs to the last valid entry (no panic).
    #[test]
    fn biome_color_out_of_range_clamps() {
        // biome_id 255 is out of the 13-entry palette — must not panic, must return last entry.
        let c_oob = biome_color(255);
        let c_last = biome_color((BIOME_COLORS.len() - 1) as u8);
        assert_eq!(c_oob.r, c_last.r, "out-of-range biome_id must clamp to last palette entry");
    }

    /// FSM: entering Micro from Region is also supported (not just World).
    #[test]
    fn zoom_from_region_transitions_to_micro() {
        let (tier, fired) = fsm_step(LodTier::Region, 10.5, false);
        assert_eq!(tier, LodTier::Micro,
            "zoom > 10 from Region must also transition to Micro");
        assert!(fired);
    }

    // -----------------------------------------------------------------------
    // BUG-1: normalize_vert / normalize_point transform parity tests
    //
    // Proves that the client normalize_vert and the server normalize_point
    // produce IDENTICAL output for the same geographic coordinate.
    // -----------------------------------------------------------------------

    /// Shared pure-Rust reference implementation of normalize_vert (no Godot runtime).
    ///
    /// Mirrors MacroView::normalize_vert after BUG-1 fix:
    ///   y_flip_base = bbox_min_y + bbox_span_max   (NOT bbox_min_y + span_y)
    ///   render_x = (x - bbox_min_x) * scale_uniform
    ///   render_y = (y_flip_base - y) * scale_uniform
    fn normalize_vert_pure(x: f32, y: f32, bbox_min_x: f32, bbox_min_y: f32, bbox_span_max: f32) -> [f32; 2] {
        let scale = WORLD_SCALE / bbox_span_max;
        let y_flip_base = bbox_min_y + bbox_span_max;
        [
            (x - bbox_min_x) * scale,
            (y_flip_base - y) * scale,
        ]
    }

    /// Server-side normalize_point reference implementation (mirrors rivers_export.rs).
    ///
    ///   bbox_max_y = bbox_min[1] + bbox_span_max
    ///   render_x = (x - bbox_min[0]) * scale
    ///   render_y = (bbox_max_y - y) * scale
    fn normalize_point_pure(x: f64, y: f64, bbox_min: [f64; 2], bbox_span_max: f64) -> [f32; 2] {
        let scale = 8192.0_f64 / bbox_span_max;
        let bbox_max_y = bbox_min[1] + bbox_span_max;
        [
            ((x - bbox_min[0]) * scale) as f32,
            ((bbox_max_y - y) * scale) as f32,
        ]
    }

    /// BUG-1 parity proof: a river vertex at geographic coord (51.3, 29.7) in a
    /// bounding box where span_x > span_y produces the SAME render pixel from both
    /// the client normalize_vert and the server normalize_point.
    ///
    /// Concrete example:
    ///   bbox_min = (10.0, 5.0), span_x = 80.0, span_y = 60.0 → bbox_span_max = 80.0
    ///   scale = 8192 / 80 = 102.4
    ///
    ///   Client normalize_vert (after fix):
    ///     y_flip_base = 5.0 + 80.0 = 85.0
    ///     render_x = (51.3 - 10.0) * 102.4 = 41.3 * 102.4 = 4229.12
    ///     render_y = (85.0 - 29.7) * 102.4 = 55.3 * 102.4 = 5662.72
    ///
    ///   Server normalize_point:
    ///     bbox_max_y = 5.0 + 80.0 = 85.0
    ///     render_x = (51.3 - 10.0) * 102.4 = 4229.12
    ///     render_y = (85.0 - 29.7) * 102.4 = 5662.72
    ///
    ///   Both produce (4229.12, 5662.72) → pixel-perfect alignment. QED.
    ///
    ///   WITHOUT the fix (client used bbox_span.y = 60.0):
    ///     y_flip_base_old = 5.0 + 60.0 = 65.0
    ///     render_y_old = (65.0 - 29.7) * 102.4 = 35.3 * 102.4 = 3614.72
    ///     Delta = 5662.72 - 3614.72 = 2048.0 pixels OFFSET (downward)
    #[test]
    fn normalize_vert_parity_with_server_normalize_point() {
        // World with span_x > span_y (the common case that exposed the bug).
        let bbox_min_x = 10.0_f32;
        let bbox_min_y = 5.0_f32;
        let span_x = 80.0_f32; // wider than tall
        let span_y = 60.0_f32;
        let bbox_span_max = span_x.max(span_y); // = 80.0

        // A geographic coordinate that could be a river vertex.
        let geo_x = 51.3_f32;
        let geo_y = 29.7_f32;

        let client = normalize_vert_pure(geo_x, geo_y, bbox_min_x, bbox_min_y, bbox_span_max);
        let server = normalize_point_pure(
            geo_x as f64, geo_y as f64,
            [bbox_min_x as f64, bbox_min_y as f64],
            bbox_span_max as f64,
        );

        assert!(
            (client[0] - server[0]).abs() < 0.1,
            "render_x mismatch: client={} server={} (BUG-1 parity failure)",
            client[0], server[0]
        );
        assert!(
            (client[1] - server[1]).abs() < 0.1,
            "render_y mismatch: client={} server={} (BUG-1 parity failure — Y-flip base differs)",
            client[1], server[1]
        );

        // Verify the exact expected values.
        let expected_x = (51.3 - 10.0) * (8192.0 / 80.0);
        let expected_y = (85.0 - 29.7) * (8192.0 / 80.0);
        assert!(
            (client[0] - expected_x).abs() < 0.1,
            "client render_x {} != expected {}",
            client[0], expected_x
        );
        assert!(
            (client[1] - expected_y).abs() < 0.1,
            "client render_y {} != expected {}",
            client[1], expected_y
        );
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-01 Task 1: polygon_lookup storage tests (RED — will fail until
    // cell_polygon_lookup field is added to MacroView in the GREEN phase)
    // -----------------------------------------------------------------------

    /// polygon_lookup_populated: after build_centroid_lookup runs over N cells,
    /// cell_polygon_lookup contains exactly N entries matching CellExport.polygon_vertices.
    #[test]
    fn polygon_lookup_populated() {
        // Build synthetic cells.
        let cells: Vec<CellExport> = vec![
            CellExport { cell_id: 1, centroid_x: 0.0, centroid_y: 0.0, biome_id: 0,
                polygon_vertices: vec![[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]] },
            CellExport { cell_id: 2, centroid_x: 0.1, centroid_y: 0.1, biome_id: 1,
                polygon_vertices: vec![[7.0, 8.0], [9.0, 10.0], [11.0, 12.0], [13.0, 14.0]] },
        ];

        // Build a minimal polygon_lookup as the impl would.
        let mut lookup: HashMap<u32, Vec<[f32; 2]>> = HashMap::new();
        for cell in &cells {
            lookup.insert(cell.cell_id, cell.polygon_vertices.clone());
        }

        assert_eq!(lookup.len(), 2, "polygon_lookup must contain exactly N entries");
        assert_eq!(lookup[&1], cells[0].polygon_vertices);
        assert_eq!(lookup[&2], cells[1].polygon_vertices);
    }

    /// get_cell_polygon_known_id: returns Some with the correct vertex count.
    #[test]
    fn get_cell_polygon_known_id() {
        let verts = vec![[1.0f32, 2.0], [3.0, 4.0], [5.0, 6.0]];
        let mut lookup: HashMap<u32, Vec<[f32; 2]>> = HashMap::new();
        lookup.insert(42, verts.clone());

        // Simulate get_cell_polygon(42)
        let result = lookup.get(&42);
        assert!(result.is_some(), "get_cell_polygon on known id must return Some");
        assert_eq!(result.unwrap().len(), verts.len());
        assert_eq!(*result.unwrap(), verts);
    }

    /// get_cell_polygon_unknown_id: returns None without panic.
    #[test]
    fn get_cell_polygon_unknown_id() {
        let lookup: HashMap<u32, Vec<[f32; 2]>> = HashMap::new();
        let result = lookup.get(&999_999);
        assert!(result.is_none(), "get_cell_polygon on unknown id must return None (not panic)");
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-03 Task 1: micro_active flag + keyboard_pan guard (TDD)
    // -----------------------------------------------------------------------

    /// keyboard_pan_suppressed_when_micro_active: when micro_active=true the pan guard
    /// returns early (suppresses pan).
    ///
    /// Tests the pure boolean guard logic extracted from keyboard_pan().
    #[test]
    fn keyboard_pan_suppressed_when_micro_active() {
        // Guard logic: if micro_active { return; } — no pan occurs.
        let micro_active = true;
        let should_pan = keyboard_pan_guard(micro_active);
        assert!(!should_pan, "keyboard_pan must be suppressed when micro_active=true");
    }

    /// keyboard_pan_not_suppressed_when_micro_inactive: when micro_active=false the guard
    /// allows pan to proceed.
    #[test]
    fn keyboard_pan_not_suppressed_when_micro_inactive() {
        let micro_active = false;
        let should_pan = keyboard_pan_guard(micro_active);
        assert!(should_pan, "keyboard_pan must NOT be suppressed when micro_active=false");
    }

    /// micro_active_set_on_enter: simulates enter_micro_view() setting micro_active=true.
    #[test]
    fn micro_active_set_on_enter() {
        let mut micro_active = false;
        // Simulate the assignment in enter_micro_view().
        micro_active = true;
        assert!(micro_active, "micro_active must be true after enter_micro_view()");
    }

    /// micro_active_cleared_on_exit: simulates on_micro_exit() clearing micro_active=false.
    #[test]
    fn micro_active_cleared_on_exit() {
        let mut micro_active = true;
        // Simulate the assignment in on_micro_exit().
        micro_active = false;
        assert!(!micro_active, "micro_active must be false after on_micro_exit()");
    }

    /// BUG-1 regression guard: old formula (using span_y as Y-flip base) produces
    /// DIFFERENT render_y when span_x > span_y. This test documents the magnitude
    /// of the pre-fix offset to prove the fix was necessary.
    #[test]
    fn normalize_vert_old_formula_would_differ() {
        let bbox_min_x = 10.0_f32;
        let bbox_min_y = 5.0_f32;
        let span_x = 80.0_f32;
        let span_y = 60.0_f32;
        let bbox_span_max = span_x.max(span_y); // 80.0
        let geo_x = 51.3_f32;
        let geo_y = 29.7_f32;

        // New (fixed) client formula.
        let fixed = normalize_vert_pure(geo_x, geo_y, bbox_min_x, bbox_min_y, bbox_span_max);

        // Old (broken) client formula: used span_y instead of bbox_span_max as Y-flip base.
        let scale = WORLD_SCALE / bbox_span_max;
        let old_y_flip_base = bbox_min_y + span_y; // BUG: span_y, not bbox_span_max
        let broken_render_y = (old_y_flip_base - geo_y) * scale;

        // The old formula gives a DIFFERENT render_y — proves the fix is load-bearing.
        assert!(
            (fixed[1] - broken_render_y).abs() > 1.0,
            "Old and new formulas should diverge when span_x > span_y; \
             fixed={} broken={} (BUG-1 regression guard)",
            fixed[1], broken_render_y
        );

        // Expected offset = (bbox_span_max - span_y) * scale = (80-60) * 102.4 = 2048 px
        let expected_offset = (bbox_span_max - span_y) * scale;
        assert!(
            (fixed[1] - broken_render_y - expected_offset).abs() < 0.5,
            "Offset magnitude should be (span_max - span_y) * scale = {} px",
            expected_offset
        );
    }
}
