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

use godot::classes::{
    ArrayMesh, Camera2D, INode2D, InputEvent, InputEventMouseButton, InputEventMouseMotion,
    MeshInstance2D, MultiMesh, MultiMeshInstance2D,
};
use godot::global::{godot_print, MouseButton};
use godot::prelude::*;
use godot::builtin::VarArray;
use shared_types::wire_protocol::DeltaEvent;

use crate::net_client::NetClient;

/// Mirror of server-sim CellExport — identical postcard wire format.
#[derive(serde::Serialize, serde::Deserialize)]
struct CellExport {
    pub cell_id: u32,
    pub centroid_x: f32,
    pub centroid_y: f32,
    pub biome_id: u8,
    pub polygon_vertices: Vec<[f32; 2]>,
}

/// World-space scale factor: Azgaar normalized [0,1] → Godot pixels.
/// 8192px gives a comfortable full-world view.
const WORLD_SCALE: f32 = 8192.0;

/// Number of token instances to pre-allocate in the MultiMesh (max concurrent players).
const MAX_TOKEN_INSTANCES: i32 = 64;

/// Camera zoom limits.
const ZOOM_MIN: f32 = 0.05; // full-map view
const ZOOM_MAX: f32 = 8.0;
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
    /// Uniform scale factor (same for X and Y) that preserves the source map's
    /// aspect ratio (e.g. 1920x1080 → 16:9) instead of squashing it to a square.
    scale_uniform: f32,
    /// Rendered map size after uniform scaling (content_w, content_h) — used to
    /// center and frame the camera on the actual map extent.
    content_size: Vector2,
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
            panning: false,
            zoom_level: 0.12,
            owned_entity_id: None,
            owned_entity_cell: None,
            bbox_min: Vector2::ZERO,
            bbox_span: Vector2::new(1.0, 1.0),
            scale_uniform: 1.0,
            content_size: Vector2::new(WORLD_SCALE, WORLD_SCALE),
        }
    }

    fn ready(&mut self) {
        let cells = self.load_cells_bin();
        if !cells.is_empty() {
            self.compute_bbox(&cells);
            self.build_cell_mesh(&cells);
            self.build_centroid_lookup(&cells);
            self.cells_loaded = true;
            godot_print!("MacroView: loaded {} cells, mesh built", cells.len());
        } else {
            godot_print!("MacroView: cells.bin empty or missing — map will not render");
        }
        self.init_token_multimesh();
        self.init_camera();
    }

    fn process(&mut self, delta: f64) {
        self.poll_net_events();
        self.keyboard_pan(delta);
    }

    fn unhandled_input(&mut self, event: Gd<InputEvent>) {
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
        // Uniform scale preserves the source aspect ratio (1920x1080 → 16:9): the
        // larger span maps to WORLD_SCALE, the smaller stays proportional. This
        // avoids the square-stretch from normalizing each axis to [0,1] separately.
        let s = WORLD_SCALE / span_x.max(span_y);
        self.scale_uniform = s;
        self.content_size = Vector2::new(span_x * s, span_y * s);
        godot_print!(
            "MacroView: bbox min=({:.2},{:.2}) span=({:.2},{:.2}) scale={:.4} content=({:.1},{:.1})",
            min_x, min_y, span_x, span_y, s, self.content_size.x, self.content_size.y
        );
    }

    /// Map a raw GeoJSON vertex into render space using a uniform (aspect-preserving)
    /// scale. Y is flipped (GeoJSON latitude increases upward; screen Y increases down).
    fn normalize_vert(&self, x: f32, y: f32) -> Vector2 {
        let max_y = self.bbox_min.y + self.bbox_span.y;
        Vector2::new(
            (x - self.bbox_min.x) * self.scale_uniform,
            (max_y - y) * self.scale_uniform,
        )
    }

    fn build_centroid_lookup(&mut self, cells: &[CellExport]) {
        let max_id = cells.iter().map(|c| c.cell_id as usize).max().unwrap_or(0);
        self.centroid_lookup = vec![Vector2::ZERO; max_id + 1];
        for cell in cells {
            let idx = cell.cell_id as usize;
            if idx >= self.centroid_lookup.len() {
                continue;
            }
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

    /// Keyboard panning (arrow keys + WASD). Robust even if a full-screen HUD Control
    /// consumes mouse events before they reach `unhandled_input` (middle-drag pan).
    fn keyboard_pan(&mut self, delta: f64) {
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

    /// Initialize MultiMesh for GPU-instanced player tokens (8-gon circle, radius 4.0).
    fn init_token_multimesh(&mut self) {
        // Token radius in world units. The map spans ~WORLD_SCALE (8192) wide and the
        // macro fit-zoom is ~0.15–0.25, so a radius of 4 rendered sub-pixel (invisible).
        // ~0.9% of WORLD_SCALE keeps tokens clearly visible at macro zoom without
        // swallowing cells.
        let radius = WORLD_SCALE * 0.009_f32;
        let sides = 8;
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
}
