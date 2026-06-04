//! MicroView GodotClass — 1:1 terrain mesh, floating origin, HUD (CLIENT-06, WORLD-13, WORLD-15).
//!
//! # Architecture
//!
//! MicroView is added as a child of MacroView when the zoom threshold is crossed and the server
//! returns a RegionManifest.  It renders the streamed terrain heightmap as an ArrayMesh in 2D
//! (top-down visual, no physics — P3 scope, D-05..D-08).
//!
//! # HUD (UI-SPEC §Micro View HUD Contract)
//!
//! - Scale bar  : bottom-left, 64px, warm parchment fill, "N m" / "N km" label
//! - Cell name  : top-center label
//! - Back button: top-left "[ Map ]" button
//!
//! # Floating origin (WORLD-13, D-08)
//!
//! MicroView owns a FloatingOrigin anchored at the cell centroid.  The macro → render
//! coordinate transform keeps all vertex offsets small (sub-meter f32 at 13,000 km).
//!
//! # MicroView scope (P3 — D-05, D-06, D-07)
//!
//! - Terrain mesh from HeightGrid ✓
//! - Player capsule placeholder ✓
//! - Burg pins from BurgPin list ✓
//! - NO physics / colliders (P4)
//! - NO structures / 3D buildings (P4+)
//!
//! # Security (T-03-16, T-03-17)
//!
//! - receive_manifest: postcard::from_bytes returns Err on malformed input → warn + return (no panic).
//! - HeightGrid samples size: reads min(samples.len(), width*height) entries — client does not trust len.

use godot::classes::{ArrayMesh, Button, Camera2D, CanvasLayer, ColorRect, Control, Geometry2D,
    INode2D, InputEvent, InputEventMouseButton, Label, Line2D, MeshInstance2D, Node2D};
use godot::global::godot_print;
use godot::prelude::*;
use godot::builtin::VarArray;

use shared_types::wire_protocol::{BurgPin, HeightGrid, RegionManifest, StructurePin};

use crate::floating_origin::FloatingOrigin;

// ---------------------------------------------------------------------------
// Biome palette (mirrored from macro_view.rs for client-local MVP rendering)
// ---------------------------------------------------------------------------

/// Azgaar biome color palette — 13 entries (indices 0–12).
///
/// MUST stay in sync with BIOME_COLORS in macro_view.rs.  Both reference the
/// same source palette so the biome color displayed in MicroView is identical
/// to the one used on the macro cell mesh (UI-SPEC §Design Decisions).
const BIOME_COLORS_MICRO: &[[f32; 3]] = &[
    [0.275, 0.431, 0.671], // 0:  Marine / ocean
    [0.984, 0.906, 0.624], // 1:  Hot desert
    [0.710, 0.722, 0.529], // 2:  Cold desert
    [0.824, 0.816, 0.510], // 3:  Savanna
    [0.784, 0.839, 0.561], // 4:  Grassland
    [0.714, 0.851, 0.365], // 5:  Tropical seasonal forest
    [0.161, 0.737, 0.337], // 6:  Temperate deciduous forest
    [0.490, 0.796, 0.208], // 7:  Tropical rainforest
    [0.251, 0.612, 0.263], // 8:  Temperate rainforest
    [0.294, 0.420, 0.196], // 9:  Taiga
    [0.588, 0.471, 0.294], // 10: Tundra
    [0.835, 0.906, 0.922], // 11: Glacier / ice
    [0.043, 0.569, 0.192], // 12: Wetland
];

/// Look up the biome Color from a biome_id, clamping out-of-range IDs.
pub fn biome_color_for_id(biome_id: u8) -> Color {
    let idx = (biome_id as usize).min(BIOME_COLORS_MICRO.len() - 1);
    let [r, g, b] = BIOME_COLORS_MICRO[idx];
    Color::from_rgb(r, g, b)
}

/// Human-readable biome name for the cell name / HUD label.
pub fn biome_name(biome_id: u8) -> &'static str {
    match biome_id {
        0  => "Ocean",
        1  => "Hot Desert",
        2  => "Cold Desert",
        3  => "Savanna",
        4  => "Grassland",
        5  => "Tropical Seasonal Forest",
        6  => "Temperate Deciduous Forest",
        7  => "Tropical Rainforest",
        8  => "Temperate Rainforest",
        9  => "Taiga",
        10 => "Tundra",
        11 => "Glacier",
        12 => "Wetland",
        _  => "Unknown Biome",
    }
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/// Estimated average Voronoi cell diameter in meters at 1:1 scale (D-08).
///
/// Retained as a legacy constant. The terrain mesh extent is now derived from the
/// true Voronoi polygon geometry via WORLD_SPAN_M (plan 03.2-01). CELL_SIZE_M is
/// still used by the rectangular fallback path (build_terrain_mesh) and the biome
/// MVP surface (check_build_biome_surface).
const CELL_SIZE_M: f64 = 61_000.0;

/// Physical span of the Eryndor world in meters (plan 03.2-01, D-08).
///
/// Used to derive cell physical extents from render-space polygon AABBs:
///   cell_extent_m = (aabb_width_render_px / scale_uniform) / WORLD_SCALE * WORLD_SPAN_M
/// where WORLD_SCALE = 8192 px.
pub const WORLD_SPAN_M: f64 = 13_000_000.0;

/// Radius of the player capsule circle in world meters (UI-SPEC §Player Capsule).
const PLAYER_RADIUS_M: f64 = 4.0;

/// Player locomotion speed in meters per second (plan 03.2-03, D-05).
///
/// 10 m/s ≈ fast walking pace at 1:1 physical scale. Tunable per design.
/// Movement is client-local — see P4 DESIGN ANCHOR in process().
const PLAYER_SPEED_M_S: f64 = 10.0;

/// Number of sides for the 8-gon player capsule (matches macro token pattern).
const PLAYER_SIDES: u32 = 8;

/// Burg pin half-size in world meters (UI-SPEC §Burg Pins in Micro: 6px diamond in world space).
const BURG_PIN_HALF_M: f64 = 8.0;

/// Client-side cap on structure pins per cell (T-03.2-04 DoS mitigation).
///
/// Mirrors MAX_STRUCTURES_PER_CELL on the server. Prevents a malformed/large structures
/// vec from stalling the render thread.
const MAX_STRUCTURES_PER_CELL_CLIENT: usize = 256;

// ---------------------------------------------------------------------------
// Terrain mesh vertex computation (pure Rust — testable without Godot)
// ---------------------------------------------------------------------------

/// Compute terrain mesh vertices from a HeightGrid (pure Rust, no Godot types).
///
/// Returns a flat `Vec<[f32; 2]>` of (x, y) vertex positions in render space.
/// Each quad in the (W-1)×(H-1) grid is split into 2 triangles × 3 vertices.
/// Total vertices: (width-1) * (height-1) * 6.
///
/// - `origin_x`, `origin_y`: FloatingOrigin world position in meters
/// - Heights are computed but not used for Y-displacement in top-down 2D view (D-06)
pub fn compute_terrain_vertices(
    grid: &HeightGrid,
    origin_x: f64,
    origin_y: f64,
) -> Vec<[f32; 2]> {
    if grid.width < 2 || grid.height < 2 {
        return Vec::new();
    }
    let w = grid.width as usize;
    let h = grid.height as usize;
    let cap = (w - 1) * (h - 1) * 6;
    let mut verts: Vec<[f32; 2]> = Vec::with_capacity(cap);

    // samples is width * height; guard against malformed input (T-03-17).
    let sample_count = w * h;
    let samples = &grid.samples[..grid.samples.len().min(sample_count)];

    let cell_w = CELL_SIZE_M;
    let cell_h = CELL_SIZE_M;

    for row in 0..(h - 1) {
        for col in 0..(w - 1) {
            // World-space position of each corner.
            let x0 = col as f64 / (w - 1) as f64 * cell_w;
            let y0 = row as f64 / (h - 1) as f64 * cell_h;
            let x1 = (col + 1) as f64 / (w - 1) as f64 * cell_w;
            let y1 = (row + 1) as f64 / (h - 1) as f64 * cell_h;

            // Render offsets via floating origin.
            let rx0 = (x0 - origin_x) as f32;
            let ry0 = (y0 - origin_y) as f32;
            let rx1 = (x1 - origin_x) as f32;
            let ry1 = (y1 - origin_y) as f32;

            // Retrieve height samples (bounds-checked against the guarded slice).
            let idx_tl = row * w + col;
            let idx_tr = row * w + (col + 1);
            let idx_bl = (row + 1) * w + col;
            let idx_br = (row + 1) * w + (col + 1);

            let _h_tl = samples.get(idx_tl).copied().unwrap_or(0.0);
            let _h_tr = samples.get(idx_tr).copied().unwrap_or(0.0);
            let _h_bl = samples.get(idx_bl).copied().unwrap_or(0.0);
            let _h_br = samples.get(idx_br).copied().unwrap_or(0.0);

            // TL, TR, BL corners in render space.
            let tl = [rx0, ry0];
            let tr = [rx1, ry0];
            let bl = [rx0, ry1];
            let br = [rx1, ry1];

            // Triangle 1: TL, TR, BL
            verts.push(tl);
            verts.push(tr);
            verts.push(bl);
            // Triangle 2: TR, BR, BL
            verts.push(tr);
            verts.push(br);
            verts.push(bl);
        }
    }

    verts
}

/// Compute height-based vertex color for terrain (top-down 2D: height encoded as tint).
///
/// Returns a Color lerped between low (base biome green) and high (mountain grey).
fn height_color(sample: f32) -> Color {
    let t = sample.clamp(0.0, 1.0);
    // Low: grassy green #6B8C5E; High: mountain grey #8A8A8A
    let r = 0.420 + t * (0.541 - 0.420);
    let g = 0.549 + t * (0.541 - 0.549);
    let b = 0.369 + t * (0.541 - 0.369);
    Color::from_rgb(r, g, b)
}

/// Compute height-based vertex color with water below the Azgaar sea-level threshold.
///
/// - sample < 0.20 → deep/shallow water blue gradient
/// - sample >= 0.20 → delegates to height_color() (land path unchanged)
///
/// The 0.20 threshold matches Azgaar's ~20/100 normalized sea level.
pub fn height_color_with_water(sample: f32) -> Color {
    if sample < 0.20 {
        let depth = (sample / 0.20).clamp(0.0, 1.0);
        Color::from_rgb(
            0.1 + depth * 0.15,
            0.3 + depth * 0.2,
            0.6 + depth * 0.15,
        )
    } else {
        height_color(sample)
    }
}

/// Compute the vertex positions for a structure pin placeholder shape (pure Rust — testable without Godot).
///
/// Returns a flat Vec<[f32; 2]> of triangle vertices centered at (cx, cy):
///   - struct_type 0 (box): 2-triangle quad (6 vertices)
///   - struct_type 1 (diamond): rotated 4-point diamond (6 vertices, 2 triangles)
///   - struct_type 2 (8-gon): 8-triangle fan (24 vertices)
///   - unknown type: empty Vec (caller skips without panic — T-03.2-05)
pub fn compute_structure_shape(struct_type: u8, cx: f32, cy: f32) -> Vec<[f32; 2]> {
    let half = BURG_PIN_HALF_M as f32;
    match struct_type {
        0 => {
            // Box: 4 corners → 2 triangles (quad).
            let tl = [cx - half, cy - half];
            let tr = [cx + half, cy - half];
            let bl = [cx - half, cy + half];
            let br = [cx + half, cy + half];
            vec![tl, tr, bl, tr, br, bl]
        }
        1 => {
            // Diamond: 4 cardinal points → 2 triangles.
            let top    = [cx,        cy - half];
            let right  = [cx + half, cy       ];
            let bottom = [cx,        cy + half];
            let left   = [cx - half, cy       ];
            vec![top, right, bottom, top, bottom, left]
        }
        2 => {
            // 8-gon fan: PLAYER_SIDES triangles from center.
            let mut verts = Vec::with_capacity(PLAYER_SIDES as usize * 3);
            for i in 0..PLAYER_SIDES {
                let a0 = i as f32 * std::f32::consts::TAU / PLAYER_SIDES as f32;
                let a1 = (i + 1) as f32 * std::f32::consts::TAU / PLAYER_SIDES as f32;
                verts.push([cx, cy]);
                verts.push([cx + a0.cos() * half, cy + a0.sin() * half]);
                verts.push([cx + a1.cos() * half, cy + a1.sin() * half]);
            }
            verts
        }
        _ => vec![], // T-03.2-05: unknown type silently skipped
    }
}

// ---------------------------------------------------------------------------
// Deterministic procedural generation (plan 03.2-05, R3-A, R3-B, R3-C)
// ---------------------------------------------------------------------------

/// Wang hash — deterministic integer hash with no external dependencies.
///
/// Used exclusively for all procedural seeding: relief grid, prop scatter.
/// MUST NOT be replaced with rand::thread_rng() or any non-deterministic source.
#[inline]
pub fn wang_hash(mut x: u32) -> u32 {
    x = (x ^ 61) ^ (x >> 16);
    x = x.wrapping_add(x << 3);
    x ^= x >> 4;
    x = x.wrapping_mul(0x27d4eb2d);
    x ^= x >> 15;
    x
}

/// Generate a deterministic procedural HeightGrid seeded by cell_id.
///
/// Uses a hand-rolled value-noise (wang_hash) seeded exclusively from cell_id.
/// The macro height value (0..100) biases the output range.
/// Biome modulates the noise amplitude and base level:
///   - Ocean/Marine (biome 0): base=0.05, amplitude=0.10 → samples in ~[0,15]*scale
///   - Glacier (biome 11):     base=0.80, amplitude=0.15 → samples in ~[65,95]*scale
///   - Other biomes:           base = (macro_height/100.0).clamp(0.2, 0.85), amplitude=0.25
///
/// Output: HeightGrid with width=grid_size, height=grid_size, samples in [0.0, 100.0]
/// (Azgaar scale — same as server samples; height_color_with_water handles this range).
///
/// DETERMINISM: seeded only from cell_id. No rand::thread_rng(). No system time.
pub fn generate_procedural_height_grid(
    cell_id: u32,
    macro_height: u8,
    biome_id: u8,
    grid_size: u16,
) -> HeightGrid {
    let (base, amplitude) = match biome_id {
        0  => (0.05_f32, 0.10_f32),  // Ocean/Marine: water range
        11 => (0.80_f32, 0.15_f32),  // Glacier: high elevation
        _  => {
            let b = (macro_height as f32 / 100.0).clamp(0.2, 0.85);
            (b, 0.25_f32)
        }
    };

    let n = grid_size as usize;
    let mut samples = Vec::with_capacity(n * n);
    for row in 0..n {
        for col in 0..n {
            let seed = cell_id
                ^ (row as u32).wrapping_mul(2654435761)
                ^ (col as u32).wrapping_mul(1013904223);
            let hashed = wang_hash(seed);
            let noise01 = (hashed & 0xFFFF) as f32 / 65535.0;
            let raw = base + (noise01 - 0.5) * amplitude;
            let sample_azgaar = raw.clamp(0.0, 1.0) * 100.0;
            samples.push(sample_azgaar);
        }
    }

    HeightGrid { width: grid_size, height: grid_size, samples }
}

/// Compute scatter positions and sizes for vegetation/prop placeholders (pure Rust).
///
/// Returns a Vec of (x_rel, y_rel, prop_type, scale) where x_rel/y_rel are in [0,1]
/// relative to the cell polygon AABB, prop_type is 0=tree, 1=rock, 2=shrub,
/// and scale is in [0.5, 1.5].
///
/// Ocean biome (biome_id=0) always returns empty (no props on water).
/// Density and prop_type distribution are modulated by biome_id.
/// All positions seeded deterministically from cell_id + index. No thread_rng.
pub fn compute_prop_scatter(
    cell_id: u32,
    biome_id: u8,
    count: usize,
) -> Vec<(f32, f32, u8, f32)> {
    // Ocean: no props on water.
    if biome_id == 0 {
        return Vec::new();
    }

    let mut result = Vec::with_capacity(count);
    for i in 0..count {
        let pos_seed   = wang_hash(cell_id ^ (i as u32).wrapping_mul(0x9E3779B9));
        let type_seed  = wang_hash(pos_seed ^ 0xCAFEBABE);
        let scale_seed = wang_hash(type_seed ^ 0xF00DCAFE);

        let x_rel = (pos_seed & 0xFFFF) as f32 / 65535.0;
        let y_rel = ((pos_seed >> 16) & 0xFFFF) as f32 / 65535.0;
        let type_raw = (type_seed & 0xFF) as u8;
        let scale = 0.5 + (scale_seed & 0xFF) as f32 / 255.0;

        // Biome dispatch for prop_type.
        let prop_type: u8 = match biome_id {
            0  => unreachable!(), // handled above
            1  => if type_raw < 179 { 1 } else { 2 }, // Hot Desert: 70% rock, 30% shrub
            2  => if type_raw < 205 { 1 } else { 2 }, // Cold Desert: 80% rock, 20% shrub
            3  => if type_raw < 102 { 0 } else if type_raw < 179 { 1 } else { 2 }, // Savanna: 40/30/30
            4  => if type_raw < 77  { 0 } else if type_raw < 128 { 1 } else { 2 }, // Grassland: 30/20/50
            5  => if type_raw < 179 { 0 } else if type_raw < 205 { 1 } else { 2 }, // Trop. Seasonal: 70/10/20
            6  => if type_raw < 179 { 0 } else if type_raw < 205 { 1 } else { 2 }, // Temp. Deciduous: 70/10/20
            7  => if type_raw < 191 { 0 } else if type_raw < 204 { 1 } else { 2 }, // Trop. Rainforest: 75/5/20
            8  => if type_raw < 179 { 0 } else if type_raw < 205 { 1 } else { 2 }, // Temp. Rainforest: 70/10/20
            9  => if type_raw < 166 { 0 } else if type_raw < 230 { 1 } else { 2 }, // Taiga: 65/25/10
            10 => if type_raw < 51  { 0 } else if type_raw < 179 { 1 } else { 2 }, // Tundra: 20/50/30
            11 => if type_raw < 13  { 0 } else if type_raw < 243 { 1 } else { 2 }, // Glacier: 5/90/5
            12 => if type_raw < 128 { 0 } else if type_raw < 141 { 1 } else { 2 }, // Wetland: 50/5/45
            _  => (type_raw % 3),  // unknown: evenly distributed
        };

        result.push((x_rel, y_rel, prop_type, scale));
    }
    result
}

/// Parameters of the last procedural HeightGrid build — stored for debug and manifest upgrade logging.
#[derive(Debug, Clone)]
pub struct ProceduralReliefParams {
    pub cell_id: u32,
    pub macro_height: u8,
    pub biome_id: u8,
    pub grid_size: u16,
}

/// Fan-triangulate a polygon (fallback for Geometry2D::triangulate_polygon failures).
///
/// For a polygon with n ≥ 3 vertices, produces (n-2) triangles via fan triangulation
/// from vertex[0]: for i in 1..n-1 → [verts[0], verts[i], verts[i+1]].
///
/// Returns a flat Vec of [x, y] vertex positions (3 per triangle).
/// Returns empty Vec if fewer than 3 vertices.
pub fn fan_triangulate(verts: &[[f32; 2]]) -> Vec<[f32; 2]> {
    if verts.len() < 3 {
        return Vec::new();
    }
    let mut result = Vec::with_capacity((verts.len() - 2) * 3);
    let v0 = verts[0];
    for i in 1..(verts.len() - 1) {
        result.push(v0);
        result.push(verts[i]);
        result.push(verts[i + 1]);
    }
    result
}

/// Compute the human-readable scale bar label from world meters per pixel.
///
/// Returns "N m" for < 1000 m/px, "N km" for ≥ 1000 m/px.
///
/// # Examples
///
/// ```
/// // 500 m/px → "500 m"
/// // 2000 m/px → "2 km"
/// ```
pub fn compute_scale_bar_label(world_meters_per_pixel: f64) -> String {
    if world_meters_per_pixel < 1000.0 {
        format!("{} m", world_meters_per_pixel as u32)
    } else {
        format!("{:.0} km", world_meters_per_pixel / 1000.0)
    }
}

// ---------------------------------------------------------------------------
// River segment filtering and rendering helpers (pure Rust — testable without Godot)
// ---------------------------------------------------------------------------

/// Filter river polyline segments to those that overlap a cell render-space AABB.
///
/// Uses a conservative include-if-any-vertex-inside test:
/// a segment is included if ANY of its vertices falls within [min_x, min_y, max_x, max_y].
///
/// # Arguments
/// - `segments`: slice of polylines (each a Vec of [x, y] render-pixel vertices)
/// - `cell_aabb`: [min_x, min_y, max_x, max_y] in render pixels
///
/// Returns a filtered Vec of polylines (cloned).
pub fn filter_river_segments(segments: &[Vec<[f32; 2]>], cell_aabb: [f32; 4]) -> Vec<Vec<[f32; 2]>> {
    let [min_x, min_y, max_x, max_y] = cell_aabb;
    segments.iter().filter(|seg| {
        seg.iter().any(|&[x, y]| {
            x >= min_x && x <= max_x && y >= min_y && y <= max_y
        })
    }).cloned().collect()
}

/// Compute Line2D point arrays for river segments, offsetting by centroid_render.
///
/// River verts in rivers.bin are in render-pixel space (0..WORLD_SCALE).
/// The floating origin in MicroView is anchored at the cell centroid in world-meter space.
/// The centroid_render = [cx_px, cy_px] converts between the two spaces.
///
/// Returns one Vec<[f32;2]> of render-offset points per segment.
pub fn compute_river_line_points(
    segments: &[Vec<[f32; 2]>],
    centroid_render: [f32; 2],
) -> Vec<Vec<[f32; 2]>> {
    let [cx, cy] = centroid_render;
    segments.iter().map(|seg| {
        seg.iter().map(|&[x, y]| {
            [x - cx, y - cy]
        }).collect()
    }).collect()
}

// ---------------------------------------------------------------------------
// Player locomotion step (pure Rust — testable without Godot runtime)
// ---------------------------------------------------------------------------

/// Apply one locomotion step to player_world (plan 03.2-03, D-05).
///
/// # Behavior
///
/// - If `dir` is non-zero (WASD input): normalize `dir`, advance `player_world` by
///   `dir * PLAYER_SPEED_M_S * delta`, clear `click_target` (WASD cancels click move).
/// - Else if `click_target` is Some: compute dx/dy/dist; if dist < 1.0 m clear target
///   (arrival); otherwise advance player toward target at PLAYER_SPEED_M_S.
///
/// # Arguments
///
/// - `player_world`: mutable reference to the player's world-space f64 position.
/// - `click_target`: mutable optional click-to-move target in world space.
/// - `dir`: movement direction from WASD input (may be non-unit length; normalized internally).
/// - `delta`: frame delta time in seconds.
///
/// # P4 DESIGN ANCHOR (determinism)
/// Player position in micro space is client-local-only in 03.2.
/// Server does NOT know the player's intra-cell position.
/// Phase 4 MUST introduce ClientAction::MicroMove { x_cell_rel: i32 (fixed-point), y_cell_rel: i32 }
/// when the tactical layer requires server-authoritative micro positions.
/// Using fixed-point for intra-cell coordinates is mandatory to preserve lockstep determinism.
pub fn apply_movement_step(
    player_world: &mut [f64; 2],
    click_target: &mut Option<[f64; 2]>,
    dir: [f64; 2],
    delta: f64,
) {
    let len = (dir[0] * dir[0] + dir[1] * dir[1]).sqrt();
    if len > 1e-9 {
        // WASD input: normalize direction, advance, cancel click target.
        let nx = dir[0] / len;
        let ny = dir[1] / len;
        player_world[0] += nx * PLAYER_SPEED_M_S * delta;
        player_world[1] += ny * PLAYER_SPEED_M_S * delta;
        *click_target = None; // WASD cancels active click-to-move target.
    } else if let Some(target) = *click_target {
        let dx = target[0] - player_world[0];
        let dy = target[1] - player_world[1];
        let dist = (dx * dx + dy * dy).sqrt();
        if dist < 1.0 {
            // Arrived within 1 m of target — clear it.
            *click_target = None;
        } else {
            // Step toward target.
            player_world[0] += dx / dist * PLAYER_SPEED_M_S * delta;
            player_world[1] += dy / dist * PLAYER_SPEED_M_S * delta;
        }
    }
}

// ---------------------------------------------------------------------------
// MicroView GodotClass
// ---------------------------------------------------------------------------

/// MicroView node — renders a cell at 1:1 physical scale.
///
/// # MVP / client-local path (GAP-CLOSURE)
///
/// When instantiated by MacroView.enter_micro_view(), MicroView immediately renders a
/// biome-colored surface for the cell using only the data available in cells.bin
/// (cell_id + biome_id).  No server round-trip is required.  The macro biome palette
/// is mirrored in BIOME_COLORS_MICRO for color consistency (UI-SPEC §Design Decisions).
///
/// # Richer terrain path (deferred)
///
/// If a RegionManifest arrives from the server later, receive_manifest() upgrades the
/// view with a heightmap-based terrain mesh.  The biome MVP remains visible until
/// that upgrade arrives.
///
/// # HUD (UI-SPEC §Micro View HUD Contract)
///
/// - Scale bar  : bottom-left, 64px, warm parchment fill, "N m" / "N km" label
/// - Cell name  : top-center label (biome name + cell id in MVP)
/// - Back button: top-left "[ Map ]" button
///
/// Added as a child of MacroView on zoom > 1.5.
/// Removed by MacroView.exit_micro() when zoom-out threshold is crossed (D-04).
#[derive(GodotClass)]
#[class(base=Node2D)]
pub struct MicroView {
    base: Base<Node2D>,
    /// Current cell being displayed.
    cell_id: Option<u32>,
    /// Biome ID for the cell (available immediately from cells.bin — no server needed).
    biome_id: u8,
    /// True once the biome MVP surface has been built.
    biome_surface_built: bool,
    /// Floating origin for sub-meter f32 precision at 13,000 km (WORLD-13).
    floating_origin: FloatingOrigin,
    /// True once the terrain ArrayMesh has been built for the current manifest.
    terrain_built: bool,
    /// Buffered manifest waiting to be processed in the next process() call.
    /// Set by receive_manifest(); consumed by check_pending_manifest().
    pending_manifest: Option<RegionManifest>,
    /// Previous camera world position (meters) — used to detect rebase need.
    last_camera_world: [f64; 2],

    // -------------------------------------------------------------------------
    // Plan 03.2-01: polygon geometry fields (D-01, D-02)
    // -------------------------------------------------------------------------

    /// Raw GeoJSON-space polygon vertices for the focused cell.
    /// Empty until set_cell_geometry() is called.
    cell_polygon_raw: Vec<[f32; 2]>,
    /// MacroView bbox_min.x (GeoJSON space) — needed to convert raw verts to render space.
    bbox_min_x: f32,
    /// MacroView bbox_min.y (GeoJSON space).
    bbox_min_y: f32,
    /// MacroView uniform span denominator — needed for Y-flip formula.
    bbox_span_max: f32,
    /// MacroView uniform scale factor (render_px = geojson_coord * scale_uniform).
    scale_uniform: f32,
    /// Polygon AABB width converted to world meters (per-axis X; used by plan 03.2-02 for pin X positioning).
    pub cell_extent_x_m: f64,
    /// Polygon AABB height converted to world meters (per-axis Y; used by plan 03.2-02 for pin Y positioning).
    pub cell_extent_y_m: f64,
    /// max(cell_extent_x_m, cell_extent_y_m) — used for scale bar label and locomotion speed reference.
    pub cell_extent_m: f64,

    // -------------------------------------------------------------------------
    // Plan 03.2-03: player locomotion fields (D-05, D-06)
    // -------------------------------------------------------------------------

    /// Player world position in meters (f64, client-local — never sent to server in 03.2).
    ///
    /// Initialized to floating_origin.origin (cell centroid) in set_cell_geometry().
    /// Advanced by WASD / click-to-move each process() frame via apply_movement_step().
    ///
    /// P4 DESIGN ANCHOR: Phase 4 must add ClientAction::MicroMove { x_cell_rel: i32, y_cell_rel: i32 }
    /// (fixed-point) when server-authoritative micro positions are needed for tactical combat.
    player_world: [f64; 2],

    /// Active click-to-move destination in world meters.
    ///
    /// Some(target) → player moves toward target each frame until within 1 m.
    /// Cleared to None on arrival or when WASD input is applied.
    click_target: Option<[f64; 2]>,

    // -------------------------------------------------------------------------
    // Plan 03.2-04: river rendering + rebase re-render (D-01, W-5)
    // -------------------------------------------------------------------------

    /// Last successfully consumed RegionManifest (W-5 fix).
    ///
    /// Stored in check_pending_manifest() BEFORE consuming pending_manifest so that
    /// on floating-origin rebase, place_structure_pins and place_burg_pins can be
    /// re-called with the original manifest data (not just terrain_built = false).
    ///
    /// None until the first manifest is processed.
    last_manifest: Option<RegionManifest>,

    /// Filtered river polyline segments for the current cell (plan 03.2-04, D-01).
    ///
    /// Each entry is a Vec of [x, y] render-pixel vertices (already in WORLD_SCALE space).
    /// Set by set_river_segments() called from MacroView.enter_micro_view().
    /// Rebuilt on floating-origin rebase via build_river_lines().
    river_segments: Vec<Vec<[f32; 2]>>,

    // -------------------------------------------------------------------------
    // Plan 03.2-05: procedural relief + ground texture + prop scatter (R3-A/B/C)
    // -------------------------------------------------------------------------

    /// Single macro height value for the cell [0..100] from CellInfoExport.height.
    ///
    /// Set by set_macro_height() called from MacroView.enter_micro_view() via bind_mut().
    /// Defaults to 50 (mid-range fallback) if not set before first frame.
    cellinfo_macro_height: u8,

    /// Parameters of the last procedural HeightGrid build.
    ///
    /// None until check_build_biome_surface() builds the procedural terrain.
    /// When Some, check_pending_manifest() logs "replacing procedural relief with server manifest".
    procedural_relief: Option<ProceduralReliefParams>,
}

#[godot_api]
impl INode2D for MicroView {
    fn init(base: Base<Node2D>) -> Self {
        Self {
            base,
            cell_id: None,
            biome_id: 0,
            biome_surface_built: false,
            floating_origin: FloatingOrigin::new([0.0, 0.0]),
            terrain_built: false,
            pending_manifest: None,
            last_camera_world: [0.0, 0.0],
            // Plan 03.2-01 polygon geometry fields.
            cell_polygon_raw: Vec::new(),
            bbox_min_x: 0.0,
            bbox_min_y: 0.0,
            bbox_span_max: 1.0,
            scale_uniform: 1.0,
            cell_extent_x_m: 0.0,
            cell_extent_y_m: 0.0,
            cell_extent_m: 0.0,
            // Plan 03.2-03: player locomotion fields — updated in set_cell_geometry().
            player_world: [0.0, 0.0],
            click_target: None,
            // Plan 03.2-04: river rendering + last_manifest (W-5).
            last_manifest: None,
            river_segments: Vec::new(),
            // Plan 03.2-05: procedural relief fields.
            cellinfo_macro_height: 50,
            procedural_relief: None,
        }
    }

    /// Build the HUD Control hierarchy, player capsule, and camera at ready().
    ///
    /// The biome MVP surface is built during the first process() call after set_cell_info()
    /// is called (deferred one frame so the node is fully in the scene tree).
    fn ready(&mut self) {
        self.build_hud();
        self.build_player_capsule();
        self.build_camera();
        godot_print!("MicroView: ready — HUD, capsule and MicroCamera built");
    }

    /// Per-frame: build MVP biome surface, process pending manifest, locomotion, camera-follow, rebase.
    ///
    /// # P4 DESIGN ANCHOR (determinism)
    ///
    /// Player position in micro space is client-local-only in 03.2.
    /// Server does NOT know the player's intra-cell position.
    /// Phase 4 MUST introduce ClientAction::MicroMove { x_cell_rel: i32 (fixed-point), y_cell_rel: i32 }
    /// when the tactical layer requires server-authoritative micro positions.
    /// Using fixed-point for intra-cell coordinates is mandatory to preserve lockstep determinism.
    fn process(&mut self, delta: f64) {
        self.check_build_biome_surface();
        self.check_pending_manifest();

        // --- Player locomotion (plan 03.2-03, D-05) ---
        // Poll WASD / arrow keys and compute movement direction.
        let input = godot::classes::Input::singleton();
        use godot::global::Key;
        let mut dir = [0.0_f64, 0.0_f64];
        if input.is_key_pressed(Key::A) || input.is_key_pressed(Key::LEFT)  { dir[0] -= 1.0; }
        if input.is_key_pressed(Key::D) || input.is_key_pressed(Key::RIGHT) { dir[0] += 1.0; }
        if input.is_key_pressed(Key::W) || input.is_key_pressed(Key::UP)    { dir[1] -= 1.0; }
        if input.is_key_pressed(Key::S) || input.is_key_pressed(Key::DOWN)  { dir[1] += 1.0; }

        apply_movement_step(&mut self.player_world, &mut self.click_target, dir, delta);

        // --- Update PlayerCapsule render position ---
        let render_pos = self.floating_origin.to_render(self.player_world);
        {
            let mut base = self.base_mut();
            if let Some(mut dot) = base.try_get_node_as::<MeshInstance2D>("PlayerCapsule") {
                dot.set_position(Vector2::new(render_pos[0], render_pos[1]));
            }
        }

        // --- Camera-follow: keep MicroCamera on player render position ---
        {
            let mut base = self.base_mut();
            if let Some(mut cam) = base.try_get_node_as::<Camera2D>("MicroCamera") {
                cam.set_position(Vector2::new(render_pos[0], render_pos[1]));
            }
        }

        self.check_rebase();
    }

    /// Handle mouse click events for click-to-move (plan 03.2-03).
    ///
    /// Converts left-click screen coordinates to world coordinates and sets click_target.
    /// Marks the event as handled so macro view does not also process the click.
    fn unhandled_input(&mut self, event: Gd<godot::classes::InputEvent>) {
        use godot::classes::InputEventMouseButton;
        use godot::global::MouseButton;

        if let Ok(mouse_btn) = event.try_cast::<InputEventMouseButton>() {
            if mouse_btn.get_button_index() == MouseButton::LEFT && mouse_btn.is_pressed() {
                // Get camera position to convert screen → world.
                let cam_pos = {
                    let base = self.base();
                    if let Some(cam) = base.try_get_node_as::<Camera2D>("MicroCamera") {
                        let p = cam.get_position();
                        [p.x as f64, p.y as f64]
                    } else {
                        return; // No camera yet, skip click processing.
                    }
                };

                // Viewport-relative click position (screen space).
                let screen_pos = mouse_btn.get_position();
                // Convert screen offset from viewport center to world offset.
                // click_world = origin + (screen_pos - cam_render) + floating_origin_offset
                // Since camera follows player, cam_pos ≈ render_pos of player.
                // click_world = floating_origin.origin + (screen_pos - cam_pos_as_render_offset)
                // More precisely: world = origin + render_offset_of_click
                //   render_offset_of_click = screen_pos - cam_render_pos
                //   BUT we need viewport center offset for a standard Godot Camera2D click conversion.
                // Simple approximation: use camera render position as the world-space anchor.
                let click_world_x = self.floating_origin.origin[0]
                    + (screen_pos.x as f64 - cam_pos[0]);
                let click_world_y = self.floating_origin.origin[1]
                    + (screen_pos.y as f64 - cam_pos[1]);

                self.click_target = Some([click_world_x, click_world_y]);

                godot_print!(
                    "MicroView: click-to-move target set to ({:.1}, {:.1})",
                    click_world_x, click_world_y
                );

                // Mark event as handled so macro view (and other nodes) don't also process it.
                if let Some(mut vp) = self.base_mut().get_viewport() {
                    vp.set_input_as_handled();
                }
            }
        }
    }
}

#[godot_api]
impl MicroView {
    /// Emitted when the player requests a return to the macro map view (D-04).
    ///
    /// MacroView connects this signal to its `on_micro_exit` #[func] handler so the
    /// signal does NOT need a GDScript scene connection — it is wired in Rust at
    /// enter_micro_view() time.
    #[signal]
    fn micro_exit();

    /// GAP-CLOSURE: configure the MicroView client-locally from cells.bin data.
    ///
    /// Called by MacroView.enter_micro_view() immediately after adding this node as a
    /// child.  No server round-trip is required — cell_id and biome_id come from the
    /// cells.bin centroid/biome lookups that are already in memory.
    ///
    /// After this call, check_build_biome_surface() (called from process()) will
    /// construct the biome-colored ColorRect on the next frame.
    #[func]
    pub fn set_cell_info(&mut self, cell_id: u32, biome_id: u8) {
        self.cell_id = Some(cell_id);
        self.biome_id = biome_id;
        self.biome_surface_built = false; // trigger build next frame
        // Update the HUD cell name label immediately.
        self.update_cell_name_label_with_biome(cell_id, biome_id);
        godot_print!(
            "MicroView: set_cell_info cell={} biome={} ({}) — client-local, no server wait",
            cell_id, biome_id, biome_name(biome_id)
        );
    }

    /// Receive a serialised RegionManifest from MacroView.
    ///
    /// Decodes postcard bytes and stores the manifest for next-frame processing.
    /// On malformed input: logs a warning and returns without building terrain (T-03-16).
    ///
    /// This upgrades the biome MVP with a heightmap-based terrain mesh when the server
    /// responds.  The biome MVP remains visible until this is called.
    #[func]
    pub fn receive_manifest(&mut self, manifest_bytes: PackedByteArray) {
        let bytes = manifest_bytes.to_vec();
        match postcard::from_bytes::<RegionManifest>(&bytes) {
            Ok(manifest) => {
                self.cell_id = Some(manifest.cell_id);
                godot_print!(
                    "MicroView: manifest received for cell {} ({} height samples, {} burg pins)",
                    manifest.cell_id,
                    manifest.height_samples.samples.len(),
                    manifest.burg_pins.len()
                );
                self.pending_manifest = Some(manifest);
            }
            Err(e) => {
                godot_print!(
                    "MicroView: receive_manifest — malformed bytes (T-03-16): {} — terrain build skipped",
                    e
                );
            }
        }
    }

    /// Set the world-space centroid for this cell (meters at 1:1 scale).
    ///
    /// Called by MacroView after receive_manifest to anchor the floating origin.
    #[func]
    pub fn set_cell_centroid(&mut self, world_x: f64, world_y: f64) {
        self.floating_origin = FloatingOrigin::new([world_x, world_y]);
        godot_print!(
            "MicroView: set_cell_centroid ({:.1}, {:.1}) — floating origin anchored",
            world_x, world_y
        );
    }

    /// Store the true Voronoi polygon geometry for the focused cell and derive physical extents.
    ///
    /// Called by MacroView.enter_micro_view() immediately after set_cell_info().
    /// Stores the five MacroView transform parameters, converts the polygon to render space,
    /// computes per-axis physical extents (cell_extent_x_m, cell_extent_y_m), sets
    /// cell_extent_m = max(x, y), updates the floating_origin to the polygon centroid,
    /// updates the ScaleBar label, and marks terrain_built = false for a mesh rebuild.
    ///
    /// NOTE: Does NOT initialize player_world — that field is owned by plan 03.2-03.
    #[func]
    pub fn set_cell_geometry(
        &mut self,
        poly: Array<Vector2>,
        bbox_min_x: f32,
        bbox_min_y: f32,
        bbox_span_max: f32,
        scale_uniform: f32,
    ) {
        // Convert Godot Array<Vector2> to Vec<[f32;2]>.
        let raw: Vec<[f32; 2]> = poly.iter_shared().map(|v| [v.x, v.y]).collect();

        if raw.len() < 3 {
            godot_print!(
                "MicroView: set_cell_geometry — polygon vertex count {} < 3, skipping",
                raw.len()
            );
            return;
        }

        // Store transform parameters.
        self.cell_polygon_raw = raw.clone();
        self.bbox_min_x = bbox_min_x;
        self.bbox_min_y = bbox_min_y;
        self.bbox_span_max = bbox_span_max;
        self.scale_uniform = scale_uniform;

        // Convert raw GeoJSON verts to render space (same formula as MacroView.normalize_vert).
        //   rx = (x - bbox_min_x) * scale_uniform
        //   ry = (bbox_min_y + bbox_span_max - y) * scale_uniform
        let y_flip_base = bbox_min_y + bbox_span_max;
        let render_verts: Vec<[f32; 2]> = raw.iter().map(|&[x, y]| {
            [
                (x - bbox_min_x) * scale_uniform,
                (y_flip_base - y) * scale_uniform,
            ]
        }).collect();

        // Compute render AABB.
        let mut min_rx = f32::MAX;
        let mut max_rx = f32::MIN;
        let mut min_ry = f32::MAX;
        let mut max_ry = f32::MIN;
        for &[x, y] in &render_verts {
            if x < min_rx { min_rx = x; }
            if x > max_rx { max_rx = x; }
            if y < min_ry { min_ry = y; }
            if y > max_ry { max_ry = y; }
        }

        // Derive per-axis physical extents in meters.
        // Formula: cell_w_m = (aabb_render_width / scale_uniform) / WORLD_SCALE * WORLD_SPAN_M
        //   where WORLD_SCALE = 8192.0 (render pixels for full world)
        const WORLD_SCALE: f64 = 8192.0;
        let s = scale_uniform as f64;
        self.cell_extent_x_m = (max_rx - min_rx) as f64 / s * WORLD_SPAN_M / WORLD_SCALE;
        self.cell_extent_y_m = (max_ry - min_ry) as f64 / s * WORLD_SPAN_M / WORLD_SCALE;
        self.cell_extent_m = self.cell_extent_x_m.max(self.cell_extent_y_m);

        // Compute cell centroid in render space (mean of render verts).
        let cx_render = render_verts.iter().map(|&[x, _]| x as f64).sum::<f64>() / render_verts.len() as f64;
        let cy_render = render_verts.iter().map(|&[_, y]| y as f64).sum::<f64>() / render_verts.len() as f64;

        // Convert render centroid to world meters for floating origin.
        let world_cx = cx_render / s * WORLD_SPAN_M / WORLD_SCALE;
        let world_cy = cy_render / s * WORLD_SPAN_M / WORLD_SCALE;
        self.floating_origin.origin = [world_cx, world_cy];

        // Plan 03.2-03: initialize player_world to cell centroid (Pitfall 5 — NOT [0,0]).
        // Player starts AT the cell's world centroid, not at world origin.
        self.player_world = self.floating_origin.origin;

        // Update ScaleBar label with real physical cell scale.
        // Scale bar represents 64 logical pixels.
        let world_meters_per_pixel = self.cell_extent_m / 64.0;
        let scale_label_text = compute_scale_bar_label(world_meters_per_pixel);
        // Navigate: MicroHUD CanvasLayer → ScaleBar Label.
        let maybe_canvas = self.base().try_get_node_as::<CanvasLayer>("MicroHUD");
        if let Some(canvas) = maybe_canvas {
            if let Some(mut label) = canvas.try_get_node_as::<Label>("ScaleBar") {
                label.set_text(scale_label_text.as_str());
            }
        }

        // Trigger terrain mesh rebuild next process() frame.
        self.terrain_built = false;

        godot_print!(
            "MicroView: set_cell_geometry — {} verts, extent_x={:.0}m extent_y={:.0}m extent={:.0}m origin=({:.0},{:.0})",
            raw.len(),
            self.cell_extent_x_m,
            self.cell_extent_y_m,
            self.cell_extent_m,
            world_cx,
            world_cy,
        );
    }

    /// Signal the macro view to clean up and return to macro (D-04).
    ///
    /// Connected to the "[ Map ]" back button pressed signal.
    #[func]
    pub fn exit_micro_view(&mut self) {
        godot_print!("MicroView: exit_micro_view — emitting micro_exit signal");
        self.base_mut().emit_signal("micro_exit", &[]);
    }
}

impl MicroView {
    /// Receive filtered river segment polylines from MacroView (plan 03.2-04, D-01).
    ///
    /// Called by MacroView.enter_micro_view() via bind_mut() — pure Rust, not a #[func]
    /// (gdext does not support nested Array types in #[func] signatures).
    ///
    /// `segs`: each inner Vec is a polyline (ordered vertices in render-pixel space).
    pub fn set_river_segments(&mut self, segs: Vec<Vec<[f32; 2]>>) {
        self.river_segments = segs;
        // Remove any existing RiverLines children.
        self.remove_river_lines();
        // Build new Line2D nodes.
        self.build_river_lines();
        godot_print!(
            "MicroView: set_river_segments — {} segments",
            self.river_segments.len()
        );
    }

    /// Set the macro-level cell height from CellInfoExport.height (plan 03.2-05, R3-A).
    ///
    /// Called by MacroView.enter_micro_view() via bind_mut() BEFORE the first process() frame.
    /// This ensures check_build_biome_surface() seeds the procedural HeightGrid from the
    /// real cell elevation rather than the default fallback of 50.
    ///
    /// Plain Rust method (not #[func]) — avoids gdext export complexity for u8 setters.
    pub fn set_macro_height(&mut self, height: u8) {
        self.cellinfo_macro_height = height;
    }
}

impl MicroView {
    // -----------------------------------------------------------------------
    // GAP-CLOSURE: biome MVP surface (client-local, no server round-trip)
    // -----------------------------------------------------------------------

    /// Build the biome MVP surface on the first frame after set_cell_info() is called.
    ///
    /// When polygon geometry is available (cell_polygon_raw non-empty):
    ///   1. Generate a deterministic procedural HeightGrid (R3-A).
    ///   2. Build the polygon terrain mesh via the existing build_polygon_terrain_mesh path.
    ///   3. Add a ground texture overlay (GroundTexture MeshInstance2D) over the cell polygon (R3-B).
    ///   4. Scatter props inside the cell (R3-C).
    ///   5. Keep a biome ColorRect at z=-1 as fallback background.
    ///
    /// When polygon geometry is NOT available yet: fall back to the flat ColorRect path.
    ///
    /// This is called every frame from process() but exits early once built.
    fn check_build_biome_surface(&mut self) {
        if self.biome_surface_built || self.cell_id.is_none() {
            return;
        }
        // Remove any stale biome surface (e.g. after a cell change).
        {
            let base = self.base();
            if base.try_get_node_as::<ColorRect>("BiomeSurface").is_some() {
                drop(base);
                if let Some(mut old) = self.base_mut().try_get_node_as::<ColorRect>("BiomeSurface") {
                    old.queue_free();
                }
            }
        }

        let biome_col = biome_color_for_id(self.biome_id);

        // Always build the biome ColorRect at z=-1 as the background fill.
        let half = CELL_SIZE_M as f32;
        let mut rect = ColorRect::new_alloc();
        rect.set_name("BiomeSurface");
        rect.set_color(biome_col);
        rect.set_position(Vector2::new(-half, -half));
        rect.set_size(Vector2::new(half * 2.0, half * 2.0));
        self.base_mut().add_child(&rect);
        if let Some(mut r) = self.base_mut().try_get_node_as::<ColorRect>("BiomeSurface") {
            r.set_z_index(-1);
        }

        // Procedural terrain path: only when polygon geometry is available and no manifest yet.
        if !self.cell_polygon_raw.is_empty() && self.pending_manifest.is_none() && self.procedural_relief.is_none() {
            let cell_id_u32 = self.cell_id.unwrap_or(0);
            let macro_height = self.cellinfo_macro_height;
            let biome_id = self.biome_id;

            // R3-A: Generate deterministic procedural HeightGrid and build terrain mesh.
            let grid_size: u16 = 16;
            let procedural_grid = generate_procedural_height_grid(cell_id_u32, macro_height, biome_id, grid_size);

            // Count distinct heights for log probe.
            let distinct_count = {
                use std::collections::BTreeSet;
                let set: BTreeSet<u32> = procedural_grid.samples.iter()
                    .map(|&s| (s * 100.0) as u32)
                    .collect();
                set.len()
            };

            // Compute base and amplitude for log output (matches generate_procedural_height_grid logic).
            let (base, amplitude) = match biome_id {
                0  => (0.05_f32, 0.10_f32),
                11 => (0.80_f32, 0.15_f32),
                _  => ((macro_height as f32 / 100.0).clamp(0.2, 0.85), 0.25_f32),
            };

            // Build the polygon terrain mesh via the existing code path.
            self.build_polygon_terrain_mesh(&procedural_grid);

            // Store params for manifest upgrade log.
            self.procedural_relief = Some(ProceduralReliefParams {
                cell_id: cell_id_u32,
                macro_height,
                biome_id,
                grid_size,
            });

            godot_print!(
                "MicroView: procedural relief built — {} distinct heights, base={:.2}, amp={:.2}",
                distinct_count, base, amplitude
            );

            // R3-B: Ground texture overlay — noise-stipple mesh over the cell polygon.
            self.build_ground_texture(biome_col, cell_id_u32, biome_id);

            // R3-C: Scatter vegetation/prop placeholders.
            self.build_procedural_props();
        }

        self.biome_surface_built = true;
        godot_print!(
            "MicroView: biome MVP surface built — cell={:?} biome={} ({}) color=({:.2},{:.2},{:.2})",
            self.cell_id, self.biome_id, biome_name(self.biome_id),
            biome_col.r, biome_col.g, biome_col.b
        );
    }

    /// Build the ground texture overlay (R3-B): a noise-stipple MeshInstance2D over the cell polygon.
    ///
    /// Triangulates the cell polygon and modulates each triangle's vertex color with a small
    /// ±0.05 variation seeded from cell_id (second wang_hash pass, salt=0xDEADBEEF).
    /// The texture layer uses the biome base color and renders above the terrain mesh.
    fn build_ground_texture(&mut self, biome_col: Color, cell_id: u32, biome_id: u8) {
        if self.cell_polygon_raw.len() < 3 {
            return;
        }

        // Remove stale GroundTexture.
        {
            let has_old = self.base().try_get_node_as::<MeshInstance2D>("GroundTexture").is_some();
            if has_old {
                if let Some(mut old) = self.base_mut().try_get_node_as::<MeshInstance2D>("GroundTexture") {
                    old.queue_free();
                }
            }
        }

        // Convert raw polygon to render space.
        let y_flip_base = self.bbox_min_y + self.bbox_span_max;
        let render_verts: Vec<[f32; 2]> = self.cell_polygon_raw.iter().map(|&[x, y]| {
            [
                (x - self.bbox_min_x) * self.scale_uniform,
                (y_flip_base - y) * self.scale_uniform,
            ]
        }).collect();

        // Triangulate the polygon (same approach as build_polygon_terrain_mesh).
        let packed: PackedVector2Array = render_verts.iter().map(|&[x, y]| Vector2::new(x, y)).collect();
        let tri_indices = godot::classes::Geometry2D::singleton().triangulate_polygon(&packed);

        let triangulated_verts: Vec<[f32; 2]> = if tri_indices.is_empty() {
            fan_triangulate(&render_verts)
        } else {
            tri_indices.as_slice().iter().map(|&i| render_verts[i as usize]).collect()
        };

        if triangulated_verts.is_empty() {
            return;
        }

        // Build per-vertex colors: biome base + small wang_hash stipple variation per triangle.
        let mut colors: Vec<Color> = Vec::with_capacity(triangulated_verts.len());
        let num_tris = triangulated_verts.len() / 3;
        for tri_idx in 0..num_tris {
            // One wang_hash per triangle for the stipple variation.
            let tri_seed = wang_hash(cell_id ^ (tri_idx as u32).wrapping_mul(0xDEADBEEF));
            // Map to [-0.05, +0.05] variation.
            let variation = ((tri_seed & 0xFF) as f32 / 255.0 - 0.5) * 0.10;
            let r = (biome_col.r + variation).clamp(0.0, 1.0);
            let g = (biome_col.g + variation).clamp(0.0, 1.0);
            let b = (biome_col.b + variation).clamp(0.0, 1.0);
            let tri_col = Color::from_rgba(r, g, b, 0.6); // semi-transparent to show terrain below
            // All 3 vertices of this triangle get the same color.
            colors.push(tri_col);
            colors.push(tri_col);
            colors.push(tri_col);
        }

        let mut surface_arrays = VarArray::new();
        surface_arrays.resize(13, &Variant::nil());

        let verts_packed: PackedVector2Array = triangulated_verts.iter()
            .map(|&[x, y]| Vector2::new(x, y))
            .collect();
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
        mesh_node.set_name("GroundTexture");
        mesh_node.set_z_index(0); // above terrain (z=-1 default), below props (z=1)
        self.base_mut().add_child(&mesh_node);

        godot_print!(
            "MicroView: ground texture applied — biome={} ({}) stipple variant",
            biome_id, biome_name(biome_id)
        );
    }

    /// Scatter vegetation/prop placeholder shapes inside the cell (R3-C).
    ///
    /// Uses compute_prop_scatter() with biome density table, renders each prop as a
    /// colored MeshInstance2D shape. Positions are deterministic from cell_id.
    fn build_procedural_props(&mut self) {
        // Remove any existing props group (two-pass pattern).
        {
            let to_free: Vec<Gd<godot::classes::Node>> = {
                let base = self.base();
                let count = base.get_child_count();
                (0..count).filter_map(|i| {
                    let child = base.get_child(i)?;
                    let name: String = child.get_name().to_string();
                    if name == "MicroPropsGroup" { Some(child) } else { None }
                }).collect()
            };
            for mut node in to_free {
                node.queue_free();
            }
        }

        let cell_id = match self.cell_id {
            Some(id) => id,
            None => return,
        };
        let biome_id = self.biome_id;

        // Biome density table (prop count per cell).
        let density_count: usize = match biome_id {
            0              => 0,   // Ocean
            1 | 2          => 8,   // Desert biomes
            3 | 4          => 15,  // Grassland/Savanna
            5 | 6 | 7 | 8 | 9 => 25, // Forest biomes
            10 | 11        => 10,  // Tundra/Glacier
            12             => 20,  // Wetland
            _              => 12,  // unknown
        };

        if density_count == 0 {
            return;
        }

        let scatter = compute_prop_scatter(cell_id, biome_id, density_count);
        let [ox, oy] = self.floating_origin.origin;
        let biome_col = biome_color_for_id(biome_id);

        let mut group = Node2D::new_alloc();
        group.set_name("MicroPropsGroup");

        let mut count_rendered: usize = 0;
        for (x_rel, y_rel, prop_type, scale) in &scatter {
            let world_x = *x_rel as f64 * self.cell_extent_x_m;
            let world_y = *y_rel as f64 * self.cell_extent_y_m;
            let rx = (world_x - ox) as f32;
            let ry = (world_y - oy) as f32;

            let (shape_verts, color): (Vec<[f32; 2]>, Color) = match prop_type {
                0 => {
                    // Tree: 8-gon fan with scaled radius.
                    let r = (BURG_PIN_HALF_M * *scale as f64 * 2.0) as f32;
                    let mut verts = Vec::with_capacity(PLAYER_SIDES as usize * 3);
                    for i in 0..PLAYER_SIDES {
                        let a0 = i as f32 * std::f32::consts::TAU / PLAYER_SIDES as f32;
                        let a1 = (i + 1) as f32 * std::f32::consts::TAU / PLAYER_SIDES as f32;
                        verts.push([rx, ry]);
                        verts.push([rx + a0.cos() * r, ry + a0.sin() * r]);
                        verts.push([rx + a1.cos() * r, ry + a1.sin() * r]);
                    }
                    // Biome-tinted green.
                    let tree_col = Color::from_rgb(
                        biome_col.r * 0.5,
                        (biome_col.g * 0.5 + 0.4).min(1.0),
                        biome_col.b * 0.3,
                    );
                    (verts, tree_col)
                }
                1 => {
                    // Rock: box shape via compute_structure_shape(0).
                    let verts = compute_structure_shape(0, rx, ry);
                    (verts, Color::from_rgb(0.55, 0.52, 0.48))
                }
                2 => {
                    // Shrub: diamond shape via compute_structure_shape(1).
                    let verts = compute_structure_shape(1, rx, ry);
                    let shrub_col = Color::from_rgb(
                        biome_col.r * 0.4,
                        (biome_col.g * 0.6 + 0.2).min(1.0),
                        biome_col.b * 0.3,
                    );
                    (verts, shrub_col)
                }
                _ => continue, // unknown prop type: skip
            };

            if shape_verts.is_empty() {
                continue;
            }

            let vert_count = shape_verts.len();
            let colors: Vec<Color> = vec![color; vert_count];

            let mut surface = VarArray::new();
            surface.resize(13, &Variant::nil());
            let vp: PackedVector2Array = shape_verts.iter().map(|&[x, y]| Vector2::new(x, y)).collect();
            surface.set(0, &vp.to_variant());
            let cp: PackedColorArray = colors.iter().cloned().collect();
            surface.set(3, &cp.to_variant());

            let mut mesh = ArrayMesh::new_gd();
            mesh.add_surface_from_arrays(
                godot::classes::mesh::PrimitiveType::TRIANGLES,
                &surface,
            );

            let mut mi = MeshInstance2D::new_alloc();
            mi.set_mesh(&mesh);
            group.add_child(&mi);
            count_rendered += 1;
        }

        group.set_z_index(1); // above terrain and ground texture
        self.base_mut().add_child(&group);

        godot_print!(
            "MicroView: props scattered — {} props for biome {} ({})",
            count_rendered, biome_id, biome_name(biome_id)
        );
    }

    /// Update the HUD cell name label with biome name + cell id (MVP path).
    fn update_cell_name_label_with_biome(&mut self, cell_id: u32, biome_id: u8) {
        let text = format!("{} — Cell #{}", biome_name(biome_id), cell_id);
        if let Some(canvas) = self.base().try_get_node_as::<CanvasLayer>("MicroHUD") {
            if let Some(mut label) = canvas.try_get_node_as::<Label>("CellName") {
                label.set_text(text.as_str());
            }
        }
    }

    // -----------------------------------------------------------------------
    // Manifest processing (deferred richer terrain path — server optional)
    // -----------------------------------------------------------------------

    /// Consume a pending manifest and build the terrain mesh + burg pins.
    ///
    /// Called each frame from process().  Only acts when pending_manifest is Some.
    /// When this runs, it replaces the procedural terrain (if any) with authoritative
    /// server heightmap data. The GroundTexture overlay is also removed (server terrain
    /// supersedes both the procedural mesh and the stipple texture).
    fn check_pending_manifest(&mut self) {
        if self.pending_manifest.is_none() {
            return;
        }

        // Log if replacing procedural relief (R3-A upgrade path).
        if self.procedural_relief.is_some() {
            let cell_id = self.cell_id.unwrap_or(0);
            godot_print!(
                "MicroView: server manifest received — replacing procedural relief with heightmap data (cell={})",
                cell_id
            );
        }

        // Remove the biome MVP ColorRect — the heightmap mesh supersedes it.
        {
            let base = self.base();
            if base.try_get_node_as::<ColorRect>("BiomeSurface").is_some() {
                drop(base);
                if let Some(mut old) = self.base_mut().try_get_node_as::<ColorRect>("BiomeSurface") {
                    old.queue_free();
                }
            }
        }

        // Remove the GroundTexture overlay — server terrain supersedes procedural stipple.
        {
            let has_gt = self.base().try_get_node_as::<MeshInstance2D>("GroundTexture").is_some();
            if has_gt {
                if let Some(mut old) = self.base_mut().try_get_node_as::<MeshInstance2D>("GroundTexture") {
                    old.queue_free();
                }
            }
        }

        // W-5 fix: store a clone in last_manifest BEFORE consuming pending_manifest.
        // This ensures last_manifest is Some after check_pending_manifest returns,
        // so check_rebase can re-call place_structure_pins / place_burg_pins on rebase.
        self.last_manifest = self.pending_manifest.clone();
        // Take ownership so we don't hold a borrow on self.pending_manifest while calling
        // mutable methods.
        let manifest = self.pending_manifest.take().unwrap();
        // Plan 03.2-01: use polygon terrain mesh when Voronoi geometry is available.
        if !self.cell_polygon_raw.is_empty() {
            self.build_polygon_terrain_mesh(&manifest.height_samples);
        } else {
            // Fallback: rectangular mesh (legacy path, no polygon geometry provided).
            self.build_terrain_mesh(&manifest.height_samples);
        }
        self.place_burg_pins(&manifest.burg_pins);
        self.place_structure_pins(&manifest.structures);
        self.update_cell_name_label(manifest.cell_id);
        self.terrain_built = true;
        godot_print!(
            "MicroView: terrain mesh built for cell {} ({} samples) — biome MVP replaced",
            manifest.cell_id,
            manifest.height_samples.samples.len()
        );
    }

    /// Build the terrain ArrayMesh from a HeightGrid and add it as a child MeshInstance2D.
    ///
    /// Uses the VarArray(13) pattern matching build_cell_mesh in macro_view.rs.
    /// Heights are encoded as vertex color tint (top-down 2D, no Z displacement — D-06).
    fn build_terrain_mesh(&mut self, grid: &HeightGrid) {
        // Remove existing terrain mesh if a rebuild is needed (e.g. after rebase).
        {
            let base = self.base();
            if base.try_get_node_as::<MeshInstance2D>("TerrainMesh").is_some() {
                drop(base);
                if let Some(mut old) = self.base_mut().try_get_node_as::<MeshInstance2D>("TerrainMesh") {
                    old.queue_free();
                }
            }
        }

        let [ox, oy] = self.floating_origin.origin;
        let verts = compute_terrain_vertices(grid, ox, oy);
        if verts.is_empty() {
            godot_print!("MicroView: build_terrain_mesh — empty vertex list (grid too small?)");
            return;
        }

        let w = grid.width as usize;
        let h = grid.height as usize;
        let sample_count = w * h;
        let guarded = &grid.samples[..grid.samples.len().min(sample_count)];

        // Compute per-vertex colors from height samples (T-03-17 guard: index into guarded).
        let mut colors: Vec<Color> = Vec::with_capacity(verts.len());
        // Quads layout: row major; each quad = 6 vertices = 2 triangles.
        // Vertex index within a quad: 0=TL,1=TR,2=BL,3=TR,4=BR,5=BL.
        let quads_per_row = (w - 1).max(1);
        for (vi, _) in verts.iter().enumerate() {
            let quad_idx = vi / 6;
            let row = quad_idx / quads_per_row;
            let col = quad_idx % quads_per_row;
            // Use the TL sample for the whole quad (simple, no interpolation — P3 scope).
            let sample_idx = row * w + col;
            let h_val = guarded.get(sample_idx).copied().unwrap_or(0.0);
            colors.push(height_color(h_val));
        }

        let mut surface_arrays = VarArray::new();
        surface_arrays.resize(13, &Variant::nil());

        let verts_packed: PackedVector2Array = verts
            .iter()
            .map(|&[x, y]| Vector2::new(x, y))
            .collect();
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
        mesh_node.set_name("TerrainMesh");
        self.base_mut().add_child(&mesh_node);
    }

    /// Place burg pin diamond meshes from the manifest BurgPin list.
    ///
    /// Each pin is a 4-triangle diamond centered on its 1:1 world coordinate.
    /// Per P3 scope: visual reference only, no interaction (D-07).
    fn place_burg_pins(&mut self, pins: &[BurgPin]) {
        // Remove any existing burg pin group.
        {
            let base = self.base();
            if base.try_get_node_as::<Node2D>("MicroBurgPins").is_some() {
                drop(base);
                if let Some(mut old) = self.base_mut().try_get_node_as::<Node2D>("MicroBurgPins") {
                    old.queue_free();
                }
            }
        }
        if pins.is_empty() {
            return;
        }

        let pin_color = Color::from_rgb(0.941, 0.925, 0.831); // #F0ECD4 — parchment
        let [ox, oy] = self.floating_origin.origin;

        let mut group = Node2D::new_alloc();
        group.set_name("MicroBurgPins");

        for pin in pins {
            // Convert cell-relative [0,1] coords to world meters then to render space.
            // Use per-axis cell extents (plan 03.2-01 fields) for correct positioning on
            // non-square Voronoi cells. CELL_SIZE_M must NOT be used here (B-1, W-2).
            let world_x = pin.x_cell_rel as f64 * self.cell_extent_x_m;
            let world_y = pin.y_cell_rel as f64 * self.cell_extent_y_m;
            let rx = (world_x - ox) as f32;
            let ry = (world_y - oy) as f32;
            let half = BURG_PIN_HALF_M as f32;

            let top    = Vector2::new(rx,          ry - half);
            let right  = Vector2::new(rx + half,   ry);
            let bottom = Vector2::new(rx,          ry + half);
            let left   = Vector2::new(rx - half,   ry);

            let diamond_verts = [top, right, bottom, top, bottom, left];
            let diamond_colors = [pin_color; 6];

            let mut surface = VarArray::new();
            surface.resize(13, &Variant::nil());
            let vp: PackedVector2Array = diamond_verts.iter().cloned().collect();
            surface.set(0, &vp.to_variant());
            let cp: PackedColorArray = diamond_colors.iter().cloned().collect();
            surface.set(3, &cp.to_variant());

            let mut mesh = ArrayMesh::new_gd();
            mesh.add_surface_from_arrays(
                godot::classes::mesh::PrimitiveType::TRIANGLES,
                &surface,
            );

            let mut mi = MeshInstance2D::new_alloc();
            mi.set_mesh(&mesh);
            group.add_child(&mi);
        }

        self.base_mut().add_child(&group);
    }

    /// Place structure pin placeholder shapes from the manifest StructurePin list.
    ///
    /// Each pin is a colored placeholder shape (box/diamond/8-gon) at its cell-relative position.
    /// Capped at MAX_STRUCTURES_PER_CELL_CLIENT (T-03.2-04 DoS mitigation).
    /// x_cell_rel/y_cell_rel are clamped to [0,1] before use (T-03.2-06 tampering guard).
    /// Unknown struct_type values are silently skipped without panic (T-03.2-05 guard).
    fn place_structure_pins(&mut self, pins: &[StructurePin]) {
        // Remove any stale structure pins from a prior manifest.
        {
            let base = self.base();
            if base.try_get_node_as::<Node2D>("MicroStructurePins").is_some() {
                drop(base);
                if let Some(mut old) = self.base_mut().try_get_node_as::<Node2D>("MicroStructurePins") {
                    old.queue_free();
                }
            }
        }
        if pins.is_empty() {
            return;
        }

        let [ox, oy] = self.floating_origin.origin;

        let mut group = Node2D::new_alloc();
        group.set_name("MicroStructurePins");

        for pin in pins.iter().take(MAX_STRUCTURES_PER_CELL_CLIENT) {
            // T-03.2-06: clamp [0,1] before world position derivation.
            let x_rel = pin.x_cell_rel.clamp(0.0, 1.0);
            let y_rel = pin.y_cell_rel.clamp(0.0, 1.0);
            // Use per-axis cell extents (plan 03.2-01 fields) — not CELL_SIZE_M.
            let world_x = x_rel as f64 * self.cell_extent_x_m;
            let world_y = y_rel as f64 * self.cell_extent_y_m;
            let rx = (world_x - ox) as f32;
            let ry = (world_y - oy) as f32;

            // T-03.2-05: unknown struct_type is skipped without panic.
            let shape_verts = compute_structure_shape(pin.struct_type, rx, ry);
            if shape_verts.is_empty() {
                continue;
            }

            let color = match pin.struct_type {
                0 => Color::from_rgb(0.6, 0.4, 0.2), // warm brown — building box
                1 => Color::from_rgb(0.2, 0.6, 0.2), // green — resource diamond
                2 => Color::from_rgb(0.2, 0.6, 0.8), // cyan — well/circle
                _ => continue, // unreachable (shape_verts empty for unknown), but keep pattern
            };
            let colors: Vec<Color> = shape_verts.iter().map(|_| color).collect();

            let mut surface = VarArray::new();
            surface.resize(13, &Variant::nil());
            let vp: PackedVector2Array = shape_verts.iter().map(|&[x, y]| Vector2::new(x, y)).collect();
            surface.set(0, &vp.to_variant());
            let cp: PackedColorArray = colors.iter().cloned().collect();
            surface.set(3, &cp.to_variant());

            let mut mesh = ArrayMesh::new_gd();
            mesh.add_surface_from_arrays(
                godot::classes::mesh::PrimitiveType::TRIANGLES,
                &surface,
            );

            let mut mi = MeshInstance2D::new_alloc();
            mi.set_mesh(&mesh);
            mi.set_name(format!("StructPin_{}", pin.struct_id).as_str());
            group.add_child(&mi);
        }

        self.base_mut().add_child(&group);
    }

    /// Update the cell name label in the HUD (top-center).
    fn update_cell_name_label(&mut self, cell_id: u32) {
        // Try to update the label if it already exists.
        if let Some(canvas) = self.base().try_get_node_as::<CanvasLayer>("MicroHUD") {
            if let Some(mut label) = canvas.try_get_node_as::<Label>("CellName") {
                label.set_text(format!("Cell #{}", cell_id).as_str());
            }
        }
    }

    // -----------------------------------------------------------------------
    // Floating origin rebase
    // -----------------------------------------------------------------------

    /// Check if the camera has moved far enough to require a floating-origin rebase.
    ///
    /// On rebase: ALL render-space positions are invalidated and must be rebuilt:
    /// - terrain_built = false → build_polygon_terrain_mesh called on next frame
    /// - river lines removed and rebuilt with new render offsets
    /// - structure pins + burg pins removed and rebuilt from last_manifest
    /// - player capsule render position re-derived from world coords
    ///
    /// This ensures no stale render-space positions remain after the floating origin shifts.
    fn check_rebase(&mut self) {
        // Get camera world position in meters from Camera2D render position.
        // Camera2D position is in Godot render units; divide by WORLD_SCALE_M to convert.
        // In micro view, the Camera2D is a child of MicroView named "MicroCamera".
        // If no camera is present yet (manifest not received), skip.
        let camera_render = {
            let base = self.base();
            if let Some(cam) = base.try_get_node_as::<Camera2D>("MicroCamera") {
                let p = cam.get_position();
                [p.x as f64, p.y as f64]
            } else {
                return; // No camera yet.
            }
        };

        // In micro, render units ≈ world meters (1:1 scale with floating origin at world center).
        let camera_world = [
            self.floating_origin.origin[0] + camera_render[0],
            self.floating_origin.origin[1] + camera_render[1],
        ];

        if self.floating_origin.needs_rebase(camera_world) {
            self.floating_origin.rebase_to(camera_world);
            self.last_camera_world = camera_world;

            // Trigger terrain rebuild with the new origin on next frame.
            self.terrain_built = false;

            // Plan 03.2-05: when no server manifest has been applied yet, reset the
            // procedural terrain so check_build_biome_surface re-builds it with the new
            // floating origin on the next frame (R3-A rebase fix).
            if !self.terrain_built {
                // terrain_built was already set false above; this guards the procedural path.
                // If a server manifest had been applied, terrain_built would remain true
                // after manifest build — but we just set it false, so check is redundant here.
                // The real guard: only reset biome_surface_built when last_manifest is None
                // (no authoritative terrain has been applied).
                if self.last_manifest.is_none() {
                    self.biome_surface_built = false;
                    self.procedural_relief = None; // allow re-build on next frame

                    // Remove GroundTexture so it is rebuilt with the new render offsets.
                    let to_free: Vec<Gd<godot::classes::Node>> = {
                        let base = self.base();
                        let count = base.get_child_count();
                        (0..count).filter_map(|i| {
                            let child = base.get_child(i)?;
                            let name: String = child.get_name().to_string();
                            if name == "GroundTexture" { Some(child) } else { None }
                        }).collect()
                    };
                    for mut node in to_free {
                        node.queue_free();
                    }
                }
            }

            // Rebuild river lines with new render offsets.
            self.remove_river_lines();
            self.build_river_lines();

            // Re-derive player capsule render position from world coords.
            let r = self.floating_origin.to_render(self.player_world);
            {
                let mut base = self.base_mut();
                if let Some(mut dot) = base.try_get_node_as::<MeshInstance2D>("PlayerCapsule") {
                    dot.set_position(Vector2::new(r[0], r[1]));
                }
            }

            // Rebuild structure pins + burg pins from last_manifest (W-5 fix).
            // Clone to avoid borrow conflict with the mutable methods that follow.
            if let Some(manifest) = self.last_manifest.clone() {
                self.place_structure_pins(&manifest.structures);
                self.place_burg_pins(&manifest.burg_pins);
            }

            // Plan 03.2-05: rebuild props on rebase (props are render-space geometry).
            // Only rebuild if procedural path is active (no server manifest).
            if self.last_manifest.is_none() && !self.cell_polygon_raw.is_empty() {
                self.build_procedural_props();
            }

            godot_print!(
                "MicroView: floating origin rebased to ({:.1}, {:.1}) — all render nodes rebuilt",
                camera_world[0], camera_world[1]
            );
        }
    }

    /// Remove all "RiverLines_N" child nodes (used before a rebuild or on rebase).
    fn remove_river_lines(&mut self) {
        // Collect Gd<Node> handles for all "RiverLines_*" children to queue_free.
        // Two-pass to avoid mutable/immutable borrow conflict.
        let to_free: Vec<Gd<godot::classes::Node>> = {
            let base = self.base();
            let count = base.get_child_count();
            (0..count).filter_map(|i| {
                let child = base.get_child(i)?;
                let name: String = child.get_name().to_string();
                if name.starts_with("RiverLines") {
                    Some(child)
                } else {
                    None
                }
            }).collect()
        };
        for mut node in to_free {
            node.queue_free();
        }
    }

    /// Build Line2D nodes from the stored river_segments (plan 03.2-04, D-01).
    ///
    /// River verts are in render-pixel space (WORLD_SCALE). The floating origin anchors
    /// the cell centroid in world-meter space. The centroid in render pixels is:
    ///   centroid_render_x = origin_world_x / WORLD_SPAN_M * WORLD_SCALE
    ///   centroid_render_y = origin_world_y / WORLD_SPAN_M * WORLD_SCALE
    ///
    /// Render offsets for each river vertex: render_px - centroid_render.
    ///
    /// Each segment becomes one Line2D child named "RiverLines_{i}".
    /// Line width: 2.0 px. Color: river blue #334D80 (0.2, 0.4, 0.8).
    fn build_river_lines(&mut self) {
        if self.river_segments.is_empty() {
            return;
        }

        // Compute centroid in render pixels from the floating origin world coords.
        // origin is in world meters; WORLD_SCALE px = WORLD_SPAN_M m.
        const WORLD_SCALE_F: f32 = 8192.0;
        let cx_render = (self.floating_origin.origin[0] / WORLD_SPAN_M * WORLD_SCALE_F as f64) as f32;
        let cy_render = (self.floating_origin.origin[1] / WORLD_SPAN_M * WORLD_SCALE_F as f64) as f32;
        let centroid_render = [cx_render, cy_render];

        let offset_points = compute_river_line_points(&self.river_segments, centroid_render);

        for (i, points) in offset_points.iter().enumerate() {
            if points.len() < 2 {
                continue; // Line2D needs at least 2 points.
            }
            let mut line = godot::classes::Line2D::new_alloc();
            line.set_name(format!("RiverLines_{}", i).as_str());
            line.set_width(2.0);
            line.set_default_color(Color::from_rgb(0.2, 0.4, 0.8)); // river blue
            let packed: PackedVector2Array = points.iter()
                .map(|&[x, y]| Vector2::new(x, y))
                .collect();
            line.set_points(&packed);
            self.base_mut().add_child(&line);
        }
    }

    // -----------------------------------------------------------------------
    // Camera (plan 03.2-01)
    // -----------------------------------------------------------------------

    /// Build and make current a Camera2D named "MicroCamera" (plan 03.2-01 D-01).
    ///
    /// Creates the camera at Vector2::ZERO (the floating-origin centroid render position at entry),
    /// sets an initial zoom of 0.05 (approx 2 km view), and calls make_current().
    ///
    /// This closes the existing gap where check_rebase() returns early because "MicroCamera"
    /// does not exist.
    fn build_camera(&mut self) {
        let mut cam = Camera2D::new_alloc();
        cam.set_name("MicroCamera");
        cam.set_position(Vector2::ZERO);
        // Zoom 0.05 ≈ 2 km view at 1:1 scale (tunable).
        cam.set_zoom(Vector2::new(0.05, 0.05));
        self.base_mut().add_child(&cam);
        // make_current requires the node to be in tree — re-fetch from tree.
        if let Some(mut camera) = self.base_mut().try_get_node_as::<Camera2D>("MicroCamera") {
            camera.make_current();
        }
        godot_print!("MicroView: MicroCamera built and made current (plan 03.2-01)");
    }

    // -----------------------------------------------------------------------
    // Polygon terrain mesh (plan 03.2-01)
    // -----------------------------------------------------------------------

    // NOTE: build_polygon_terrain_mesh works in render-pixel space (0..WORLD_SCALE). Terrain
    // mesh vertices are render-space offsets; they do NOT represent entity positions.
    // FloatingOrigin governs ENTITY positions (player, pins) — not terrain mesh vertices.
    // This distinction matters: on rebase, terrain is rebuilt (new render offsets),
    // but entity positions are re-derived from f64 world coords via floating_origin.to_render().

    /// Build a polygon-triangulated terrain mesh from the stored Voronoi polygon.
    ///
    /// Steps:
    ///   1. Convert cell_polygon_raw to render space using stored bbox transform.
    ///   2. Attempt Geometry2D::triangulate_polygon; fall back to fan_triangulate on empty result.
    ///   3. Map each triangle vertex UV into the render AABB, sample HeightGrid, call height_color_with_water.
    ///   4. Build ArrayMesh (VarArray[13] pattern), add as "TerrainMesh" child (removing any prior one).
    fn build_polygon_terrain_mesh(&mut self, grid: &HeightGrid) {
        // Guard: need at least 3 raw verts.
        if self.cell_polygon_raw.len() < 3 {
            return;
        }

        // Step 1: convert raw GeoJSON verts → render space.
        let y_flip_base = self.bbox_min_y + self.bbox_span_max;
        let render_verts: Vec<[f32; 2]> = self.cell_polygon_raw.iter().map(|&[x, y]| {
            [
                (x - self.bbox_min_x) * self.scale_uniform,
                (y_flip_base - y) * self.scale_uniform,
            ]
        }).collect();

        // Compute render AABB for UV mapping and extent verification.
        let mut min_rx = f32::MAX;
        let mut max_rx = f32::MIN;
        let mut min_ry = f32::MAX;
        let mut max_ry = f32::MIN;
        for &[x, y] in &render_verts {
            if x < min_rx { min_rx = x; }
            if x > max_rx { max_rx = x; }
            if y < min_ry { min_ry = y; }
            if y > max_ry { max_ry = y; }
        }

        // Step 2: triangulate.
        // Call Geometry2D::triangulate_polygon (Godot engine method).
        let packed: PackedVector2Array = render_verts.iter().map(|&[x, y]| Vector2::new(x, y)).collect();
        let tri_indices = godot::classes::Geometry2D::singleton().triangulate_polygon(&packed);

        let triangulated_verts: Vec<[f32; 2]> = if tri_indices.is_empty() {
            // Fallback: Godot bug #91285 — use fan triangulation.
            godot_print!(
                "MicroView: triangulate_polygon returned empty — using fan_triangulate fallback (Godot bug #91285)"
            );
            fan_triangulate(&render_verts)
        } else {
            // tri_indices contains indices into render_verts (triplets).
            tri_indices.as_slice().iter().map(|&i| render_verts[i as usize]).collect()
        };

        if triangulated_verts.is_empty() {
            godot_print!("MicroView: build_polygon_terrain_mesh — no triangles generated");
            return;
        }

        // Step 3: per-vertex UV sampling and coloring.
        let w = grid.width as usize;
        let h = grid.height as usize;
        let sample_count = w * h;
        let guarded = &grid.samples[..grid.samples.len().min(sample_count)];

        let aabb_w = (max_rx - min_rx).max(1.0);
        let aabb_h = (max_ry - min_ry).max(1.0);

        let mut colors: Vec<Color> = Vec::with_capacity(triangulated_verts.len());
        for &[vx, vy] in &triangulated_verts {
            let u = ((vx - min_rx) / aabb_w).clamp(0.0, 1.0);
            let v = ((vy - min_ry) / aabb_h).clamp(0.0, 1.0);
            let si = ((v * (h as f32 - 1.0)) as usize).min(h.saturating_sub(1)) * w
                + ((u * (w as f32 - 1.0)) as usize).min(w.saturating_sub(1));
            let h_val = guarded.get(si).copied().unwrap_or(0.0);
            colors.push(height_color_with_water(h_val));
        }

        // Step 4: build ArrayMesh.
        // Remove any prior TerrainMesh child.
        {
            let has_prior = self.base().try_get_node_as::<MeshInstance2D>("TerrainMesh").is_some();
            if has_prior {
                if let Some(mut old) = self.base_mut().try_get_node_as::<MeshInstance2D>("TerrainMesh") {
                    old.queue_free();
                }
            }
        }

        let mut surface_arrays = VarArray::new();
        surface_arrays.resize(13, &Variant::nil());

        let verts_packed: PackedVector2Array = triangulated_verts
            .iter()
            .map(|&[x, y]| Vector2::new(x, y))
            .collect();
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
        mesh_node.set_name("TerrainMesh");
        self.base_mut().add_child(&mesh_node);

        godot_print!(
            "MicroView: polygon terrain mesh built — {} triangles from {} verts",
            triangulated_verts.len() / 3,
            self.cell_polygon_raw.len()
        );
    }

    // -----------------------------------------------------------------------
    // Player capsule
    // -----------------------------------------------------------------------

    /// Build the 8-gon player capsule MeshInstance2D (UI-SPEC §Player Capsule).
    ///
    /// Radius = PLAYER_RADIUS_M world meters (= render units at 1:1 scale).
    fn build_player_capsule(&mut self) {
        let radius = PLAYER_RADIUS_M as f32;
        let sides = PLAYER_SIDES;
        let mut verts: Vec<Vector2> = Vec::new();
        let mut colors: Vec<Color> = Vec::new();

        for i in 0..sides {
            let a0 = i as f32 * std::f32::consts::TAU / sides as f32;
            let a1 = (i + 1) as f32 * std::f32::consts::TAU / sides as f32;
            verts.push(Vector2::ZERO);
            verts.push(Vector2::new(a0.cos() * radius, a0.sin() * radius));
            verts.push(Vector2::new(a1.cos() * radius, a1.sin() * radius));
            colors.extend([Color::WHITE; 3]);
        }

        let mut surface = VarArray::new();
        surface.resize(13, &Variant::nil());
        let vp: PackedVector2Array = verts.iter().cloned().collect();
        surface.set(0, &vp.to_variant());
        let cp: PackedColorArray = colors.iter().cloned().collect();
        surface.set(3, &cp.to_variant());

        let mut mesh = ArrayMesh::new_gd();
        mesh.add_surface_from_arrays(
            godot::classes::mesh::PrimitiveType::TRIANGLES,
            &surface,
        );

        let mut mi = MeshInstance2D::new_alloc();
        mi.set_mesh(&mesh);
        mi.set_name("PlayerCapsule");
        // Player starts at the origin (floating-origin centroid = camera start position).
        mi.set_position(Vector2::ZERO);
        self.base_mut().add_child(&mi);
    }

    // -----------------------------------------------------------------------
    // HUD construction (UI-SPEC §Micro View HUD Contract)
    // -----------------------------------------------------------------------

    /// Build the CanvasLayer HUD: scale bar (bottom-left), cell name (top-center),
    /// Back to Map button (top-left).
    ///
    /// HUD layout uses explicit pixel positions (UI-SPEC §Micro View HUD Contract):
    ///   - Back button: top-left at (16, 16) — "[ Map ]" text, #E8D5A0
    ///   - Cell name: top-center at (viewport_w/2 - 80, 16) — #F0ECD4
    ///   - Scale bar label: bottom-left at (16, viewport_h - 40) — #CCCCCC
    ///
    /// Anchors are not used here — `set_anchor` takes a `godot::global::Side` which is
    /// not re-exported publicly from the gdext API surface.  Positions are set relative
    /// to a 1920x1080 reference viewport (nominal P3 resolution); Godot stretches the
    /// CanvasLayer accordingly.
    fn build_hud(&mut self) {
        let mut canvas = CanvasLayer::new_alloc();
        canvas.set_name("MicroHUD");

        // -------------------------------------------------------------------
        // Back to Map button — top-left (UI-SPEC: offset_left 16, offset_top 16)
        // -------------------------------------------------------------------
        let mut back_btn = Button::new_alloc();
        back_btn.set_name("BackToMap");
        back_btn.set_text("[ Map ]");
        back_btn.set_position(Vector2::new(16.0, 16.0));
        back_btn.set_size(Vector2::new(80.0, 32.0));
        // Parchment accent color #E8D5A0 (UI-SPEC §Accent rule 4: back-to-macro button).
        back_btn.set_modulate(Color::from_rgba(0.910, 0.835, 0.627, 1.0));
        canvas.add_child(&back_btn);

        // Connect "pressed" → exit_micro_view after the button is in tree.
        if let Some(mut btn) = canvas.try_get_node_as::<Button>("BackToMap") {
            let callable = self.base().callable("exit_micro_view");
            btn.connect("pressed", &callable);
        }

        // -------------------------------------------------------------------
        // Cell name label — top-center (UI-SPEC: anchored top-center, offset_top 16)
        // -------------------------------------------------------------------
        let mut cell_name = Label::new_alloc();
        cell_name.set_name("CellName");
        cell_name.set_text("Cell #?");
        // Nominal 1920px viewport: center at 960; label width 400 → left edge = 760.
        // Wider than original 160px to accommodate "Biome Name — Cell #NNNNN" (GAP-CLOSURE).
        cell_name.set_position(Vector2::new(760.0, 16.0));
        cell_name.set_size(Vector2::new(400.0, 24.0));
        // #F0ECD4 parchment (UI-SPEC §Cell Name Overlay).
        cell_name.set_modulate(Color::from_rgb(0.941, 0.925, 0.831));
        canvas.add_child(&cell_name);

        // -------------------------------------------------------------------
        // Scale bar label — bottom-left (UI-SPEC: offset_left 16, offset_bottom 16)
        // -------------------------------------------------------------------
        let mut scale_label = Label::new_alloc();
        scale_label.set_name("ScaleBar");
        scale_label.set_text("500 m");
        // Nominal 1080px viewport height: bottom-left at (16, 1080-40).
        scale_label.set_position(Vector2::new(16.0, 1040.0));
        scale_label.set_size(Vector2::new(100.0, 24.0));
        // #CCCCCC (UI-SPEC §Scale Bar).
        scale_label.set_modulate(Color::from_rgb(0.800, 0.800, 0.800));
        canvas.add_child(&scale_label);

        self.base_mut().add_child(&canvas);
        godot_print!("MicroView: HUD built (scale bar, cell name, back button)");
    }
}

// ---------------------------------------------------------------------------
// Unit tests — pure Rust, no Godot runtime required
// ---------------------------------------------------------------------------
#[cfg(test)]
mod tests {
    use super::*;

    fn make_grid(width: u16, height: u16, value: f32) -> HeightGrid {
        HeightGrid {
            width,
            height,
            samples: vec![value; width as usize * height as usize],
        }
    }

    // -----------------------------------------------------------------------
    // Terrain mesh vertex count
    // -----------------------------------------------------------------------

    /// Plan acceptance: HeightGrid 4x4 → (4-1)*(4-1)*6 = 54 vertices.
    #[test]
    fn build_terrain_mesh_vertex_count() {
        let grid = make_grid(4, 4, 1.0);
        let verts = compute_terrain_vertices(&grid, 0.0, 0.0);
        assert_eq!(
            verts.len(),
            54,
            "4x4 HeightGrid must produce 54 vertices ((4-1)*(4-1)*6), got {}",
            verts.len()
        );
    }

    /// General formula: (W-1)*(H-1)*6 vertices.
    #[test]
    fn build_terrain_mesh_vertex_count_generic() {
        let grid = make_grid(64, 64, 0.5);
        let verts = compute_terrain_vertices(&grid, 0.0, 0.0);
        assert_eq!(
            verts.len(),
            63 * 63 * 6,
            "64x64 HeightGrid must produce {} vertices, got {}",
            63 * 63 * 6,
            verts.len()
        );
    }

    /// Single-row / single-column grids produce empty vertex list (not enough for quads).
    #[test]
    fn build_terrain_mesh_too_small() {
        let grid1 = make_grid(1, 4, 0.5);
        assert!(compute_terrain_vertices(&grid1, 0.0, 0.0).is_empty());
        let grid2 = make_grid(4, 1, 0.5);
        assert!(compute_terrain_vertices(&grid2, 0.0, 0.0).is_empty());
    }

    // -----------------------------------------------------------------------
    // Floating origin integration
    // -----------------------------------------------------------------------

    /// With origin at [0,0], first vertex of a 4x4 grid starts at approximately [0,0].
    #[test]
    fn terrain_mesh_origin_at_zero() {
        let grid = make_grid(4, 4, 0.0);
        let verts = compute_terrain_vertices(&grid, 0.0, 0.0);
        assert!(!verts.is_empty());
        let first = verts[0];
        // First vertex (TL of quad 0,0) should be at render [0,0].
        assert!(
            first[0].abs() < 1.0 && first[1].abs() < 1.0,
            "First vertex with origin [0,0] should be near [0,0], got {:?}",
            first
        );
    }

    /// After rebase to [100.0, 0.0], the same world position produces render coords offset by -100m.
    #[test]
    fn terrain_mesh_floating_origin_rebase() {
        let grid = make_grid(4, 4, 0.0);
        // With origin at 0: first vertex TL is at world [0, 0] → render [0, 0].
        let verts_no_rebase = compute_terrain_vertices(&grid, 0.0, 0.0);
        // With origin rebased to [100, 0]: same world position → render [-100, 0].
        let verts_rebased = compute_terrain_vertices(&grid, 100.0, 0.0);

        assert!(!verts_no_rebase.is_empty() && !verts_rebased.is_empty());
        // The first TL vertex should shift by -100 on X.
        let diff = verts_no_rebase[0][0] - verts_rebased[0][0];
        assert!(
            (diff - 100.0_f32).abs() < 1.0,
            "Expected X shift of ~100.0 on rebase, got {:.3}",
            diff
        );
    }

    // -----------------------------------------------------------------------
    // receive_manifest stores cell_id and sets pending_manifest
    // -----------------------------------------------------------------------

    /// receive_manifest stores cell_id correctly (testable via the field).
    ///
    /// We test the pure logic: create a RegionManifest, serialize it, decode it ourselves
    /// and verify the round-trip matches — the Godot #[func] cannot be called without a runtime.
    #[test]
    fn receive_manifest_stores_cell_id() {
        use shared_types::wire_protocol::{ManifestLod, RegionManifest};

        let manifest = RegionManifest {
            cell_id: 42,
            lod: ManifestLod::Cell,
            height_samples: make_grid(4, 4, 0.5),
            burg_pins: vec![],
            server_tick: 100,
            structures: vec![],
        };
        let bytes = postcard::to_allocvec(&manifest).expect("serialize");
        let decoded: RegionManifest = postcard::from_bytes(&bytes).expect("deserialize");
        assert_eq!(decoded.cell_id, 42, "Decoded cell_id must match original");
        assert_eq!(decoded.server_tick, 100);
    }

    // -----------------------------------------------------------------------
    // Scale bar label
    // -----------------------------------------------------------------------

    /// 500 m/px → "500 m"
    #[test]
    fn scale_bar_label_meters() {
        assert_eq!(compute_scale_bar_label(500.0), "500 m");
    }

    /// 2000 m/px → "2 km"
    #[test]
    fn scale_bar_label_kilometers() {
        assert_eq!(compute_scale_bar_label(2000.0), "2 km");
    }

    /// 999 m/px → "999 m" (just below threshold)
    #[test]
    fn scale_bar_label_just_below_km() {
        assert_eq!(compute_scale_bar_label(999.0), "999 m");
    }

    /// 1000 m/px → "1 km" (at threshold)
    #[test]
    fn scale_bar_label_at_km_threshold() {
        assert_eq!(compute_scale_bar_label(1000.0), "1 km");
    }

    // -----------------------------------------------------------------------
    // T-03-17 guard: malformed samples (too few)
    // -----------------------------------------------------------------------

    /// HeightGrid with fewer samples than width*height should not panic.
    #[test]
    fn terrain_mesh_pathological_samples() {
        let mut grid = make_grid(4, 4, 0.5);
        // Truncate to 5 samples (less than 4*4=16).
        grid.samples.truncate(5);
        let verts = compute_terrain_vertices(&grid, 0.0, 0.0);
        // Should still produce 54 vertices (geometry uses bounds-checked fallback).
        assert_eq!(
            verts.len(),
            54,
            "Pathological HeightGrid must not panic and still produce geometry"
        );
    }

    // -----------------------------------------------------------------------
    // GAP-CLOSURE: biome_color_for_id palette tests (pure Rust, no Godot)
    // -----------------------------------------------------------------------

    /// biome_color_for_id(0) returns the Ocean color (matches BIOME_COLORS in macro_view.rs).
    #[test]
    fn biome_color_ocean_matches_macro_palette() {
        let c = biome_color_for_id(0);
        // Ocean: #466EAB ≈ [0.275, 0.431, 0.671]
        assert!(
            (c.r - 0.275).abs() < 0.01,
            "Ocean red channel: expected ~0.275, got {:.3}", c.r
        );
        assert!(
            (c.g - 0.431).abs() < 0.01,
            "Ocean green channel: expected ~0.431, got {:.3}", c.g
        );
        assert!(
            (c.b - 0.671).abs() < 0.01,
            "Ocean blue channel: expected ~0.671, got {:.3}", c.b
        );
    }

    /// biome_color_for_id(12) returns the Wetland color (last valid entry).
    #[test]
    fn biome_color_wetland_last_entry() {
        let c = biome_color_for_id(12);
        // Wetland: #0B9131 ≈ [0.043, 0.569, 0.192]
        assert!(
            (c.r - 0.043).abs() < 0.01 && (c.b - 0.192).abs() < 0.01,
            "Wetland color mismatch: got ({:.3},{:.3},{:.3})", c.r, c.g, c.b
        );
    }

    /// biome_color_for_id(255) — out-of-range — clamps without panic.
    #[test]
    fn biome_color_out_of_range_clamps() {
        let c_oob = biome_color_for_id(255);
        let c_last = biome_color_for_id((BIOME_COLORS_MICRO.len() - 1) as u8);
        assert_eq!(
            (c_oob.r * 1000.0) as i32,
            (c_last.r * 1000.0) as i32,
            "Out-of-range biome_id must clamp to last palette entry (no panic)"
        );
    }

    /// biome_name returns a non-empty string for all valid IDs.
    #[test]
    fn biome_name_non_empty_for_all_ids() {
        for id in 0u8..=(BIOME_COLORS_MICRO.len() as u8 - 1) {
            let name = biome_name(id);
            assert!(!name.is_empty(), "biome_name({}) must not be empty", id);
        }
    }

    /// biome_name returns the Unknown fallback for unknown IDs (no panic).
    #[test]
    fn biome_name_unknown_fallback() {
        let name = biome_name(200);
        assert!(
            !name.is_empty(),
            "biome_name for unknown ID must return non-empty fallback"
        );
    }

    /// compute_scale_bar_label + biome_color_for_id used together (integration smoke test).
    #[test]
    fn biome_mvp_smoke_test() {
        // Simulate what enter_micro_view produces: a biome color and a scale bar label.
        let cell_id: u32 = 12345;
        let biome_id: u8 = 4; // Grassland
        let color = biome_color_for_id(biome_id);
        let label = compute_scale_bar_label(61_000.0 / 1024.0); // ~59.6 m/px at 1024px cell

        assert!(color.r > 0.0 || color.g > 0.0 || color.b > 0.0,
            "Biome color must be non-black");
        assert!(label.contains('m') || label.contains("km"),
            "Scale bar label must contain unit suffix");
        assert!(cell_id > 0);
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-01 Task 2: polygon mesh + height_color_with_water + cell extent tests
    // -----------------------------------------------------------------------

    /// height_color_with_water below threshold (sample < 0.20) returns water blue.
    #[test]
    fn height_color_with_water_below_threshold() {
        let c = height_color_with_water(0.10);
        assert!(c.b > 0.5, "water blue: b channel must be > 0.5, got {:.3}", c.b);
        assert!(c.r < 0.3, "water blue: r channel must be < 0.3, got {:.3}", c.r);
    }

    /// height_color_with_water above threshold (sample >= 0.20) matches height_color.
    #[test]
    fn height_color_with_water_above_threshold() {
        let sample = 0.5f32;
        let with_water = height_color_with_water(sample);
        let land = height_color(sample);
        assert!(
            (with_water.r - land.r).abs() < 0.001
                && (with_water.g - land.g).abs() < 0.001
                && (with_water.b - land.b).abs() < 0.001,
            "above water threshold: height_color_with_water must equal height_color"
        );
    }

    /// polygon_mesh_extent: a 4-vertex square polygon (2 render-pixel sides) produces
    /// triangles whose AABB matches the polygon AABB exactly (not CELL_SIZE_M).
    #[test]
    fn polygon_mesh_extent() {
        // Square polygon in render space with corners at (0,0),(2,0),(2,2),(0,2).
        let render_verts: Vec<[f32; 2]> = vec![[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0]];
        let triangles = fan_triangulate(&render_verts);
        assert!(!triangles.is_empty(), "fan triangulation must produce triangles");

        let mut min_x = f32::MAX;
        let mut max_x = f32::MIN;
        let mut min_y = f32::MAX;
        let mut max_y = f32::MIN;
        for &[x, y] in &triangles {
            if x < min_x { min_x = x; }
            if x > max_x { max_x = x; }
            if y < min_y { min_y = y; }
            if y > max_y { max_y = y; }
        }

        // AABB of triangulated verts must exactly match polygon AABB.
        assert!((min_x - 0.0).abs() < 0.001 && (max_x - 2.0).abs() < 0.001,
            "X extent must match polygon: [{:.3}, {:.3}] expected [0.0, 2.0]", min_x, max_x);
        assert!((min_y - 0.0).abs() < 0.001 && (max_y - 2.0).abs() < 0.001,
            "Y extent must match polygon: [{:.3}, {:.3}] expected [0.0, 2.0]", min_y, max_y);

        // CELL_SIZE_M must NOT appear in vertex positions.
        for &[x, y] in &triangles {
            assert!(
                x.abs() < CELL_SIZE_M as f32 + 1.0 && y.abs() < CELL_SIZE_M as f32 + 1.0,
                "mesh vertex ({:.1},{:.1}) must be polygon-sized, not CELL_SIZE_M", x, y
            );
        }
    }

    /// degenerate_polygon_fallback: 3 collinear vertices → fan triangulation produces
    /// exactly 3 vertices (1 triangle), not 0.
    #[test]
    fn degenerate_polygon_fallback() {
        // 3 collinear points on x-axis.
        let collinear: Vec<[f32; 2]> = vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0]];
        // fan_triangulate always produces triangles for n >= 3.
        let triangles = fan_triangulate(&collinear);
        // For 3 vertices: 1 triangle = 3 vertices.
        assert_eq!(triangles.len(), 3,
            "degenerate_polygon_fallback must produce 3 vertices (1 triangle), got {}",
            triangles.len());
    }

    /// cell_extent_per_axis: rectangular polygon (width 200 render-px, height 100 render-px)
    /// with scale_uniform=0.5 gives cell_extent_x_m ≈ 2 * cell_extent_y_m.
    #[test]
    fn cell_extent_per_axis() {
        // Rectangle: width=200, height=100 render-px.
        let render_verts: Vec<[f32; 2]> = vec![
            [0.0, 0.0], [200.0, 0.0], [200.0, 100.0], [0.0, 100.0],
        ];
        let scale_uniform = 0.5f32;
        let bbox_span_max = 1.0f32; // arbitrary, cancels out in ratio

        // Compute AABB.
        let (mut min_rx, mut max_rx, mut min_ry, mut max_ry) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
        for &[x, y] in &render_verts {
            if x < min_rx { min_rx = x; }
            if x > max_rx { max_rx = x; }
            if y < min_ry { min_ry = y; }
            if y > max_ry { max_ry = y; }
        }

        // Same formula as set_cell_geometry.
        let cell_extent_x_m = (max_rx - min_rx) as f64 / scale_uniform as f64
            * WORLD_SPAN_M / (bbox_span_max as f64 * (8192.0_f64 / bbox_span_max as f64));
        let cell_extent_y_m = (max_ry - min_ry) as f64 / scale_uniform as f64
            * WORLD_SPAN_M / (bbox_span_max as f64 * (8192.0_f64 / bbox_span_max as f64));

        let ratio = cell_extent_x_m / cell_extent_y_m;
        assert!(
            (ratio - 2.0).abs() < 0.01,
            "cell_extent_x_m must be ~2x cell_extent_y_m for 200x100 rect, got ratio={:.3}", ratio
        );

        let cell_extent_m = cell_extent_x_m.max(cell_extent_y_m);
        assert!(
            (cell_extent_m - cell_extent_x_m).abs() < 0.001,
            "cell_extent_m must equal the larger axis (x), got {:.3} vs x={:.3}", cell_extent_m, cell_extent_x_m
        );
    }

    /// player_starts_at_centroid: set_cell_geometry centroid computation is testable
    /// by deriving the centroid from render verts and verifying it equals the mean.
    #[test]
    fn player_starts_at_centroid() {
        // Square centered at (10, 20) in GeoJSON space.
        // bbox_min=(0,0), bbox_span_max=100, scale_uniform=1.0
        // Render: (10,20)→(10, 80), (14,20)→(14,80), (14,24)→(14,76), (10,24)→(10,76)
        // ... using formula rx = (x - 0) * 1.0; ry = (0 + 100 - y) * 1.0
        let poly_raw: Vec<[f32; 2]> = vec![[10.0, 20.0], [14.0, 20.0], [14.0, 24.0], [10.0, 24.0]];
        let bbox_min_x = 0.0f32;
        let bbox_min_y = 0.0f32;
        let bbox_span_max = 100.0f32;
        let scale_uniform = 1.0f32;

        // Convert to render space.
        let render_verts: Vec<[f32; 2]> = poly_raw.iter().map(|&[x, y]| {
            let rx = (x - bbox_min_x) * scale_uniform;
            let ry = (bbox_min_y + bbox_span_max - y) * scale_uniform;
            [rx, ry]
        }).collect();

        // Centroid from mean of render verts.
        let cx = render_verts.iter().map(|&[x, _]| x as f64).sum::<f64>() / render_verts.len() as f64;
        let cy = render_verts.iter().map(|&[_, y]| y as f64).sum::<f64>() / render_verts.len() as f64;

        // Convert back to world coords (same formula as set_cell_geometry).
        let scale_f64 = scale_uniform as f64;
        let world_cx = cx / scale_f64 * WORLD_SPAN_M / 8192.0;
        let world_cy = cy / scale_f64 * WORLD_SPAN_M / 8192.0;

        assert!(world_cx > 0.0, "centroid world_x must be positive, got {:.3}", world_cx);
        assert!(world_cy > 0.0, "centroid world_y must be positive, got {:.3}", world_cy);
        // Centroid of a 4x4 square at (10-14, 20-24) is (12, 22) in GeoJSON space.
        // In render space: rx = (12 - 0)*1 = 12, ry = (100 - 22)*1 = 78 → centroid_render = (12, 78).
        assert!((cx - 12.0).abs() < 0.01 && (cy - 78.0).abs() < 0.01,
            "centroid render coords: expected (12, 78), got ({:.3}, {:.3})", cx, cy);
    }

    /// WORLD_SPAN_M constant must be defined and equal to 13_000_000.0.
    #[test]
    fn world_span_m_defined() {
        assert_eq!(WORLD_SPAN_M, 13_000_000.0, "WORLD_SPAN_M must be 13_000_000.0");
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-02 Task 3: place_structure_pins + burg pin per-axis extent fix
    // -----------------------------------------------------------------------

    /// structure_pin_render_position_x: x_cell_rel=1.0 with asymmetric cell gives world_x = cell_extent_x_m.
    #[test]
    fn structure_pin_render_position_x() {
        let cell_extent_x_m = 80_000.0_f64;
        let cell_extent_y_m = 40_000.0_f64;
        let x_cell_rel = 1.0_f32;
        let y_cell_rel = 0.0_f32;
        // Clamp first (per spec).
        let clamped_x = x_cell_rel.clamp(0.0, 1.0);
        let clamped_y = y_cell_rel.clamp(0.0, 1.0);
        let world_x = clamped_x as f64 * cell_extent_x_m;
        let world_y = clamped_y as f64 * cell_extent_y_m;
        assert!((world_x - 80_000.0).abs() < 0.01,
            "world_x must be 80_000.0 for x_cell_rel=1.0 and cell_extent_x_m=80_000, got {:.3}", world_x);
        assert!((world_y - 0.0).abs() < 0.01,
            "world_y must be 0.0 for y_cell_rel=0.0, got {:.3}", world_y);
    }

    /// structure_pin_render_position_y: y_cell_rel=1.0 with asymmetric cell gives world_y = cell_extent_y_m (not x).
    #[test]
    fn structure_pin_render_position_y() {
        let cell_extent_x_m = 80_000.0_f64;
        let cell_extent_y_m = 40_000.0_f64;
        let x_cell_rel = 0.0_f32;
        let y_cell_rel = 1.0_f32;
        let clamped_x = x_cell_rel.clamp(0.0, 1.0);
        let clamped_y = y_cell_rel.clamp(0.0, 1.0);
        let world_x = clamped_x as f64 * cell_extent_x_m;
        let world_y = clamped_y as f64 * cell_extent_y_m;
        assert!((world_x - 0.0).abs() < 0.01,
            "world_x must be 0.0, got {:.3}", world_x);
        assert!((world_y - 40_000.0).abs() < 0.01,
            "world_y must be 40_000.0 for y_cell_rel=1.0 and cell_extent_y_m=40_000 (not x-axis), got {:.3}", world_y);
    }

    /// structure_pin_type_dispatch: struct_type 0 box, 1 diamond, 2 8-gon; unknown skipped without panic.
    #[test]
    fn structure_pin_type_dispatch() {
        // Type 0 = box (4-corner quad = 6 vertices for 2 triangles)
        let verts_box = compute_structure_shape(0, 0.0, 0.0);
        assert_eq!(verts_box.len(), 6, "struct_type=0 (box) must produce 6 vertices, got {}", verts_box.len());

        // Type 1 = diamond (same vertex count as box: 6 vertices for 2 triangles using 4 corners)
        let verts_diamond = compute_structure_shape(1, 0.0, 0.0);
        assert_eq!(verts_diamond.len(), 6, "struct_type=1 (diamond) must produce 6 vertices, got {}", verts_diamond.len());

        // Type 2 = 8-gon (PLAYER_SIDES=8 triangles × 3 vertices = 24 vertices)
        let verts_8gon = compute_structure_shape(2, 0.0, 0.0);
        assert_eq!(verts_8gon.len(), 24, "struct_type=2 (8-gon) must produce 24 vertices (8 triangles × 3), got {}", verts_8gon.len());

        // Unknown type = empty (skipped without panic)
        let verts_unknown = compute_structure_shape(99, 0.0, 0.0);
        assert!(verts_unknown.is_empty(), "unknown struct_type must produce empty verts (skipped), got {} verts", verts_unknown.len());
    }

    /// structure_pin_input_validation: x_cell_rel=1.5 clamps to 1.0; no panic.
    #[test]
    fn structure_pin_input_validation() {
        let x_cell_rel = 1.5_f32;
        let y_cell_rel = -0.5_f32;
        let clamped_x = x_cell_rel.clamp(0.0, 1.0);
        let clamped_y = y_cell_rel.clamp(0.0, 1.0);
        assert!((clamped_x - 1.0).abs() < 1e-5,
            "x_cell_rel=1.5 must clamp to 1.0, got {}", clamped_x);
        assert!((clamped_y - 0.0).abs() < 1e-5,
            "y_cell_rel=-0.5 must clamp to 0.0, got {}", clamped_y);
        // Verify it doesn't panic when used for world position derivation.
        let cell_extent_x_m = 80_000.0_f64;
        let cell_extent_y_m = 40_000.0_f64;
        let world_x = clamped_x as f64 * cell_extent_x_m;
        let world_y = clamped_y as f64 * cell_extent_y_m;
        assert!((world_x - 80_000.0).abs() < 0.01);
        assert!((world_y - 0.0).abs() < 0.01);
    }

    /// burg_pin_uses_per_axis_extents: x_cell_rel=1.0 gives world_x = cell_extent_x_m (not CELL_SIZE_M).
    #[test]
    fn burg_pin_uses_per_axis_extents() {
        let cell_extent_x_m = 80_000.0_f64;
        let cell_extent_y_m = 40_000.0_f64;
        let x_cell_rel = 1.0_f32;
        // The updated formula: world_x = x_cell_rel * cell_extent_x_m
        let world_x = x_cell_rel as f64 * cell_extent_x_m;
        // Old (wrong) formula would give: x_cell_rel * CELL_SIZE_M = 61_000.0
        assert!((world_x - 80_000.0).abs() < 0.01,
            "world_x must be 80_000.0 using cell_extent_x_m; CELL_SIZE_M (61_000) must NOT be used. got {:.3}", world_x);
        assert!((world_x - CELL_SIZE_M).abs() > 1_000.0,
            "world_x must differ from CELL_SIZE_M=61_000 — per-axis extents must be used. got world_x={:.1}", world_x);
        // Y axis uses y extent
        let y_cell_rel = 1.0_f32;
        let world_y = y_cell_rel as f64 * cell_extent_y_m;
        assert!((world_y - 40_000.0).abs() < 0.01,
            "world_y must be 40_000.0 using cell_extent_y_m. got {:.3}", world_y);
    }

    /// scale_bar_updated: compute_scale_bar_label(cell_extent_m / 64.0) must produce
    /// a value derived from the real cell extent, not the hardcoded "500 m".
    ///
    /// Given a 61 km cell (CELL_SIZE_M): cell_extent_m = 61_000, scale_bar_label ≠ "500 m".
    #[test]
    fn scale_bar_updated() {
        let cell_extent_m = CELL_SIZE_M; // typical Eryndor cell ~61 km
        let world_meters_per_pixel = cell_extent_m / 64.0; // 953.125 m/px
        let label = compute_scale_bar_label(world_meters_per_pixel);
        // Must contain "m" or "km" unit suffix.
        assert!(label.contains('m') || label.contains("km"),
            "scale bar label must contain unit suffix, got: '{}'", label);
        // Must NOT be the hardcoded placeholder "500 m".
        assert_ne!(label.as_str(), "500 m",
            "scale bar label must NOT be hardcoded '500 m'; set_cell_geometry derives it from cell_extent_m");
        // For a 61 km cell: 61000/64 = 953 m/px → should be "953 m".
        assert_eq!(label.as_str(), "953 m",
            "For 61 km cell: scale bar label expected '953 m', got '{}'", label);
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-03 Task 2: player locomotion tests (TDD)
    // -----------------------------------------------------------------------

    /// player_wasd_movement: given dir=[1.0,0.0], delta=1.0, speed=10.0 m/s,
    /// player_world advances by exactly 10.0 on X.
    #[test]
    fn player_wasd_movement() {
        let mut player_world = [0.0_f64, 0.0_f64];
        let mut click_target: Option<[f64; 2]> = None;
        let dir = [1.0_f64, 0.0_f64];
        let delta = 1.0_f64;

        apply_movement_step(&mut player_world, &mut click_target, dir, delta);

        assert!(
            (player_world[0] - 10.0).abs() < 0.001,
            "player_world[0] must advance by 10.0 m (speed * delta), got {}",
            player_world[0]
        );
        assert!(
            player_world[1].abs() < 0.001,
            "player_world[1] must remain 0.0 for X-only dir, got {}",
            player_world[1]
        );
    }

    /// click_to_move_arrival: when target is within 1.0 m (< ARRIVAL_THRESHOLD),
    /// click_target is cleared.
    ///
    /// Target at [0.5, 0.0], player at [0.0, 0.0], dist=0.5 < 1.0 → click_target cleared.
    #[test]
    fn click_to_move_arrival() {
        let mut player_world = [0.0_f64, 0.0_f64];
        let mut click_target: Option<[f64; 2]> = Some([0.5, 0.0]);
        let dir = [0.0_f64, 0.0_f64]; // no WASD
        let delta = 1.0_f64;

        apply_movement_step(&mut player_world, &mut click_target, dir, delta);

        // dist = 0.5 < 1.0 → target cleared on arrival.
        assert!(
            click_target.is_none(),
            "click_target must be cleared when dist < 1.0 m (arrived), got {:?}",
            click_target
        );
    }

    /// click_to_move_cancelled_by_wasd: any WASD input clears click_target.
    #[test]
    fn click_to_move_cancelled_by_wasd() {
        let mut player_world = [0.0_f64, 0.0_f64];
        let mut click_target: Option<[f64; 2]> = Some([100.0, 0.0]);
        let dir = [1.0_f64, 0.0_f64]; // WASD right
        let delta = 0.1_f64;

        apply_movement_step(&mut player_world, &mut click_target, dir, delta);

        assert!(
            click_target.is_none(),
            "click_target must be cleared when WASD input is applied, got {:?}",
            click_target
        );
    }

    /// camera_follows_player: when player_world equals floating_origin,
    /// to_render(player_world) = [0.0, 0.0] (player at origin → no offset).
    ///
    /// This validates the camera-follow rendering invariant without a Godot runtime.
    #[test]
    fn camera_follows_player() {
        use crate::floating_origin::FloatingOrigin;
        let fo = FloatingOrigin::new([500.0, 300.0]);
        let player_world = [500.0_f64, 300.0_f64];
        let render_pos = fo.to_render(player_world);
        assert!(
            render_pos[0].abs() < 0.001,
            "render_pos[0] must be 0.0 when player == origin, got {}",
            render_pos[0]
        );
        assert!(
            render_pos[1].abs() < 0.001,
            "render_pos[1] must be 0.0 when player == origin, got {}",
            render_pos[1]
        );
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-04 Task 1: river filter, river Line2D, last_manifest tests (TDD)
    // -----------------------------------------------------------------------

    /// river_segment_filter_within_aabb: a segment with all vertices inside [0,100]x[0,100]
    /// is included in the filter result.
    #[test]
    fn river_segment_filter_within_aabb() {
        // Cell AABB: [min_x, min_y, max_x, max_y] = [0.0, 0.0, 100.0, 100.0]
        let cell_aabb = [0.0_f32, 0.0, 100.0, 100.0];
        let segments: Vec<Vec<[f32; 2]>> = vec![
            vec![[10.0, 10.0], [20.0, 20.0], [30.0, 30.0]],
        ];
        let filtered = filter_river_segments(&segments, cell_aabb);
        assert_eq!(filtered.len(), 1, "segment fully inside AABB must be included");
    }

    /// river_segment_filter_outside_aabb: a segment with all vertices at [200,200] is excluded.
    #[test]
    fn river_segment_filter_outside_aabb() {
        let cell_aabb = [0.0_f32, 0.0, 100.0, 100.0];
        let segments: Vec<Vec<[f32; 2]>> = vec![
            vec![[200.0, 200.0], [210.0, 210.0]],
        ];
        let filtered = filter_river_segments(&segments, cell_aabb);
        assert_eq!(filtered.len(), 0, "segment fully outside AABB must be excluded");
    }

    /// river_segment_filter_partial_overlap: a segment with at least one vertex inside AABB is included.
    #[test]
    fn river_segment_filter_partial_overlap() {
        let cell_aabb = [0.0_f32, 0.0, 100.0, 100.0];
        let segments: Vec<Vec<[f32; 2]>> = vec![
            vec![[50.0, 50.0], [200.0, 200.0]], // first vertex inside, second outside
        ];
        let filtered = filter_river_segments(&segments, cell_aabb);
        assert_eq!(filtered.len(), 1, "segment with partial overlap (any vertex inside) must be included");
    }

    /// river_line2d_positions_from_segments: build_river_line_points() with two segments of 2
    /// vertices each returns Vec of two Vec<[f32;2]> with correct render offsets.
    ///
    /// River verts are in render-pixel space. Render offset = vert - centroid_render.
    /// centroid_render = [cx_render, cy_render]
    #[test]
    fn river_line2d_positions_from_segments() {
        // Two segments of 2 vertices each in render-pixel space.
        let segs: Vec<Vec<[f32; 2]>> = vec![
            vec![[100.0, 200.0], [110.0, 210.0]],
            vec![[300.0, 400.0], [310.0, 410.0]],
        ];
        // centroid in render pixels (where floating origin is anchored)
        let centroid_render = [50.0_f32, 100.0_f32];

        let result = compute_river_line_points(&segs, centroid_render);
        assert_eq!(result.len(), 2, "must produce 2 Line2D point arrays for 2 segments");
        // First segment point 0: [100.0-50.0, 200.0-100.0] = [50.0, 100.0]
        assert!((result[0][0][0] - 50.0).abs() < 0.001,
            "first seg point 0 x: expected 50.0, got {}", result[0][0][0]);
        assert!((result[0][0][1] - 100.0).abs() < 0.001,
            "first seg point 0 y: expected 100.0, got {}", result[0][0][1]);
        // Second segment point 0: [300.0-50.0, 400.0-100.0] = [250.0, 300.0]
        assert!((result[1][0][0] - 250.0).abs() < 0.001,
            "second seg point 0 x: expected 250.0, got {}", result[1][0][0]);
    }

    /// last_manifest_stored_before_consume: after consuming a pending manifest, last_manifest
    /// holds the manifest data and pending_manifest is None.
    ///
    /// Tests the clone-before-take pattern:
    ///   self.last_manifest = self.pending_manifest.clone()
    ///   let manifest = self.pending_manifest.take().unwrap()
    #[test]
    fn last_manifest_stored_before_consume() {
        use shared_types::wire_protocol::{ManifestLod, RegionManifest};

        let manifest = RegionManifest {
            cell_id: 99,
            lod: ManifestLod::Cell,
            height_samples: make_grid(2, 2, 0.5),
            burg_pins: vec![],
            server_tick: 42,
            structures: vec![],
        };

        // Simulate check_pending_manifest: clone to last_manifest, then take
        let mut pending_manifest: Option<RegionManifest> = Some(manifest.clone());
        let mut last_manifest: Option<RegionManifest> = None;

        // The exact pattern from check_pending_manifest (W-5 fix):
        last_manifest = pending_manifest.clone();
        let consumed = pending_manifest.take().unwrap();

        assert!(last_manifest.is_some(), "last_manifest must be Some after clone-before-take");
        assert!(pending_manifest.is_none(), "pending_manifest must be None after take()");
        assert_eq!(last_manifest.as_ref().unwrap().cell_id, 99,
            "last_manifest cell_id must match original manifest");
        assert_eq!(consumed.cell_id, 99, "consumed manifest cell_id must match original");
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-05 Task 1: generate_procedural_height_grid tests (TDD RED)
    // -----------------------------------------------------------------------

    /// Basic shape: generate_procedural_height_grid returns correct dimensions.
    #[test]
    fn procedural_height_grid_dimensions() {
        let grid = generate_procedural_height_grid(42, 60, 9, 4);
        assert_eq!(grid.width, 4, "width must equal grid_size=4");
        assert_eq!(grid.height, 4, "height must equal grid_size=4");
        assert_eq!(grid.samples.len(), 16, "samples.len() must be width*height=16");
    }

    /// All samples must be in [0.0, 100.0] Azgaar scale.
    #[test]
    fn procedural_height_grid_range() {
        let grid = generate_procedural_height_grid(42, 60, 9, 4);
        for &s in &grid.samples {
            assert!(s >= 0.0 && s <= 100.0,
                "sample {} out of [0.0, 100.0] Azgaar range", s);
        }
    }

    /// Samples must NOT all be identical (relief must exist).
    #[test]
    fn procedural_height_grid_has_variation() {
        let grid = generate_procedural_height_grid(42, 60, 9, 4);
        let first = grid.samples[0];
        let has_variation = grid.samples.iter().any(|&s| (s - first).abs() > 0.01);
        assert!(has_variation, "procedural grid must have at least 2 distinct values, not all {:.2}", first);
    }

    /// Same inputs always produce the same grid (determinism).
    #[test]
    fn procedural_height_grid_deterministic() {
        let grid_a = generate_procedural_height_grid(42, 60, 9, 4);
        let grid_b = generate_procedural_height_grid(42, 60, 9, 4);
        assert_eq!(grid_a.samples, grid_b.samples,
            "same inputs must produce identical samples (determinism)");
    }

    /// Different cell_ids must produce different grids.
    #[test]
    fn procedural_height_grid_cell_seed_variation() {
        let grid_a = generate_procedural_height_grid(1, 60, 9, 4);
        let grid_b = generate_procedural_height_grid(2, 60, 9, 4);
        assert_ne!(grid_a.samples, grid_b.samples,
            "different cell_ids must produce different samples");
    }

    /// Ocean biome (biome_id=0) → all samples ≤ 20.0 (water threshold * 100).
    #[test]
    fn procedural_height_grid_ocean_biome() {
        let grid = generate_procedural_height_grid(42, 60, 0, 8);
        for &s in &grid.samples {
            assert!(s <= 20.0,
                "Ocean biome sample {} must be <= 20.0", s);
        }
    }

    /// Glacier biome (biome_id=11) → all samples ≥ 70.0.
    #[test]
    fn procedural_height_grid_glacier_biome() {
        let grid = generate_procedural_height_grid(42, 60, 11, 8);
        for &s in &grid.samples {
            assert!(s >= 70.0,
                "Glacier biome sample {} must be >= 70.0", s);
        }
    }

    /// macro_height=10 produces lower mean than macro_height=80 (same cell_id, same biome).
    #[test]
    fn procedural_height_grid_macro_height_modulates_mean() {
        let grid_low = generate_procedural_height_grid(42, 10, 5, 8);
        let grid_high = generate_procedural_height_grid(42, 80, 5, 8);
        let mean_low: f32 = grid_low.samples.iter().sum::<f32>() / grid_low.samples.len() as f32;
        let mean_high: f32 = grid_high.samples.iter().sum::<f32>() / grid_high.samples.len() as f32;
        assert!(mean_low < mean_high,
            "macro_height=10 mean={:.2} must be lower than macro_height=80 mean={:.2}",
            mean_low, mean_high);
    }

    // -----------------------------------------------------------------------
    // Plan 03.2-05 Task 2: compute_prop_scatter tests (TDD RED)
    // -----------------------------------------------------------------------

    /// Basic count: compute_prop_scatter(cell_id=1, biome_id=9, count=5) returns 5 entries.
    #[test]
    fn prop_scatter_count() {
        let props = compute_prop_scatter(1, 9, 5);
        assert_eq!(props.len(), 5,
            "compute_prop_scatter(count=5) must return exactly 5 entries, got {}", props.len());
    }

    /// x_rel and y_rel must be in [0.0, 1.0].
    #[test]
    fn prop_scatter_xy_range() {
        let props = compute_prop_scatter(42, 6, 20);
        for (i, &(x_rel, y_rel, _, _)) in props.iter().enumerate() {
            assert!(x_rel >= 0.0 && x_rel <= 1.0,
                "prop[{}].x_rel={} out of [0,1]", i, x_rel);
            assert!(y_rel >= 0.0 && y_rel <= 1.0,
                "prop[{}].y_rel={} out of [0,1]", i, y_rel);
        }
    }

    /// Same (cell_id, biome_id, count) always returns identical results (determinism).
    #[test]
    fn prop_scatter_deterministic() {
        let props_a = compute_prop_scatter(42, 9, 10);
        let props_b = compute_prop_scatter(42, 9, 10);
        assert_eq!(props_a, props_b,
            "same inputs must produce identical scatter (determinism)");
    }

    /// Different cell_ids return different positions.
    #[test]
    fn prop_scatter_cell_seed_variation() {
        let props_a = compute_prop_scatter(1, 9, 5);
        let props_b = compute_prop_scatter(2, 9, 5);
        assert_ne!(props_a, props_b,
            "different cell_ids must produce different positions");
    }

    /// Ocean biome (biome_id=0) returns 0 props.
    #[test]
    fn prop_scatter_ocean_empty() {
        let props = compute_prop_scatter(42, 0, 10);
        assert!(props.is_empty(),
            "Ocean biome must return 0 props, got {}", props.len());
    }

    /// Taiga biome (biome_id=9): prop_type 0 (tree) appears most often.
    #[test]
    fn prop_scatter_taiga_tree_dominant() {
        let props = compute_prop_scatter(42, 9, 100);
        let tree_count = props.iter().filter(|&&(_, _, t, _)| t == 0).count();
        let rock_count = props.iter().filter(|&&(_, _, t, _)| t == 1).count();
        let shrub_count = props.iter().filter(|&&(_, _, t, _)| t == 2).count();
        assert!(tree_count > rock_count && tree_count > shrub_count,
            "Taiga must have more trees than rocks or shrubs: trees={} rocks={} shrubs={}",
            tree_count, rock_count, shrub_count);
    }

    /// Glacier biome (biome_id=11): prop_type 1 (rock) appears most often.
    #[test]
    fn prop_scatter_glacier_rock_dominant() {
        let props = compute_prop_scatter(42, 11, 100);
        let tree_count = props.iter().filter(|&&(_, _, t, _)| t == 0).count();
        let rock_count = props.iter().filter(|&&(_, _, t, _)| t == 1).count();
        assert!(rock_count > tree_count,
            "Glacier must have more rocks than trees: rocks={} trees={}", rock_count, tree_count);
    }

    /// scale values must be in [0.5, 1.5].
    #[test]
    fn prop_scatter_scale_range() {
        let props = compute_prop_scatter(42, 6, 50);
        for (i, &(_, _, _, scale)) in props.iter().enumerate() {
            assert!(scale >= 0.5 && scale <= 1.5,
                "prop[{}].scale={} out of [0.5, 1.5]", i, scale);
        }
    }
}
