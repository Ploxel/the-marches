//! The Marches server entry point.
//!
//! # Boot sequence
//!
//! 1. `init_observability()` — set up tracing / tokio-console
//! 2. Parse Azgaar export files (JSON, GeoJSON, PNG)
//! 3. Create flecs World + EntityCounter + CultureNameGen
//! 4. `seed_world_from_parsed()` — instantiate all D-02 ECS entities
//! 5. `run_for_n_ticks()` — run 10,000 ticks for SC-3 (world hash determinism gate)
//! 6. Log final world hash
//!
//! # D-04 compliance
//!
//! SVG parsing is intentionally omitted (D-04). The Eryndor *.svg export is client-only
//! for parchment-style border rendering in Godot (P2+). The server derives faction borders
//! from ECS cell ownership only.
//!
//! # Production entity count
//!
//! The production server boots with ~47k real Azgaar entities (cells, burgs, factions,
//! rivers, trade routes, garrisons). The 1M synthetic entity mix (warm/cold placeholders)
//! exists ONLY in the benchmark (benches/entity_tick.rs) for SC-2 verification.

use std::path::Path;

use flecs_ecs::prelude::*;
use shared_types::entity_id::EntityCounter;

use server_sim::import::azgaar_json::parse_full_json;
use server_sim::import::geojson::parse_cells_geojson;
use server_sim::import::heightmap::HeightmapGrid;
use server_sim::import::seeder::seed_world_from_parsed;
use server_sim::names::CultureNameGen;
use server_sim::observability::init_observability;
use server_sim::sim::determinism::world_hash;
use server_sim::sim::tick::run_for_n_ticks;

/// Paths to Azgaar export files (relative to workspace root — run from project root).
///
/// T-07-05: Use Path with clear error messages; document expected working directory.
const AZGAAR_FULL_JSON: &str = "Mapa/Eryndor Full 2026-05-28-07-06.json";
const AZGAAR_CELLS_GEOJSON: &str = "Mapa/Eryndor Cells 2026-05-28-07-06.geojson";
const AZGAAR_HEIGHTMAP_PNG: &str = "Mapa/Eryndor 2026-05-27-22-40.png";
// NOTE: SVG is intentionally NOT parsed (D-04) — no SVG path constant here.
// NOTE: Routes are in a separate GeoJSON (2026-05-28-07-06 export update); routes are
//       embedded in the Full JSON routes[] array which parse_full_json() reads directly.

#[tokio::main]
async fn main() {
    // Step 1: Initialize tracing / tokio-console FIRST, before anything else.
    // TOKIO_CONSOLE=1 → console_subscriber on :6669; otherwise tracing_subscriber::fmt.
    init_observability();

    tracing::info!("The Marches server starting — Phase 1 boot sequence");
    tracing::info!(
        json_path = AZGAAR_FULL_JSON,
        cells_path = AZGAAR_CELLS_GEOJSON,
        heightmap_path = AZGAAR_HEIGHTMAP_PNG,
        "Azgaar import paths configured"
    );

    // Step 2a: Parse Azgaar Full JSON (burgs, factions, cultures, rivers, routes, military).
    tracing::info!("Parsing Azgaar Full JSON...");
    let parsed_world = parse_full_json(Path::new(AZGAAR_FULL_JSON))
        .expect("Failed to parse Azgaar Full JSON — ensure server is run from project root");

    tracing::info!(
        cells = parsed_world.cells.len(),
        burgs = parsed_world.burgs.len(),
        states = parsed_world.states.len(),
        rivers = parsed_world.rivers.len(),
        trade_routes = parsed_world.trade_routes.len(),
        military_groups = parsed_world.military_groups.len(),
        "Azgaar Full JSON parsed"
    );

    // Step 2b: Parse Cells GeoJSON (for polygon vertex data — not used for spatial indexing,
    // see RESEARCH.md Pitfall 7; centroid-based AABB approximation used in seeder).
    tracing::info!("Parsing Azgaar Cells GeoJSON...");
    let _cells_geojson = parse_cells_geojson(Path::new(AZGAAR_CELLS_GEOJSON))
        .expect("Failed to parse Azgaar Cells GeoJSON");
    tracing::info!(cells_geojson_count = _cells_geojson.len(), "Cells GeoJSON parsed");

    // Step 2c: Decode heightmap PNG.
    tracing::info!("Decoding heightmap PNG...");
    let _heightmap = HeightmapGrid::load(Path::new(AZGAAR_HEIGHTMAP_PNG))
        .expect("Failed to load heightmap PNG — check path and PNG dimensions (15360x7656)");
    tracing::info!(
        width = _heightmap.width,
        height = _heightmap.height,
        "Heightmap PNG decoded"
    );

    // Step 3: Create flecs World + EntityCounter + CultureNameGen.
    let world = World::new();
    let mut counter = EntityCounter::new();
    let name_gen = CultureNameGen::new();

    // Step 4: Seed the ECS World from parsed Azgaar data.
    tracing::info!("Seeding ECS world...");
    let seed_report = seed_world_from_parsed(&world, &parsed_world, &mut counter, &name_gen)
        .expect("Failed to seed ECS world from parsed Azgaar data");

    tracing::info!(
        cell_count = seed_report.cell_count,
        burg_count = seed_report.burg_count,
        faction_count = seed_report.faction_count,
        river_count = seed_report.river_count,
        trade_route_count = seed_report.trade_route_count,
        garrison_count = seed_report.garrison_count,
        "ECS world seeded successfully"
    );

    // Step 5: Run tick loop for 10,000 ticks (SC-3 determinism gate).
    // Emits world_hash every 1,000 ticks for checkpoint verification.
    // NOTE: production world boots with ~47k real Azgaar entities (not 1M synthetic).
    tracing::info!("Starting tick loop — 10,000 ticks for SC-3 verification...");
    run_for_n_ticks(&world, 10_000, 1_000);

    // Step 6: Compute and log final world hash (SC-3 gate).
    let final_hash = world_hash(&world, 10_000);
    tracing::info!(
        world_hash = final_hash,
        ticks = 10_000u64,
        "Phase 1 boot sequence complete. World hash after 10k ticks: {:#018x}",
        final_hash
    );

    println!("Phase 1 boot sequence complete. World hash after 10k ticks: {:#018x}", final_hash);
}
