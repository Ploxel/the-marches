// f32 centroid export for client rendering — not used in simulation paths
#![allow(clippy::float_arithmetic)]

//! Cell geometry export for the client rendering pipeline.
//!
//! Exports a binary `cells.bin` file at server startup that the Godot client
//! loads to build the static cell mesh and centroid lookup table.
//!
//! Also exports `burgs.bin` — a postcard-serialized `Vec<BurgExport>` used by the
//! client to render burg pins ONLY on real burg cells (GAP-3a).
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

/// A single burg location exported for client burg-pin rendering (GAP-3a).
///
/// Coordinates are in the same [0,1] normalized space as `CellExport.centroid_x`/`centroid_y`
/// (derived from `ParsedBurg.x_rel`/`y_rel` = pixel_x / graph_width, pixel_y / graph_height).
///
/// The client applies the same WORLD_SCALE transform used for centroid rendering to map
/// these [0,1] values into render-space pixel positions.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct BurgExport {
    /// Azgaar burg index (primary key).
    pub burg_id: u32,
    /// The Voronoi cell this burg occupies.
    pub cell_id: u32,
    /// Normalized x coordinate in [0,1] space (= pixel_x / graph_width).
    pub x: f32,
    /// Normalized y coordinate in [0,1] space (= pixel_y / graph_height).
    pub y: f32,
    /// Burg name from Azgaar.
    pub name: String,
}

/// Export all burg locations to a binary `burgs.bin` file (GAP-3a).
///
/// Writes a postcard-serialized `Vec<BurgExport>` to `output_path`.
/// Called once at server startup after `parse_full_json`.
///
/// Non-fatal on failure: logs a warning and returns Ok(()) so the server continues.
///
/// # Arguments
///
/// * `burgs` - Parsed burgs from `parse_full_json` (excludes sentinel burg 0).
/// * `output_path` - Destination path for the binary file (e.g., "burgs.bin").
pub fn export_burgs_bin(
    burgs: &[crate::import::azgaar_json::ParsedBurg],
    output_path: &Path,
) -> anyhow::Result<()> {
    // Filter out sentinel burg 0 (burg_index == 0 is "no burg" in Azgaar).
    let exports: Vec<BurgExport> = burgs
        .iter()
        .filter(|b| b.burg_index > 0)
        .map(|b| BurgExport {
            burg_id: b.burg_index,
            cell_id: b.cell_index,
            x: b.x_rel as f32,
            y: b.y_rel as f32,
            name: b.name.clone(),
        })
        .collect();

    let encoded = postcard::to_allocvec(&exports)
        .map_err(|e| anyhow::anyhow!("Failed to serialize burgs: {}", e))?;

    std::fs::write(output_path, &encoded)
        .map_err(|e| anyhow::anyhow!("Failed to write burgs.bin to {:?}: {}", output_path, e))?;

    tracing::info!(
        path = %output_path.display(),
        burg_count = exports.len(),
        bytes = encoded.len(),
        "burgs.bin exported"
    );

    Ok(())
}

#[cfg(test)]
mod burgs_tests {
    use super::*;
    use crate::import::azgaar_json::ParsedBurg;

    fn make_burg(id: u32, cell: u32, x: f64, y: f64, name: &str) -> ParsedBurg {
        ParsedBurg {
            burg_index: id,
            cell_index: cell,
            x_rel: x,
            y_rel: y,
            state: 1,
            culture: 0,
            name: name.to_string(),
            capital: id == 1,
            population: 1000 * id,
            burg_type: "Generic".to_string(),
        }
    }

    /// Test: export_burgs_bin round-trips through postcard to Vec<BurgExport>.
    #[test]
    fn test_burgs_bin_roundtrip() {
        let burgs = vec![
            make_burg(1, 42, 0.25, 0.75, "Aldenmoor"),
            make_burg(2, 100, 0.50, 0.50, "Brestwick"),
        ];
        let tmp_dir = std::env::temp_dir();
        let output = tmp_dir.join("test_burgs.bin");

        export_burgs_bin(&burgs, &output).expect("export_burgs_bin should succeed");

        let bytes = std::fs::read(&output).expect("should read output file");
        let decoded: Vec<BurgExport> = postcard::from_bytes(&bytes).expect("should decode postcard");

        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0].burg_id, 1);
        assert_eq!(decoded[0].cell_id, 42);
        assert_eq!(decoded[0].name, "Aldenmoor");
        assert!((decoded[0].x - 0.25_f32).abs() < 1e-5, "x coordinate mismatch");
        assert!((decoded[0].y - 0.75_f32).abs() < 1e-5, "y coordinate mismatch");
        assert_eq!(decoded[1].burg_id, 2);
        assert_eq!(decoded[1].name, "Brestwick");

        let _ = std::fs::remove_file(output);
    }

    /// Test: sentinel burg 0 is excluded from export.
    #[test]
    fn test_burgs_bin_excludes_sentinel() {
        let burgs = vec![
            make_burg(0, 0, 0.0, 0.0, "sentinel"), // should be filtered
            make_burg(1, 10, 0.1, 0.2, "Realburg"),
        ];
        let tmp_dir = std::env::temp_dir();
        let output = tmp_dir.join("test_burgs_sentinel.bin");

        export_burgs_bin(&burgs, &output).expect("export should succeed");

        let bytes = std::fs::read(&output).expect("read");
        let decoded: Vec<BurgExport> = postcard::from_bytes(&bytes).expect("decode");

        assert_eq!(decoded.len(), 1, "sentinel burg 0 should be excluded");
        assert_eq!(decoded[0].burg_id, 1);

        let _ = std::fs::remove_file(output);
    }
}
