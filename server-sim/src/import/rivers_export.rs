// f32 coordinate export for client rendering — not used in simulation paths
#![allow(clippy::float_arithmetic)]

//! Rivers and routes geometry export for the client rendering pipeline.
//!
//! Exports `rivers.bin` and `routes.bin` at server startup alongside `cells.bin`.
//! Format: postcard-serialized `Vec<RiverExport>` / `Vec<RouteExport>`.
//!
//! # Coordinate space
//!
//! Same normalized [0,1] with Y-flip as cells.bin (CONTEXT.md constraint).
//! The Y-flip formula: `render_y = (bbox_max_y - source_y) * scale`
//! This is identical to `normalize_vert` in `client-gdext/src/macro_view.rs`.
//!
//! # D-09 / D-10 compliance
//!
//! - D-09: RiverExport.discharge is populated from the Azgaar "discharge" property.
//! - D-10: RouteExport carries route_type so the client can render roads/searoutes distinctly.

use std::path::Path;

/// World scale in pixels — matches macro_view.rs WORLD_SCALE constant.
const WORLD_SCALE: f64 = 8192.0;

/// A single river polyline for client rendering.
///
/// Vertices are in the same normalized render space as CellExport.polygon_vertices.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RiverExport {
    /// Azgaar river ID.
    pub river_id: u32,
    /// Discharge from Azgaar "discharge" property (D-09).
    /// Controls polyline width on the client. Falls back to 1.0 if absent.
    pub discharge: f32,
    /// Vertices in normalized render space with Y-flip applied server-side.
    pub vertices: Vec<[f32; 2]>,
}

/// Route type encoding from Azgaar "group" property.
///
/// - 0 = roads
/// - 1 = searoutes
/// - 2 = trails
/// - 3 = unknown/other
pub fn encode_route_type(group: &str) -> u8 {
    match group {
        "roads" => 0,
        "searoutes" => 1,
        "trails" => 2,
        _ => 3,
    }
}

/// A single route/road polyline for client rendering.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RouteExport {
    /// Azgaar route ID.
    pub route_id: u32,
    /// Encoded route type: 0=roads, 1=searoutes, 2=trails, 3=other.
    pub route_type: u8,
    /// Vertices in normalized render space with Y-flip applied server-side.
    pub vertices: Vec<[f32; 2]>,
}

/// Apply the Y-flip normalization transform used by macro_view.rs normalize_vert.
///
/// Converts geographic (lon/lat) coordinates to the render space used by cells.bin.
///
/// # Arguments
///
/// * `x`, `y` - Geographic (lon/lat) coordinates from GeoJSON.
/// * `bbox_min` - `[min_lon, min_lat]` bounding box minimum.
/// * `bbox_max_y` - Maximum latitude (`bbox_min[1] + bbox_span_max`).
/// * `scale` - `WORLD_SCALE / bbox_span_max` — the uniform scale factor.
#[inline]
fn normalize_point(x: f64, y: f64, bbox_min: [f64; 2], bbox_max_y: f64, scale: f64) -> [f32; 2] {
    let render_x = (x - bbox_min[0]) * scale;
    let render_y = (bbox_max_y - y) * scale; // Y-flip: GeoJSON lat↑, screen Y↓
    [render_x as f32, render_y as f32]
}

/// Export river geometry to a binary `rivers.bin` file.
///
/// Applies the same Y-flip normalization as `macro_view.rs normalize_vert` so
/// river vertices are in the same render space as cell polygon vertices.
///
/// # Arguments
///
/// * `rivers` - Parsed RiverFeature slice from `parse_rivers_geojson`.
/// * `bbox_min` - `[min_lon, min_lat]` world bounding box minimum.
/// * `bbox_span_max` - The uniform span denominator (max of lon-span and lat-span).
/// * `output_path` - Destination path for the binary file.
pub fn export_rivers_bin(
    rivers: &[crate::import::geojson::RiverFeature],
    bbox_min: [f64; 2],
    bbox_span_max: f64,
    output_path: &Path,
) -> anyhow::Result<()> {
    let scale = WORLD_SCALE / bbox_span_max;
    let bbox_max_y = bbox_min[1] + bbox_span_max;

    let exports: Vec<RiverExport> = rivers
        .iter()
        .map(|r| {
            let vertices: Vec<[f32; 2]> = r
                .points
                .iter()
                .map(|&[x, y]| normalize_point(x, y, bbox_min, bbox_max_y, scale))
                .collect();
            // D-09: discharge from Azgaar "discharge" property; falls back to 1.0 if absent.
            let discharge = r.discharge.unwrap_or(1.0);
            RiverExport {
                river_id: r.river_id,
                discharge,
                vertices,
            }
        })
        .collect();

    let encoded = postcard::to_allocvec(&exports)
        .map_err(|e| anyhow::anyhow!("Failed to serialize rivers: {}", e))?;

    std::fs::write(output_path, &encoded)
        .map_err(|e| anyhow::anyhow!("Failed to write rivers.bin to {:?}: {}", output_path, e))?;

    tracing::info!(
        path = %output_path.display(),
        count = exports.len(),
        bytes = encoded.len(),
        "rivers.bin exported"
    );

    Ok(())
}

/// Export route geometry to a binary `routes.bin` file.
///
/// # Arguments
///
/// * `routes` - Parsed RouteFeature slice from `parse_routes_geojson`.
/// * `bbox_min` - `[min_lon, min_lat]` world bounding box minimum.
/// * `bbox_span_max` - The uniform span denominator.
/// * `output_path` - Destination path for the binary file.
pub fn export_routes_bin(
    routes: &[crate::import::geojson::RouteFeature],
    bbox_min: [f64; 2],
    bbox_span_max: f64,
    output_path: &Path,
) -> anyhow::Result<()> {
    let scale = WORLD_SCALE / bbox_span_max;
    let bbox_max_y = bbox_min[1] + bbox_span_max;

    let exports: Vec<RouteExport> = routes
        .iter()
        .map(|r| {
            let vertices: Vec<[f32; 2]> = r
                .points
                .iter()
                .map(|&[x, y]| normalize_point(x, y, bbox_min, bbox_max_y, scale))
                .collect();
            RouteExport {
                route_id: r.route_id,
                route_type: encode_route_type(&r.route_type),
                vertices,
            }
        })
        .collect();

    let encoded = postcard::to_allocvec(&exports)
        .map_err(|e| anyhow::anyhow!("Failed to serialize routes: {}", e))?;

    std::fs::write(output_path, &encoded)
        .map_err(|e| anyhow::anyhow!("Failed to write routes.bin to {:?}: {}", output_path, e))?;

    tracing::info!(
        path = %output_path.display(),
        count = exports.len(),
        bytes = encoded.len(),
        "routes.bin exported"
    );

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::geojson::{RiverFeature, RouteFeature};

    /// Helper: create a synthetic RiverFeature with given discharge.
    fn make_river(id: u32, discharge: Option<f32>) -> RiverFeature {
        RiverFeature {
            river_id: id,
            river_name: None,
            river_type: "River".to_string(),
            discharge,
            points: vec![[50.0, 30.0], [51.0, 31.0]],
        }
    }

    /// Helper: create a synthetic RouteFeature.
    fn make_route(id: u32, route_type: &str) -> RouteFeature {
        RouteFeature {
            route_id: id,
            route_type: route_type.to_string(),
            points: vec![[10.0, 20.0], [15.0, 25.0]],
        }
    }

    /// Test 1: export_rivers_bin writes a file, and postcard::from_bytes round-trips to Vec<RiverExport>.
    #[test]
    fn test_rivers_bin_roundtrip() {
        let rivers = vec![make_river(1, Some(327.0)), make_river(2, Some(118.0))];
        let tmp_dir = std::env::temp_dir();
        let output = tmp_dir.join("test_rivers.bin");

        export_rivers_bin(&rivers, [0.0, 0.0], 100.0, &output)
            .expect("export_rivers_bin should succeed");

        let bytes = std::fs::read(&output).expect("should read output file");
        let decoded: Vec<RiverExport> =
            postcard::from_bytes(&bytes).expect("should decode postcard");

        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0].river_id, 1);
        assert_eq!(decoded[1].river_id, 2);

        let _ = std::fs::remove_file(output);
    }

    /// Test 2: discharge from RiverFeature.discharge=Some(5.3) produces RiverExport.discharge=5.3.
    #[test]
    fn test_discharge_from_geojson() {
        let rivers = vec![make_river(1, Some(5.3))];
        let tmp_dir = std::env::temp_dir();
        let output = tmp_dir.join("test_rivers_discharge.bin");

        export_rivers_bin(&rivers, [0.0, 0.0], 100.0, &output)
            .expect("export should succeed");

        let bytes = std::fs::read(&output).expect("read");
        let decoded: Vec<RiverExport> = postcard::from_bytes(&bytes).expect("decode");
        assert!(
            (decoded[0].discharge - 5.3_f32).abs() < 1e-4,
            "discharge should be 5.3, got {}",
            decoded[0].discharge
        );

        let _ = std::fs::remove_file(output);
    }

    /// Test 3: RiverFeature with no discharge falls back to 1.0.
    #[test]
    fn test_discharge_fallback_to_one() {
        let rivers = vec![make_river(1, None)];
        let tmp_dir = std::env::temp_dir();
        let output = tmp_dir.join("test_rivers_fallback.bin");

        export_rivers_bin(&rivers, [0.0, 0.0], 100.0, &output)
            .expect("export should succeed");

        let bytes = std::fs::read(&output).expect("read");
        let decoded: Vec<RiverExport> = postcard::from_bytes(&bytes).expect("decode");
        assert!(
            (decoded[0].discharge - 1.0_f32).abs() < 1e-6,
            "discharge should fall back to 1.0"
        );

        let _ = std::fs::remove_file(output);
    }

    /// Test 4: Y-flip normalization — point at (50.0, 30.0) in bbox [0,0,100,60] with
    /// bbox_span_max=100.0 produces render_y = (60.0 - 30.0) / 100.0 * 8192.0 = 2457.6
    #[test]
    fn test_normalize_y_flip() {
        // bbox_min=[0,0], bbox_span_max=100 → bbox_max_y=100
        // Point (50.0, 30.0): render_x=(50-0)/100*8192=4096.0, render_y=(100-30)/100*8192=5734.4
        let scale = WORLD_SCALE / 100.0;
        let bbox_max_y = 0.0 + 100.0; // bbox_min[1] + bbox_span_max
        let result = normalize_point(50.0, 30.0, [0.0, 0.0], bbox_max_y, scale);
        let expected_x = (50.0_f64 / 100.0 * WORLD_SCALE) as f32;
        let expected_y = ((100.0 - 30.0) / 100.0 * WORLD_SCALE) as f32;
        assert!(
            (result[0] - expected_x).abs() < 0.01,
            "render_x mismatch: {} vs {}",
            result[0],
            expected_x
        );
        assert!(
            (result[1] - expected_y).abs() < 0.01,
            "render_y mismatch (Y-flip): {} vs {}",
            result[1],
            expected_y
        );
    }

    /// Test 5: RouteExport with route_type 0 (roads) serializes and round-trips with route_id intact.
    #[test]
    fn test_routes_bin_roundtrip() {
        let routes = vec![make_route(0, "roads"), make_route(1, "searoutes")];
        let tmp_dir = std::env::temp_dir();
        let output = tmp_dir.join("test_routes.bin");

        export_routes_bin(&routes, [0.0, 0.0], 100.0, &output)
            .expect("export_routes_bin should succeed");

        let bytes = std::fs::read(&output).expect("read");
        let decoded: Vec<RouteExport> = postcard::from_bytes(&bytes).expect("decode");

        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0].route_id, 0);
        assert_eq!(decoded[0].route_type, 0, "roads should encode to 0");
        assert_eq!(decoded[1].route_id, 1);
        assert_eq!(decoded[1].route_type, 1, "searoutes should encode to 1");

        let _ = std::fs::remove_file(output);
    }
}
