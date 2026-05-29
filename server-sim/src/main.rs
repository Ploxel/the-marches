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
//! 7. (Plan 02) Construct NetworkState + spawn QUIC server task
//! 8. (Plan 02) Run production tick loop via `run_for_duration` with NetworkState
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

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crossbeam_queue::ArrayQueue;
use flecs_ecs::prelude::*;
use shared_types::entity_id::EntityCounter;
use shared_types::wire_protocol::ActionFrame;

use server_sim::import::azgaar_json::parse_full_json;
use server_sim::import::cells_export::export_cells_bin;
use server_sim::import::geojson::parse_cells_geojson;
use server_sim::import::heightmap::HeightmapGrid;
use server_sim::import::seeder::seed_world_from_parsed;
use server_sim::names::CultureNameGen;
use server_sim::net;
use server_sim::observability::init_observability;
use server_sim::sim::determinism::world_hash;
use server_sim::sim::tick::{run_for_duration_net, run_for_n_ticks, NetworkState};
use server_sim::spatial::flat_grid::FlatGrid;

/// Paths to Azgaar export files (relative to workspace root — run from project root).
///
/// T-07-05: Use Path with clear error messages; document expected working directory.
const AZGAAR_FULL_JSON: &str = "Mapa/Eryndor Full 2026-05-28-07-06.json";
const AZGAAR_CELLS_GEOJSON: &str = "Mapa/Eryndor Cells 2026-05-28-07-06.geojson";
const AZGAAR_HEIGHTMAP_PNG: &str = "Mapa/Eryndor 2026-05-27-22-40.png";
// NOTE: SVG is intentionally NOT parsed (D-04) — no SVG path constant here.
// NOTE: Routes are in a separate GeoJSON (2026-05-28-07-06 export update); routes are
//       embedded in the Full JSON routes[] array which parse_full_json() reads directly.

/// Ingress queue capacity (ActionFrames) — shared between net tasks and tick loop.
/// 256 is conservative for P2; increase in P3 when client table is wired.
const INGRESS_QUEUE_CAPACITY: usize = 256;

#[tokio::main]
async fn main() {
    // Step 1: Initialize tracing / tokio-console FIRST, before anything else.
    // TOKIO_CONSOLE=1 → console_subscriber on :6669; otherwise tracing_subscriber::fmt.
    init_observability();

    tracing::info!("The Marches server starting — Phase 2 boot sequence");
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

    // Step 2b: Parse Cells GeoJSON (for polygon vertex data + cells.bin export).
    // NOTE: Not used for spatial indexing (see RESEARCH.md Pitfall 7); centroid-based
    // AABB approximation is used in the seeder. The GeoJSON IS used here for cells.bin export.
    tracing::info!("Parsing Azgaar Cells GeoJSON...");
    let cells_geojson = parse_cells_geojson(Path::new(AZGAAR_CELLS_GEOJSON))
        .expect("Failed to parse Azgaar Cells GeoJSON");
    tracing::info!(cells_geojson_count = cells_geojson.len(), "Cells GeoJSON parsed");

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

    // Step 4b: Export cells.bin for the Godot client rendering pipeline.
    //
    // The client loads this file at startup to build the static 45k-cell ArrayMesh
    // and centroid lookup table. Written to the working directory ("cells.bin").
    // T-02-14: cells.bin contains only public Azgaar geometry — no secrets.
    // Failure to export is non-fatal; logged as a warning to allow headless server use.
    tracing::info!("Exporting cells.bin for client rendering...");
    match export_cells_bin(&cells_geojson, &parsed_world.cells, Path::new("cells.bin")) {
        Ok(()) => {} // logged inside export_cells_bin
        Err(e) => tracing::warn!(error = %e, "cells.bin export failed — client will render empty map"),
    }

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

    // Step 7 (Plan 02): Construct NetworkState + spawn QUIC server task.
    //
    // CR-04: the QUIC accept loop registers one bounded ingress queue per client
    // into this shared registry; the tick loop drains it every lockstep tick.
    // This is the single registry that connects the two halves of the lockstep
    // loop — accepted client input is now actually applied to the world (it was
    // previously pushed onto an orphan queue with no consumer).
    let ingress_registry: Arc<Mutex<BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>>>> =
        Arc::new(Mutex::new(BTreeMap::new()));

    let net_state = NetworkState {
        ingress_queues: ingress_registry.clone(),
        egress_senders: Arc::new(BTreeMap::new()),
        client_cells: Arc::new(Mutex::new(BTreeMap::new())),
        entity_ownership: Arc::new(BTreeMap::new()),
        entity_flecs_ids: Arc::new(BTreeMap::new()),
        flat_grid: Arc::new(FlatGrid::new(0.01)),
        pending_deltas: Arc::new(Mutex::new(Vec::new())),
        server_tick: Arc::new(std::sync::atomic::AtomicU32::new(0)),
    };

    // Spawn the QUIC server accept loop in its own tokio task.
    // It runs alongside the blocking tick loop (which runs on the tokio blocking pool
    // via tokio::task::spawn_blocking in production — P2 spawns directly for simplicity).
    tokio::spawn(net::server::run_server(ingress_registry, INGRESS_QUEUE_CAPACITY));
    tracing::info!("network server task spawned");

    // Step 8 (Plan 02): Run production tick loop with NetworkState.
    //
    // In production this runs indefinitely. For P2 bootstrap we run for a short duration
    // to demonstrate the integration. The `run_for_duration_net` function wires the
    // lockstep network tick (dequeue + fanout every 4th ECS tick at 20 Hz).
    //
    // NOTE: run_for_duration uses std::thread::sleep (sync) — it blocks the tokio thread.
    // In P3+, this will move to tokio::task::spawn_blocking to free the async runtime.
    tracing::info!("Starting production tick loop with network integration...");
    run_for_duration_net(&world, Duration::from_secs(1), &net_state);

    tracing::info!("Phase 2 boot sequence complete — server running");
}
