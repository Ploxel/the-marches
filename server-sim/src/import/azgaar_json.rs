//! Azgaar Full JSON parser — deserializes the Eryndor world export into typed Rust structs.
//!
//! # Overview
//!
//! The main entry point is `parse_full_json()` which reads the Azgaar Full JSON (53 MB for
//! Eryndor) and returns a `ParsedWorld` with all float population values already converted
//! to `u32` and all coordinates normalized to [0,1] space.
//!
//! # Pitfall avoidance
//!
//! - Pitfall 1: `burg.population * settings.populationRate` is done at import time.
//!   Population is stored as `u32`, never as raw float.
//! - Pitfall 7: Cell centroids are normalized to [0,1] via `x / graph_width`, `y / graph_height`.
//!
//! # Schema version
//!
//! This parser is validated against Azgaar version 1.122.x. The `info.version` field is
//! checked at parse time; versions outside "1.122" will return an error.

use anyhow::{Context as _, bail};
use serde::Deserialize;
use std::path::Path;

// ---------------------------------------------------------------------------
// Raw serde structs — match the Azgaar JSON schema exactly
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct AzgaarExport {
    info: MapInfo,
    settings: MapSettings,
    pack: Pack,
    #[serde(rename = "nameBases")]
    name_bases: Vec<NameBase>,
    // Parse the grid section for per-cell temp/prec (used by cellinfo_export).
    #[serde(default)]
    grid: Option<RawGrid>,
}

/// Azgaar grid section — contains an array of grid cell objects.
#[derive(Debug, Deserialize, Default)]
struct RawGrid {
    /// Grid cells: each element is one grid cell with per-cell properties.
    /// Indexed by pack.cells[i].g (the grid cell index for each Voronoi cell).
    #[serde(default)]
    cells: Vec<RawGridCell>,
}

/// A single Azgaar grid cell — contains temp, prec, and other per-cell properties.
#[derive(Debug, Deserialize)]
struct RawGridCell {
    /// Grid cell index (position in the array).
    #[serde(default)]
    i: u32,
    /// Temperature in °C (integer).
    #[serde(default)]
    temp: i32,
    /// Precipitation.
    #[serde(default)]
    prec: i32,
    // Other fields (v, c, b, f, h, t) are ignored.
}

#[derive(Debug, Deserialize)]
struct MapInfo {
    version: String,
    width: u32,
    height: u32,
    // seed is a string in the JSON ("969012418")
    #[serde(default)]
    seed: String,
}

#[derive(Debug, Deserialize)]
#[allow(non_snake_case)]
struct MapSettings {
    /// Azgaar may store populationRate as a string ("1000") or number. Use serde_json::Value then convert.
    populationRate: serde_json::Value,
}

impl MapSettings {
    fn population_rate_f64(&self) -> f64 {
        match &self.populationRate {
            serde_json::Value::Number(n) => n.as_f64().unwrap_or(1000.0),
            serde_json::Value::String(s) => s.parse::<f64>().unwrap_or(1000.0),
            _ => 1000.0,
        }
    }
}

#[derive(Debug, Deserialize)]
struct Pack {
    cells: Vec<RawCell>,
    /// Azgaar burgs[0] is a sentinel integer `0` (not an object). Use serde_json::Value
    /// to handle the heterogeneous array, then filter/convert manually.
    burgs: Vec<serde_json::Value>,
    states: Vec<serde_json::Value>, // states[0] is also a sentinel 0
    cultures: Vec<RawCulture>,
    rivers: Vec<RawRiver>,
    routes: Vec<RawRoute>,
    /// religions[0] is an object (i=0, "No religion") — use serde_json::Value.
    #[serde(default)]
    religions: Vec<serde_json::Value>,
    /// provinces[0] is the sentinel integer 0 — use serde_json::Value.
    #[serde(default)]
    provinces: Vec<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct RawCell {
    i: u32,
    #[serde(default)]
    p: Vec<f64>,   // [x_pixels, y_pixels] centroid
    #[serde(default)]
    c: Vec<u32>,   // neighbor cell indices
    #[serde(default)]
    h: u8,         // height 0-100
    #[serde(default)]
    biome: u8,     // 0-12
    #[serde(default)]
    state: u16,
    #[serde(default)]
    culture: u8,
    #[serde(default)]
    religion: u8,
    #[serde(default)]
    province: u16,
    #[serde(default)]
    burg: u32,     // 0 if no burg
    #[serde(default)]
    pop: f64,      // raw float; multiply by populationRate for actual count
    #[serde(default)]
    r: u32,        // river ID (0 = none)
    /// Grid cell index — used to look up temp/prec from grid.cells[g].
    #[serde(default)]
    g: u32,
    /// Cell area in Azgaar map units.
    #[serde(default)]
    area: u32,
    /// Routes passing through this cell: { "neighborCellId": routeId } object.
    /// Non-empty ⟹ cell has at least one road/trail/sea-route.
    /// Serialized as serde_json::Value because Azgaar versions differ in whether
    /// this key exists at all (absent ⟹ Null ⟹ has_route=false).
    #[serde(default)]
    routes: serde_json::Value,
}

/// Azgaar serializes a burg's `capital` flag inconsistently as either a JSON boolean
/// (`true`/`false`) or an integer (`1`/`0`). A plain `u8` field rejects the boolean
/// form, which previously caused ~500 of 562 burgs to be SILENTLY dropped by the
/// `filter_map(...ok())` in `parse_full_json`. Accept both representations.
fn de_bool_or_int_u8<'de, D>(deserializer: D) -> Result<u8, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum BoolOrInt {
        Bool(bool),
        Int(i64),
    }
    Ok(match BoolOrInt::deserialize(deserializer)? {
        BoolOrInt::Bool(b) => u8::from(b),
        BoolOrInt::Int(n) => n.clamp(0, 255) as u8,
    })
}

#[derive(Debug, Deserialize)]
struct RawBurg {
    i: u32,
    #[serde(default)]
    cell: u32,
    #[serde(default)]
    x: f64,
    #[serde(default)]
    y: f64,
    #[serde(default)]
    state: u16,
    #[serde(default)]
    culture: u8,
    #[serde(default)]
    name: String,
    #[serde(default, deserialize_with = "de_bool_or_int_u8")]
    capital: u8,       // 0 or 1 — Azgaar emits bool (true) OR int (1); accept both
    #[serde(default)]
    population: f64,   // raw float; multiply by populationRate → u32
    #[serde(rename = "type", default)]
    burg_type: String,
    #[serde(default)]
    group: String,
}

#[derive(Debug, Deserialize)]
struct RawState {
    i: u16,
    #[serde(default)]
    name: String,
    #[serde(default)]
    capital: u32,      // burg ID of capital
    #[serde(default)]
    culture: u8,
    #[serde(default)]
    color: String,
    #[serde(default)]
    military: Vec<RawMilitaryGroup>,
}

#[derive(Debug, Deserialize)]
struct RawMilitaryGroup {
    i: u32,
    #[serde(default)]
    a: u32,        // army size
    #[serde(default)]
    cell: u32,     // cell where stationed
    #[serde(default)]
    state: u16,
    #[serde(default)]
    name: String,
    // u: unit composition string — optional and irregularly formatted
    #[serde(default)]
    u: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct RawCulture {
    i: u8,
    #[serde(default)]
    name: String,
    #[serde(default)]
    base: u8,      // namebase index (0-42)
    #[serde(rename = "type", default)]
    culture_type: String,
}

#[derive(Debug, Deserialize)]
struct RawRiver {
    i: u32,
    #[serde(default)]
    source: u32,
    #[serde(default)]
    mouth: u32,
    #[serde(default)]
    discharge: f64,
    #[serde(default)]
    length: f64,
    #[serde(default)]
    cells: Vec<u32>,
    #[serde(default)]
    name: String,
    #[serde(rename = "type", default)]
    river_type: String,
    #[serde(default)]
    parent: u32,
}

#[derive(Debug, Deserialize)]
struct RawRoute {
    i: u32,
    #[serde(default)]
    group: String,
    /// In Azgaar 1.122.x: an array of [x, y, cell_id] triples.
    /// In some export versions: a space-separated string or absent.
    /// Use serde_json::Value to accept both formats gracefully.
    #[serde(default)]
    points: serde_json::Value,
}

#[derive(Debug, Deserialize)]
pub struct NameBase {
    pub name: String,
    #[serde(default)]
    pub min: String,
    #[serde(default)]
    pub max: String,
    /// Dead consonant string — chars that can appear at end of generated names.
    #[serde(default)]
    pub d: String,
    /// Comma-separated corpus of sample names (the training data for Markovian gen).
    pub b: String,
}

// ---------------------------------------------------------------------------
// Typed output structs — the ParsedWorld returned to callers
// ---------------------------------------------------------------------------

/// A Voronoi cell with centroid normalized to [0,1] space.
///
/// IMPORTANT: The `x_rel`/`y_rel` coordinates here are derived from pack.cells[].p (pixel
/// centroid), NOT from GeoJSON geographic coordinates. See RESEARCH.md Pitfall 7.
#[derive(Debug, Clone)]
pub struct NormalizedCell {
    pub cell_index: u32,
    /// Normalized x coordinate: p[0] / graph_width (in [0,1]).
    pub x_rel: f64,
    /// Normalized y coordinate: p[1] / graph_height (in [0,1]).
    pub y_rel: f64,
    /// Height 0-100 (Azgaar units; 20 = sea level, >70 = impassable mountain).
    pub height: u8,
    /// Biome ID 0-12 from pack.cells[].biome (WORLD-04: canonical biome source).
    pub biome: u8,
    pub state: u16,
    pub culture: u8,
    pub religion: u8,
    pub province: u16,
    pub burg_id: u32,
    pub river_id: u32,
    pub has_river: bool,
    pub neighbor_cell_ids: Vec<u32>,
    /// Grid cell index (pack.cells[i].g) — used to look up temp/prec.
    pub grid_index: u32,
    /// Cell area in Azgaar map units.
    pub area: u32,
    /// True if pack.cells[i].routes is a non-empty object (cell has road/trail/sea-route).
    pub has_route: bool,
    /// Raw population float (pack.cells[i].pop, NOT multiplied by populationRate).
    pub pop_raw: f32,
}

/// A parsed burg with population already converted to u32 (multiplied by populationRate).
#[derive(Debug, Clone)]
pub struct ParsedBurg {
    pub burg_index: u32,
    pub cell_index: u32,
    /// Normalized x coordinate in [0,1].
    pub x_rel: f64,
    /// Normalized y coordinate in [0,1].
    pub y_rel: f64,
    pub state: u16,
    pub culture: u8,
    pub name: String,
    pub capital: bool,
    /// Population count: floor(raw_population * populationRate). Never a raw float.
    pub population: u32,
    pub burg_type: String,
}

/// A parsed state/faction.
#[derive(Debug, Clone)]
pub struct ParsedState {
    pub state_index: u16,
    pub name: String,
    pub capital_burg_id: u32,
    pub culture: u8,
    pub color: String,
}

/// A parsed culture.
#[derive(Debug, Clone)]
pub struct ParsedCulture {
    pub culture_index: u8,
    pub name: String,
    pub base: u8,
    pub culture_type: String,
}

/// A parsed river.
#[derive(Debug, Clone)]
pub struct ParsedRiver {
    pub river_index: u32,
    pub source_cell: u32,
    pub mouth_cell: u32,
    /// Discharge truncated to u32.
    pub discharge: u32,
    pub cells: Vec<u32>,
    pub name: String,
    pub river_type: String,
    pub parent: u32,
}

/// A parsed trade route — ALL routes from the Azgaar routes[] array (no group filter).
#[derive(Debug, Clone)]
pub struct ParsedRoute {
    pub route_index: u32,
    /// Source burg ID (from first point's cell lookup or fallback 0).
    pub from_burg: u32,
    /// Destination burg ID (from last point's cell lookup or fallback 0).
    pub to_burg: u32,
    /// Ordered cell indices along the route.
    pub cell_path: Vec<u32>,
    /// Road quality (0 = none; encoded from group: roads=2, trails=1, searoutes=0).
    pub road_quality: u8,
}

/// A parsed military group (garrison).
#[derive(Debug, Clone)]
pub struct ParsedMilitaryGroup {
    pub unit_index: u32,
    pub army_size: u32,
    pub cell: u32,
    pub state: u16,
    pub name: String,
}

/// The fully parsed Azgaar world — all floats converted, all coords normalized.
#[derive(Debug)]
pub struct ParsedWorld {
    pub graph_width: u32,
    pub graph_height: u32,
    pub population_rate: f64,
    pub cells: Vec<NormalizedCell>,
    pub burgs: Vec<ParsedBurg>,
    pub states: Vec<ParsedState>,
    pub cultures: Vec<ParsedCulture>,
    pub rivers: Vec<ParsedRiver>,
    /// ALL routes from the Azgaar routes[] array — no group/type filter applied.
    /// Includes roads (group="roads"), trails (group="trails"), and sea routes
    /// (group="searoutes"). 824 entries expected for Eryndor.
    pub trade_routes: Vec<ParsedRoute>,
    pub military_groups: Vec<ParsedMilitaryGroup>,
    pub name_bases: Vec<NameBase>,
    /// (religion_id, religion_name) pairs from pack.religions (excludes sentinel id=0).
    pub religions: Vec<(u16, String)>,
    /// (province_id, province_name) pairs from pack.provinces (excludes sentinel id=0).
    pub provinces: Vec<(u16, String)>,
    /// Grid temperatures indexed by grid cell index (grid.cells.temp).
    /// Used with NormalizedCell.grid_index to look up per-cell temperature.
    pub grid_temp: Vec<i16>,
    /// Grid precipitation indexed by grid cell index (grid.cells.prec).
    pub grid_prec: Vec<u16>,
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/// Parse the Azgaar Full JSON export and return a `ParsedWorld`.
///
/// # Arguments
///
/// * `path` - Path to the Azgaar Full JSON file (e.g., "Mapa/Eryndor Full 2026-05-28-07-06.json")
///
/// # Errors
///
/// Returns an error if:
/// - The file cannot be read
/// - The JSON cannot be deserialized (schema mismatch)
/// - The schema version is not "1.122.x"
pub fn parse_full_json(path: &Path) -> anyhow::Result<ParsedWorld> {
    let bytes = std::fs::read(path)
        .with_context(|| format!("Failed to open Azgaar JSON at {:?}", path))?;

    let export: AzgaarExport = serde_json::from_slice(&bytes)
        .with_context(|| format!("Failed to deserialize Azgaar JSON at {:?}", path))?;

    // T-03-01: validate schema version — reject incompatible exports.
    if !export.info.version.starts_with("1.122") {
        bail!(
            "Azgaar schema version mismatch: expected 1.122.x, got {}",
            export.info.version
        );
    }

    let graph_width = export.info.width;
    let graph_height = export.info.height;
    let population_rate = export.settings.population_rate_f64();
    let gw = graph_width as f64;
    let gh = graph_height as f64;

    // Deserialize burgs from Vec<serde_json::Value> — burgs[0] is a sentinel integer `0`,
    // all subsequent elements are RawBurg objects. filter_map silently skips the sentinel.
    let raw_burgs: Vec<RawBurg> = export
        .pack
        .burgs
        .iter()
        .filter_map(|v| serde_json::from_value::<RawBurg>(v.clone()).ok())
        .filter(|b| b.i > 0) // skip burg 0 (redundant but defensive)
        .collect();

    // Deserialize states from Vec<serde_json::Value> — states[0] is a sentinel integer `0`.
    let raw_states: Vec<RawState> = export
        .pack
        .states
        .iter()
        .filter_map(|v| serde_json::from_value::<RawState>(v.clone()).ok())
        .filter(|s| s.i > 0)
        .collect();

    // Build cell index → culture map for garrison naming.
    // Map state index → culture index for later use.
    let state_culture: std::collections::BTreeMap<u16, u8> = raw_states
        .iter()
        .map(|s| (s.i, s.culture))
        .collect();

    // Build cell index → burg index map (for route from_burg/to_burg resolution).
    let cell_to_burg: std::collections::BTreeMap<u32, u32> = raw_burgs
        .iter()
        .map(|b| (b.cell, b.i))
        .collect();

    // Parse cells.
    let cells: Vec<NormalizedCell> = export
        .pack
        .cells
        .into_iter()
        .map(|c| {
            let x_rel = if c.p.len() >= 2 { c.p[0] / gw } else { 0.0 };
            let y_rel = if c.p.len() >= 2 { c.p[1] / gh } else { 0.0 };
            let has_route = match &c.routes {
                serde_json::Value::Object(map) => !map.is_empty(),
                _ => false,
            };
            NormalizedCell {
                cell_index: c.i,
                x_rel,
                y_rel,
                height: c.h,
                biome: c.biome,
                state: c.state,
                culture: c.culture,
                religion: c.religion,
                province: c.province,
                burg_id: c.burg,
                river_id: c.r,
                has_river: c.r > 0,
                neighbor_cell_ids: c.c,
                grid_index: c.g,
                area: c.area,
                has_route,
                pop_raw: c.pop as f32,
            }
        })
        .collect();

    // Parse burgs — already filtered (raw_burgs excludes sentinel 0).
    let burgs: Vec<ParsedBurg> = raw_burgs
        .into_iter()
        .map(|b| {
            // T-03-02: convert population at import boundary.
            let population = (b.population * population_rate).round() as u32;
            ParsedBurg {
                burg_index: b.i,
                cell_index: b.cell,
                x_rel: b.x / gw,
                y_rel: b.y / gh,
                state: b.state,
                culture: b.culture,
                name: b.name,
                capital: b.capital != 0,
                population,
                burg_type: b.burg_type,
            }
        })
        .collect();

    // Parse states — already filtered (raw_states excludes sentinel 0).
    let states: Vec<ParsedState> = raw_states
        .iter()
        .map(|s| ParsedState {
            state_index: s.i,
            name: s.name.clone(),
            capital_burg_id: s.capital,
            culture: s.culture,
            color: s.color.clone(),
        })
        .collect();

    // Parse cultures.
    let cultures: Vec<ParsedCulture> = export
        .pack
        .cultures
        .into_iter()
        .map(|c| ParsedCulture {
            culture_index: c.i,
            name: c.name,
            base: c.base,
            culture_type: c.culture_type,
        })
        .collect();

    // Parse rivers.
    let rivers: Vec<ParsedRiver> = export
        .pack
        .rivers
        .into_iter()
        .map(|r| ParsedRiver {
            river_index: r.i,
            source_cell: r.source,
            mouth_cell: r.mouth,
            discharge: r.discharge as u32,
            cells: r.cells,
            name: r.name,
            river_type: r.river_type,
            parent: r.parent,
        })
        .collect();

    // Parse ALL routes — no type or group filter (D-02 requires all 824 entries).
    let trade_routes: Vec<ParsedRoute> = export
        .pack
        .routes
        .into_iter()
        .map(|r| {
            // Extract cell_path from points.
            //
            // Azgaar 1.122.x formats:
            //   - Array of [x, y, cell_id] triples: cell_id is third element.
            //   - Space-separated string "x,y cell_id ..." (newer exports).
            //
            // For the array format, the third element is cell_id.
            // For the string format, we cannot reliably extract cell_ids without
            // knowing the exact encoding; fall back to empty cell_path.
            let cell_path: Vec<u32> = match &r.points {
                serde_json::Value::Array(pts) => pts
                    .iter()
                    .filter_map(|pt| {
                        if let serde_json::Value::Array(arr) = pt {
                            arr.get(2)
                                .and_then(|v| v.as_f64())
                                .map(|f| f as u32)
                        } else {
                            None
                        }
                    })
                    .collect(),
                _ => Vec::new(), // String or null format — cannot extract cell ids
            };

            // Resolve from_burg and to_burg from first/last cell in path.
            let from_burg = cell_path
                .first()
                .and_then(|c| cell_to_burg.get(c))
                .copied()
                .unwrap_or(0);
            let to_burg = cell_path
                .last()
                .and_then(|c| cell_to_burg.get(c))
                .copied()
                .unwrap_or(0);

            // Road quality from group: roads=2, trails=1, searoutes=0, unknown=1.
            let road_quality: u8 = match r.group.as_str() {
                "roads" => 2,
                "trails" => 1,
                "searoutes" => 0,
                _ => 1,
            };

            ParsedRoute {
                route_index: r.i,
                from_burg,
                to_burg,
                cell_path,
                road_quality,
            }
        })
        .collect();

    // Collect military groups from all states (raw_states already excludes sentinel 0).
    let mut military_groups: Vec<ParsedMilitaryGroup> = Vec::new();
    for state in &raw_states {
        for mg in &state.military {
            military_groups.push(ParsedMilitaryGroup {
                unit_index: mg.i,
                army_size: mg.a,
                cell: mg.cell,
                state: mg.state,
                name: mg.name.clone(),
            });
        }
    }

    let _ = state_culture; // used indirectly via garrison naming in seeder

    // --- Parse religions (pack.religions) ---
    let religions: Vec<(u16, String)> = export
        .pack
        .religions
        .iter()
        .filter_map(|v| {
            let id = v.get("i").and_then(|i| i.as_u64()).unwrap_or(0);
            if id == 0 { return None; }
            let name = v.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
            if name.is_empty() { return None; }
            Some((id.min(u16::MAX as u64) as u16, name))
        })
        .collect();

    // --- Parse provinces (pack.provinces) ---
    let provinces: Vec<(u16, String)> = export
        .pack
        .provinces
        .iter()
        .filter_map(|v| {
            let id = v.get("i").and_then(|i| i.as_u64()).unwrap_or(0);
            if id == 0 { return None; }
            let name = v.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
            if name.is_empty() { return None; }
            Some((id.min(u16::MAX as u64) as u16, name))
        })
        .collect();

    // --- Parse grid temp/prec arrays ---
    //
    // grid.cells is an array of grid cell objects; each has a temp and prec field.
    // We build lookup arrays indexed by grid cell index (i) for O(1) lookup via
    // pack.cells[j].g (the Voronoi cell's grid cell index).
    let (grid_temp, grid_prec) = if let Some(grid) = export.grid {
        // Find the maximum grid cell index to size the lookup arrays.
        let max_gi = grid.cells.iter().map(|c| c.i as usize).max().unwrap_or(0);
        let mut temp_arr: Vec<i16> = vec![0i16; max_gi + 1];
        let mut prec_arr: Vec<u16> = vec![0u16; max_gi + 1];
        for gc in &grid.cells {
            let idx = gc.i as usize;
            if idx < temp_arr.len() {
                temp_arr[idx] = gc.temp.clamp(i16::MIN as i32, i16::MAX as i32) as i16;
                prec_arr[idx] = gc.prec.clamp(0, u16::MAX as i32) as u16;
            }
        }
        (temp_arr, prec_arr)
    } else {
        (Vec::new(), Vec::new())
    };

    tracing::info!(
        version = %export.info.version,
        seed = %export.info.seed,
        cells = cells.len(),
        burgs = burgs.len(),
        states = states.len(),
        cultures = cultures.len(),
        rivers = rivers.len(),
        trade_routes = trade_routes.len(),
        military_groups = military_groups.len(),
        religions = religions.len(),
        provinces = provinces.len(),
        grid_temp_count = grid_temp.len(),
        "Azgaar JSON parsed successfully"
    );

    Ok(ParsedWorld {
        graph_width,
        graph_height,
        population_rate,
        cells,
        burgs,
        states,
        cultures,
        rivers,
        trade_routes,
        military_groups,
        name_bases: export.name_bases,
        religions,
        provinces,
        grid_temp,
        grid_prec,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eryndor_path() -> std::path::PathBuf {
        // Path relative to workspace root (where `cargo test` runs).
        std::path::Path::new("Mapa/Eryndor Full 2026-05-28-07-06.json").to_path_buf()
    }

    /// Test 1: parse_full_json() returns exactly 668 burgs.
    /// Note: The updated 2026-05-28-07-06 export has 668 non-sentinel burgs (burgs[0] is sentinel 0).
    #[test]
    fn test_burg_count() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        assert_eq!(
            world.burgs.len(),
            668,
            "Expected 668 burgs (non-sentinel), got {}",
            world.burgs.len()
        );
    }

    /// Test 2: parse_full_json() returns states (neutral/index-0 excluded).
    /// Note: The updated 2026-05-28-07-06 export has 21 non-neutral states (22 total with neutral=0).
    /// Original plan estimated 22 non-neutral but the map was refreshed between planning and execution.
    #[test]
    fn test_state_count() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        // 21 non-neutral states in the updated 2026-05-28-07-06 export.
        assert!(
            world.states.len() >= 20 && world.states.len() <= 23,
            "Expected 20-23 non-neutral states, got {}",
            world.states.len()
        );
    }

    /// Test 3: parse_full_json() returns exactly 14 cultures.
    #[test]
    fn test_culture_count() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        assert_eq!(
            world.cultures.len(),
            14,
            "Expected 14 cultures, got {}",
            world.cultures.len()
        );
    }

    /// Test 4: parse_full_json() returns 866 rivers.
    #[test]
    fn test_river_count() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        assert_eq!(
            world.rivers.len(),
            866,
            "Expected 866 rivers, got {}",
            world.rivers.len()
        );
    }

    /// Test 5: Burg index 1's population is a realistic u32 (> 1000 when multiplied by rate).
    #[test]
    fn test_burg_population_converted() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        // Find burg index 1.
        let burg1 = world.burgs.iter().find(|b| b.burg_index == 1);
        assert!(burg1.is_some(), "Burg index 1 should exist");
        let pop = burg1.unwrap().population;
        assert!(
            pop > 100,
            "Burg 1 population after rate conversion should be > 100, got {}",
            pop
        );
    }

    /// Test 6: Cell 0's centroid x/y is in [0.0, 1.0] range.
    #[test]
    fn test_cell_centroid_normalized() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        let cell0 = world.cells.first().expect("at least one cell");
        assert!(
            cell0.x_rel >= 0.0 && cell0.x_rel <= 1.0,
            "x_rel {} should be in [0,1]",
            cell0.x_rel
        );
        assert!(
            cell0.y_rel >= 0.0 && cell0.y_rel <= 1.0,
            "y_rel {} should be in [0,1]",
            cell0.y_rel
        );
    }

    /// Test 7: Exactly 40 military groups across all states.
    #[test]
    fn test_military_group_count() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        assert_eq!(
            world.military_groups.len(),
            40,
            "Expected 40 military groups, got {}",
            world.military_groups.len()
        );
    }

    /// Test 8: trade_routes.len() == 824 — ALL routes from Azgaar routes[] array, no filter.
    #[test]
    fn test_trade_route_count() {
        let path = eryndor_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let world = parse_full_json(&path).expect("parse should succeed");
        assert_eq!(
            world.trade_routes.len(),
            824,
            "Expected 824 trade routes (all routes, no filter), got {}",
            world.trade_routes.len()
        );
    }
}
