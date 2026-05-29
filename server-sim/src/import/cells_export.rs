// f32 centroid export for client rendering — not used in simulation paths
#![allow(clippy::float_arithmetic)]

//! Cell geometry export for the client rendering pipeline.
//!
//! Exports a binary `cells.bin` file at server startup that the Godot client
//! loads to build the static cell mesh and centroid lookup table.
//!
//! # Format
//!
//! The file is a postcard-serialized `Vec<CellExport>`. Each entry contains:
//! - Cell ID (u32) — Azgaar cell index
//! - Centroid x/y (f32, normalized [0,1]) — for token placement
//! - Biome ID (u8) — indexes the client's biome palette
//! - Polygon vertices (Vec<[f32; 2]>) — for the static mesh build
//!
//! # Security (T-02-14)
//!
//! cells.bin contains only public world geometry (Azgaar data). No secrets.
//! A malformed file is handled gracefully by the client via postcard error → empty cell list.

use std::path::Path;

/// A single cell's geometry exported for client mesh building.
///
/// Uses f32 for all coordinate fields — client rendering only; not in simulation paths.
/// The float_arithmetic lint is suppressed at module level (comment at top of file).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CellExport {
    /// Azgaar cell index (primary key; matches server ECS CellId).
    pub cell_id: u32,
    /// Normalized centroid x coordinate in [0,1] space.
    pub centroid_x: f32,
    /// Normalized centroid y coordinate in [0,1] space.
    pub centroid_y: f32,
    /// Azgaar biome index (0–21) — used to index the client's biome palette.
    pub biome_id: u8,
    /// Polygon exterior ring vertices in **pixel/normalized** coordinates
    /// derived from the GeoJSON geographic vertices.
    ///
    /// NOTE: These are cast from the f64 geographic (lon/lat) coordinates in the
    /// GeoJSON cells file. The client uses them for the static mesh shape only —
    /// centroid_x/y is used for token placement.
    pub polygon_vertices: Vec<[f32; 2]>,
}

/// Export all cell geometry to a binary `cells.bin` file.
///
/// Reads from the GeoJSON cells file and the normalized cell centroids from the
/// parsed world, then writes a postcard-serialized `Vec<CellExport>` to `output_path`.
///
/// Called once at server startup after `parse_cells_geojson` and `parse_full_json`.
///
/// # Arguments
///
/// * `cells_geojson` - Parsed GeoJSON cell features (polygon vertices + biome IDs).
/// * `normalized_cells` - Normalized cell centroids from `parse_full_json` (x_rel, y_rel).
/// * `output_path` - Destination path for the binary file (e.g., "cells.bin").
pub fn export_cells_bin(
    cells_geojson: &[crate::import::geojson::CellFeature],
    normalized_cells: &[crate::import::azgaar_json::NormalizedCell],
    output_path: &Path,
) -> anyhow::Result<()> {
    // Build a fast lookup: cell_id → (centroid_x, centroid_y).
    // normalized_cells is indexed by cell_index. Use a Vec indexed by cell_id.
    let max_id = normalized_cells
        .iter()
        .map(|c| c.cell_index as usize)
        .max()
        .unwrap_or(0);

    let mut centroid_lookup: Vec<Option<(f32, f32)>> = vec![None; max_id + 1];
    for nc in normalized_cells {
        let idx = nc.cell_index as usize;
        if idx < centroid_lookup.len() {
            centroid_lookup[idx] = Some((nc.x_rel as f32, nc.y_rel as f32));
        }
    }

    let mut exports: Vec<CellExport> = Vec::with_capacity(cells_geojson.len());

    for cell in cells_geojson {
        let (centroid_x, centroid_y) = centroid_lookup
            .get(cell.cell_id as usize)
            .and_then(|opt| *opt)
            .unwrap_or((0.0, 0.0));

        let polygon_vertices: Vec<[f32; 2]> = cell
            .polygon_vertices
            .iter()
            .map(|&[x, y]| [x as f32, y as f32])
            .collect();

        exports.push(CellExport {
            cell_id: cell.cell_id,
            centroid_x,
            centroid_y,
            biome_id: cell.biome,
            polygon_vertices,
        });
    }

    let encoded = postcard::to_allocvec(&exports)
        .map_err(|e| anyhow::anyhow!("Failed to serialize cells: {}", e))?;

    std::fs::write(output_path, &encoded)
        .map_err(|e| anyhow::anyhow!("Failed to write cells.bin to {:?}: {}", output_path, e))?;

    tracing::info!(
        path = %output_path.display(),
        cell_count = exports.len(),
        bytes = encoded.len(),
        "cells.bin exported"
    );

    Ok(())
}
