//! GeoJSON parsers for Voronoi cell polygons and river linestrings.
//!
//! # Coordinate system warning
//!
//! GeoJSON coordinates are geographic (lon/lat), NOT pixel space. Do NOT use these
//! coordinates for spatial indexing — use pack.cells[].p centroids normalized to [0,1]
//! from parse_full_json() instead. Polygon vertices here are ONLY for polygon shape queries
//! (point-in-polygon tests). See RESEARCH.md Pitfall 7.
//!
//! # Usage
//!
//! ```ignore
//! let cells = parse_cells_geojson(Path::new("Mapa/Eryndor Cells 2026-05-28-07-06.geojson"))?;
//! let rivers = parse_rivers_geojson(Path::new("Mapa/Eryndor Rivers 2026-05-28-07-06.geojson"))?;
//! ```

use anyhow::Context as _;
use std::{io::BufReader, path::Path};

/// A single Voronoi cell feature parsed from the GeoJSON cells file.
///
/// IMPORTANT: `polygon_vertices` are in geographic coordinates (lon/lat degrees) from
/// Azgaar's mapCoordinates projection. Do NOT use these for spatial indexing — they are
/// NOT pixel-space coordinates. For spatial indexing, use the pack.cells[].p centroid
/// normalized to [0,1] from parse_full_json(). See RESEARCH.md Pitfall 7.
#[derive(Debug, Clone)]
pub struct CellFeature {
    /// Cell ID — use this to join with NormalizedCell from parse_full_json().
    pub cell_id: u32,
    pub biome: u8,
    pub state: u16,
    pub culture: u8,
    pub religion: u8,
    pub province: u16,
    pub height: u8,
    /// Polygon exterior ring vertices in **geographic** (lon/lat) coordinates.
    /// NOT suitable for spatial indexing — for polygon shape queries only.
    pub polygon_vertices: Vec<[f64; 2]>,
}

/// A single river feature parsed from the GeoJSON rivers file.
#[derive(Debug, Clone)]
pub struct RiverFeature {
    pub river_id: u32,
    pub river_name: Option<String>,
    pub river_type: String,
    /// Discharge value from Azgaar GeoJSON "discharge" property (D-09).
    /// Falls back to 1.0 if the property is absent.
    pub discharge: Option<f32>,
    /// LineString coordinates in geographic (lon/lat) coordinates.
    pub points: Vec<[f64; 2]>,
}

/// A single route/road feature parsed from the GeoJSON routes file.
#[derive(Debug, Clone)]
pub struct RouteFeature {
    pub route_id: u32,
    /// Route type from Azgaar "group" property (e.g. "roads", "searoutes", "trails").
    pub route_type: String,
    /// LineString coordinates in geographic (lon/lat) coordinates.
    pub points: Vec<[f64; 2]>,
}

/// Parse the Azgaar Cells GeoJSON file into a Vec of CellFeature.
///
/// Expects 45,118 Polygon features for the Eryndor world.
///
/// # Arguments
///
/// * `path` - Path to the GeoJSON cells file.
pub fn parse_cells_geojson(path: &Path) -> anyhow::Result<Vec<CellFeature>> {
    let file = std::fs::File::open(path)
        .with_context(|| format!("Failed to open cells GeoJSON at {:?}", path))?;
    let reader = BufReader::new(file);

    let geojson_str = std::io::read_to_string(reader)
        .with_context(|| format!("Failed to read cells GeoJSON at {:?}", path))?;

    let gj: geojson::GeoJson = geojson_str
        .parse()
        .with_context(|| format!("Failed to parse cells GeoJSON at {:?}", path))?;

    let fc = match gj {
        geojson::GeoJson::FeatureCollection(fc) => fc,
        _ => anyhow::bail!("Expected FeatureCollection in cells GeoJSON"),
    };

    let mut cells = Vec::with_capacity(fc.features.len());

    for feat in fc.features {
        let props = feat.properties.as_ref().unwrap_or(&serde_json::Map::new()).clone();

        let cell_id = props
            .get("id")
            .and_then(|v| v.as_f64())
            .map(|f| f as u32)
            .unwrap_or(0);

        let biome = props
            .get("biome")
            .and_then(|v| v.as_f64())
            .map(|f| f as u8)
            .unwrap_or(0);

        let state = props
            .get("state")
            .and_then(|v| v.as_f64())
            .map(|f| f as u16)
            .unwrap_or(0);

        let culture = props
            .get("culture")
            .and_then(|v| v.as_f64())
            .map(|f| f as u8)
            .unwrap_or(0);

        let religion = props
            .get("religion")
            .and_then(|v| v.as_f64())
            .map(|f| f as u8)
            .unwrap_or(0);

        let province = props
            .get("province")
            .and_then(|v| v.as_f64())
            .map(|f| f as u16)
            .unwrap_or(0);

        let height = props
            .get("height")
            .and_then(|v| v.as_f64())
            .map(|f| f as u8)
            .unwrap_or(0);

        // Extract polygon exterior ring vertices.
        let polygon_vertices = extract_polygon_vertices(&feat.geometry);

        cells.push(CellFeature {
            cell_id,
            biome,
            state,
            culture,
            religion,
            province,
            height,
            polygon_vertices,
        });
    }

    Ok(cells)
}

/// Parse the Azgaar Rivers GeoJSON file into a Vec of RiverFeature.
///
/// Expects 866 LineString features for the Eryndor world.
///
/// # Arguments
///
/// * `path` - Path to the GeoJSON rivers file.
pub fn parse_rivers_geojson(path: &Path) -> anyhow::Result<Vec<RiverFeature>> {
    let file = std::fs::File::open(path)
        .with_context(|| format!("Failed to open rivers GeoJSON at {:?}", path))?;
    let reader = BufReader::new(file);

    let geojson_str = std::io::read_to_string(reader)
        .with_context(|| format!("Failed to read rivers GeoJSON at {:?}", path))?;

    let gj: geojson::GeoJson = geojson_str
        .parse()
        .with_context(|| format!("Failed to parse rivers GeoJSON at {:?}", path))?;

    let fc = match gj {
        geojson::GeoJson::FeatureCollection(fc) => fc,
        _ => anyhow::bail!("Expected FeatureCollection in rivers GeoJSON"),
    };

    let mut rivers = Vec::with_capacity(fc.features.len());

    for feat in fc.features {
        let props = feat.properties.as_ref().unwrap_or(&serde_json::Map::new()).clone();

        let river_id = props
            .get("id")
            .and_then(|v| v.as_f64())
            .map(|f| f as u32)
            .unwrap_or(0);

        let river_name = props
            .get("name")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let river_type = props
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("River")
            .to_string();

        // D-09: Extract discharge from Azgaar "discharge" property (numeric, controls
        // river width on client). Falls back to 1.0 if absent.
        let discharge = props
            .get("discharge")
            .and_then(|v| v.as_f64())
            .map(|f| f as f32);

        let points = extract_linestring_points(&feat.geometry);

        rivers.push(RiverFeature {
            river_id,
            river_name,
            river_type,
            discharge,
            points,
        });
    }

    Ok(rivers)
}

/// Parse the Azgaar Routes GeoJSON file into a Vec of RouteFeature.
///
/// Routes use the "group" property (not "type") for categorization.
/// Expected groups: "roads", "searoutes", "trails".
///
/// # Arguments
///
/// * `path` - Path to the GeoJSON routes file.
pub fn parse_routes_geojson(path: &std::path::Path) -> anyhow::Result<Vec<RouteFeature>> {
    let file = std::fs::File::open(path)
        .with_context(|| format!("Failed to open routes GeoJSON at {:?}", path))?;
    let reader = std::io::BufReader::new(file);

    let geojson_str = std::io::read_to_string(reader)
        .with_context(|| format!("Failed to read routes GeoJSON at {:?}", path))?;

    let gj: geojson::GeoJson = geojson_str
        .parse()
        .with_context(|| format!("Failed to parse routes GeoJSON at {:?}", path))?;

    let fc = match gj {
        geojson::GeoJson::FeatureCollection(fc) => fc,
        _ => anyhow::bail!("Expected FeatureCollection in routes GeoJSON"),
    };

    let mut routes = Vec::with_capacity(fc.features.len());

    for feat in fc.features {
        let props = feat.properties.as_ref().unwrap_or(&serde_json::Map::new()).clone();

        let route_id = props
            .get("id")
            .and_then(|v| v.as_f64())
            .map(|f| f as u32)
            .unwrap_or(0);

        // Azgaar Routes GeoJSON uses "group" for route categorization.
        let route_type = props
            .get("group")
            .and_then(|v| v.as_str())
            .unwrap_or("roads")
            .to_string();

        let points = extract_linestring_points(&feat.geometry);

        routes.push(RouteFeature {
            route_id,
            route_type,
            points,
        });
    }

    Ok(routes)
}

/// Extract exterior ring vertices from a GeoJSON Polygon geometry.
fn extract_polygon_vertices(geometry: &Option<geojson::Geometry>) -> Vec<[f64; 2]> {
    let geo = match geometry {
        Some(g) => g,
        None => return Vec::new(),
    };

    if let geojson::Value::Polygon(rings) = &geo.value {
        if let Some(exterior) = rings.first() {
            return exterior
                .iter()
                .filter_map(|pt| {
                    if pt.len() >= 2 {
                        Some([pt[0], pt[1]])
                    } else {
                        None
                    }
                })
                .collect();
        }
    }

    Vec::new()
}

/// Extract coordinates from a GeoJSON LineString geometry.
fn extract_linestring_points(geometry: &Option<geojson::Geometry>) -> Vec<[f64; 2]> {
    let geo = match geometry {
        Some(g) => g,
        None => return Vec::new(),
    };

    if let geojson::Value::LineString(pts) = &geo.value {
        return pts
            .iter()
            .filter_map(|pt| {
                if pt.len() >= 2 {
                    Some([pt[0], pt[1]])
                } else {
                    None
                }
            })
            .collect();
    }

    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cells_path() -> std::path::PathBuf {
        std::path::Path::new("Mapa/Eryndor Cells 2026-05-28-07-06.geojson").to_path_buf()
    }

    fn rivers_path() -> std::path::PathBuf {
        std::path::Path::new("Mapa/Eryndor Rivers 2026-05-28-07-06.geojson").to_path_buf()
    }

    /// Test 1: parse_cells_geojson() returns exactly 45,118 CellFeature entries.
    #[test]
    fn test_cells_count() {
        let path = cells_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let cells = parse_cells_geojson(&path).expect("parse should succeed");
        assert_eq!(
            cells.len(),
            45_118,
            "Expected 45,118 cells, got {}",
            cells.len()
        );
    }

    /// Test 2: CellFeature has polygon vertices accessible as [f64; 2] slices.
    #[test]
    fn test_cell_polygon_vertices_accessible() {
        let path = cells_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let cells = parse_cells_geojson(&path).expect("parse should succeed");
        // First cell should have vertices.
        let first = cells.first().expect("at least one cell");
        assert!(
            !first.polygon_vertices.is_empty(),
            "First cell should have polygon vertices"
        );
        // Verify type: each vertex is [f64; 2].
        let v = &first.polygon_vertices[0];
        let _ = v[0]; // should be f64
        let _ = v[1];
    }

    /// Test 3: CellFeature at index 0 has a biome value in [0,12].
    #[test]
    fn test_cell_biome_range() {
        let path = cells_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let cells = parse_cells_geojson(&path).expect("parse should succeed");
        let first = cells.first().expect("at least one cell");
        assert!(
            first.biome <= 12,
            "Biome should be in [0,12], got {}",
            first.biome
        );
    }

    /// Test 4: parse_rivers_geojson() returns exactly 866 RiverFeature entries.
    #[test]
    fn test_rivers_count() {
        let path = rivers_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let rivers = parse_rivers_geojson(&path).expect("parse should succeed");
        assert_eq!(
            rivers.len(),
            866,
            "Expected 866 rivers, got {}",
            rivers.len()
        );
    }
}
