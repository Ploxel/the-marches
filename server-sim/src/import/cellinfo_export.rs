// f32/f64 arithmetic is fine for client-side display data
#![allow(clippy::float_arithmetic)]

//! Per-cell inspector export — cellinfo.bin and names.bin.
//!
//! # Overview
//!
//! Exports two binary files at server startup for the Godot client's CELL-INFO debug panel:
//!
//! - `cellinfo.bin`: postcard `Vec<CellInfo>` — one entry per Azgaar Voronoi cell, containing
//!   all display fields (biome, height, temp, precip, river, road, burg, pop, culture, state,
//!   religion, province, area).
//!
//! - `names.bin`: postcard `NameTables` — id→name maps for states, cultures, religions, and
//!   provinces so the client can resolve integer IDs to human-readable strings.
//!
//! # Azgaar data sources (verified against Full JSON schema)
//!
//! - `pack.cells[i]`  : biome, h, r, routes, burg, pop, culture, state, religion, province, area, g
//! - `grid.cells[g]`  : temp, prec  (indexed by pack.cells[i].g)
//! - `pack.states`    : id → name
//! - `pack.cultures`  : id → name
//! - `pack.religions` : id → name
//! - `pack.provinces` : id → name
//!
//! # Non-fatal contract
//!
//! Both exports follow the same pattern as cells.bin/burgs.bin: failure logs a warning
//! and returns Ok(()) so the server continues. Callers use the same non-fatal match block.

use std::path::Path;
use anyhow::Context as _;
use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Wire-format structs (must match client mirror exactly)
// ---------------------------------------------------------------------------

/// Per-cell data for the client CELL-INFO inspector panel.
///
/// Fields map directly to `pack.cells[i]` and `grid.cells[g]` in the Azgaar Full JSON.
/// IDs are raw Azgaar integer IDs; the client resolves them via `NameTables`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellInfo {
    pub cell_id: u32,
    pub biome_id: u8,
    /// Height 0-100 (Azgaar units; 20 = sea level, >70 = impassable mountain).
    pub height: u8,
    /// Temperature in degrees Celsius (from grid.cells[g].temp).
    pub temp: i16,
    /// Precipitation (from grid.cells[g].prec).
    pub prec: u16,
    /// River ID; 0 = none (from pack.cells[i].r).
    pub river_id: u16,
    /// True if pack.cells[i].routes is non-empty (any road/trail/sea-route passes through).
    pub has_route: bool,
    /// Burg ID; 0 = none (from pack.cells[i].burg).
    pub burg_id: u16,
    /// Raw population float (pack.cells[i].pop — NOT multiplied by populationRate here;
    /// the client displays the raw value alongside the name table).
    pub pop: f32,
    pub culture_id: u16,
    pub state_id: u16,
    pub religion_id: u16,
    pub province_id: u16,
    /// Cell area in Azgaar map units (pack.cells[i].area).
    pub area: u32,
}

/// Id→name lookup tables for states, cultures, religions, and provinces.
///
/// The client uses these to resolve raw integer IDs in `CellInfo` to display strings.
/// Each entry is `(id, name)`.  IDs are Azgaar sequential indices; 0 is the neutral/no-value
/// sentinel and is excluded.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NameTables {
    /// (state_id, state_name) — excludes sentinel state 0 ("neutral").
    pub states: Vec<(u16, String)>,
    /// (culture_id, culture_name) — excludes sentinel culture 0.
    pub cultures: Vec<(u16, String)>,
    /// (religion_id, religion_name) — excludes sentinel religion 0.
    pub religions: Vec<(u16, String)>,
    /// (province_id, province_name) — excludes sentinel province 0.
    pub provinces: Vec<(u16, String)>,
}

// ---------------------------------------------------------------------------
// Export functions
// ---------------------------------------------------------------------------

/// Export `cellinfo.bin` and `names.bin` from an already-parsed `ParsedWorld`.
///
/// Both exports are non-fatal: on error, logs a warning and returns Err so callers
/// can log and continue without panicking.
/// Called once at server startup after `parse_full_json` succeeds.
///
/// All per-cell data comes from `world.cells[i]` and the grid temp/prec arrays
/// (`world.grid_temp`, `world.grid_prec`) that `parse_full_json` already extracted —
/// no second JSON parse is needed.
pub fn export_cellinfo_and_names(
    world: &crate::import::azgaar_json::ParsedWorld,
    bin_dir: &Path,
) -> anyhow::Result<()> {
    // --- Build CellInfo list from ParsedWorld ---
    let cell_infos: Vec<CellInfo> = world
        .cells
        .iter()
        .map(|c| {
            let g = c.grid_index as usize;
            let temp = world.grid_temp.get(g).copied().unwrap_or(0);
            let prec = world.grid_prec.get(g).copied().unwrap_or(0);
            CellInfo {
                cell_id:     c.cell_index,
                biome_id:    c.biome,
                height:      c.height,
                temp,
                prec,
                river_id:    c.river_id.min(u16::MAX as u32) as u16,
                has_route:   c.has_route,
                burg_id:     c.burg_id.min(u16::MAX as u32) as u16,
                pop:         c.pop_raw,
                culture_id:  c.culture as u16,
                state_id:    c.state,
                religion_id: c.religion as u16,
                province_id: c.province,
                area:        c.area,
            }
        })
        .collect();

    let cell_count = cell_infos.len();

    // Serialize and write cellinfo.bin.
    let cellinfo_path = bin_dir.join("cellinfo.bin");
    let encoded = postcard::to_allocvec(&cell_infos)
        .map_err(|e| anyhow::anyhow!("cellinfo_export: serialize failed: {}", e))?;
    std::fs::write(&cellinfo_path, &encoded)
        .with_context(|| format!("cellinfo_export: write to {:?} failed", cellinfo_path))?;

    tracing::info!(
        path = %cellinfo_path.display(),
        cell_count,
        bytes = encoded.len(),
        "cellinfo.bin exported"
    );

    // --- Build NameTables from already-parsed ParsedWorld ---
    let states: Vec<(u16, String)> = world
        .states
        .iter()
        .filter(|s| s.state_index > 0 && !s.name.is_empty())
        .map(|s| (s.state_index, s.name.clone()))
        .collect();

    let cultures: Vec<(u16, String)> = world
        .cultures
        .iter()
        .filter(|c| c.culture_index > 0 && !c.name.is_empty())
        .map(|c| (c.culture_index as u16, c.name.clone()))
        .collect();

    // religions and provinces come from the new ParsedWorld fields.
    let name_tables = NameTables {
        states,
        cultures,
        religions: world.religions.clone(),
        provinces: world.provinces.clone(),
    };

    let names_path = bin_dir.join("names.bin");
    let names_encoded = postcard::to_allocvec(&name_tables)
        .map_err(|e| anyhow::anyhow!("names_export: serialize failed: {}", e))?;
    std::fs::write(&names_path, &names_encoded)
        .with_context(|| format!("names_export: write to {:?} failed", names_path))?;

    tracing::info!(
        path = %names_path.display(),
        states = name_tables.states.len(),
        cultures = name_tables.cultures.len(),
        religions = name_tables.religions.len(),
        provinces = name_tables.provinces.len(),
        bytes = names_encoded.len(),
        "names.bin exported"
    );

    Ok(())
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    // --- CellInfo round-trip ---

    fn make_cell_info(id: u32) -> CellInfo {
        CellInfo {
            cell_id: id,
            biome_id: 6,
            height: 42,
            temp: 15,
            prec: 80,
            river_id: 3,
            has_route: true,
            burg_id: 7,
            pop: 2.5,
            culture_id: 2,
            state_id: 5,
            religion_id: 1,
            province_id: 9,
            area: 1234,
        }
    }

    #[test]
    fn cellinfo_roundtrip() {
        let original = vec![make_cell_info(1), make_cell_info(2)];
        let encoded = postcard::to_allocvec(&original).expect("serialize");
        let decoded: Vec<CellInfo> = postcard::from_bytes(&encoded).expect("deserialize");

        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0].cell_id, 1);
        assert_eq!(decoded[0].biome_id, 6);
        assert_eq!(decoded[0].height, 42);
        assert_eq!(decoded[0].temp, 15);
        assert_eq!(decoded[0].prec, 80);
        assert_eq!(decoded[0].river_id, 3);
        assert!(decoded[0].has_route);
        assert_eq!(decoded[0].burg_id, 7);
        assert!((decoded[0].pop - 2.5_f32).abs() < 1e-5);
        assert_eq!(decoded[0].culture_id, 2);
        assert_eq!(decoded[0].state_id, 5);
        assert_eq!(decoded[0].religion_id, 1);
        assert_eq!(decoded[0].province_id, 9);
        assert_eq!(decoded[0].area, 1234);

        assert_eq!(decoded[1].cell_id, 2);
    }

    #[test]
    fn cellinfo_no_river_no_route() {
        let cell = CellInfo {
            cell_id: 99,
            biome_id: 0,
            height: 10,
            temp: -5,
            prec: 20,
            river_id: 0,
            has_route: false,
            burg_id: 0,
            pop: 0.0,
            culture_id: 0,
            state_id: 0,
            religion_id: 0,
            province_id: 0,
            area: 500,
        };
        let encoded = postcard::to_allocvec(&vec![cell]).expect("serialize");
        let decoded: Vec<CellInfo> = postcard::from_bytes(&encoded).expect("deserialize");
        assert_eq!(decoded[0].river_id, 0);
        assert!(!decoded[0].has_route);
        assert_eq!(decoded[0].burg_id, 0);
        assert_eq!(decoded[0].temp, -5);
    }

    // --- NameTables round-trip ---

    fn make_name_tables() -> NameTables {
        NameTables {
            states: vec![(1, "Aldenmoor".to_string()), (2, "Brestwick".to_string())],
            cultures: vec![(1, "Elvish".to_string())],
            religions: vec![(1, "Old Faith".to_string()), (2, "Sun Cult".to_string())],
            provinces: vec![(1, "Eastern March".to_string())],
        }
    }

    #[test]
    fn nametables_roundtrip() {
        let original = make_name_tables();
        let encoded = postcard::to_allocvec(&original).expect("serialize");
        let decoded: NameTables = postcard::from_bytes(&encoded).expect("deserialize");

        assert_eq!(decoded.states.len(), 2);
        assert_eq!(decoded.states[0], (1, "Aldenmoor".to_string()));
        assert_eq!(decoded.states[1], (2, "Brestwick".to_string()));
        assert_eq!(decoded.cultures.len(), 1);
        assert_eq!(decoded.religions.len(), 2);
        assert_eq!(decoded.religions[1], (2, "Sun Cult".to_string()));
        assert_eq!(decoded.provinces.len(), 1);
        assert_eq!(decoded.provinces[0], (1, "Eastern March".to_string()));
    }

    #[test]
    fn nametables_empty() {
        let original = NameTables {
            states: vec![],
            cultures: vec![],
            religions: vec![],
            provinces: vec![],
        };
        let encoded = postcard::to_allocvec(&original).expect("serialize");
        let decoded: NameTables = postcard::from_bytes(&encoded).expect("deserialize");
        assert_eq!(decoded.states.len(), 0);
        assert_eq!(decoded.religions.len(), 0);
    }

    /// Integration test: parse real Azgaar JSON and export to temp dir.
    /// Tries the 2026-05-29 export first, falls back to 2026-05-28 if not found.
    /// Skipped if neither file is present (CI / fresh checkout).
    #[test]
    fn integration_export_from_real_json() {
        let candidates = [
            "Mapa/Eryndor Full 2026-05-29-12-20.json",
            "Mapa/Eryndor Full 2026-05-28-07-06.json",
        ];
        let json_path = candidates
            .iter()
            .map(std::path::Path::new)
            .find(|p| p.exists());
        let json_path = match json_path {
            Some(p) => p,
            None => {
                eprintln!("Skipping integration test: no Eryndor Full *.json found in Mapa/");
                return;
            }
        };
        eprintln!("Integration test using: {:?}", json_path);

        // Parse the world first (same as server boot sequence).
        let world = crate::import::azgaar_json::parse_full_json(json_path)
            .expect("parse_full_json should succeed");

        let tmp_dir = std::env::temp_dir().join("cellinfo_test");
        std::fs::create_dir_all(&tmp_dir).expect("create tmp dir");

        export_cellinfo_and_names(&world, &tmp_dir).expect("export should succeed");

        // Verify cellinfo.bin.
        let cellinfo_bytes = std::fs::read(tmp_dir.join("cellinfo.bin")).expect("cellinfo.bin exists");
        let cells: Vec<CellInfo> = postcard::from_bytes(&cellinfo_bytes).expect("decode cellinfo");
        // Eryndor has ~45,118 cells.
        assert!(
            cells.len() > 40_000 && cells.len() < 50_000,
            "Expected ~45k cells, got {}",
            cells.len()
        );
        // Size sanity: each CellInfo is ~30 bytes; 45k cells ≈ 1.35 MB before postcard compression.
        // Postcard is compact — actual size should be in [400 KB, 2 MB].
        assert!(
            cellinfo_bytes.len() > 400_000,
            "cellinfo.bin suspiciously small: {} bytes",
            cellinfo_bytes.len()
        );

        // Verify names.bin.
        let names_bytes = std::fs::read(tmp_dir.join("names.bin")).expect("names.bin exists");
        let names: NameTables = postcard::from_bytes(&names_bytes).expect("decode names");
        assert!(names.states.len() >= 10, "Expected at least 10 states");
        assert!(names.cultures.len() >= 5, "Expected at least 5 cultures");
        // Religions and provinces may be 0 in some exports — just verify they decoded.
        let _ = names.religions.len();
        let _ = names.provinces.len();

        // Cleanup.
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
