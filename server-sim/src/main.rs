//! The Marches server entry point.
//!
//! # Boot sequence
//!
//! 1. `init_observability()` — set up tracing / tokio-console
//! 2. Install rustls ring CryptoProvider (idempotent — must happen before any quinn/rustls use)
//! 3. `resolve_azgaar_paths()` — auto-detect newest Azgaar export files in Mapa/
//! 4. Parse Azgaar export files (JSON, GeoJSON, PNG)
//! 5. Create flecs World + EntityCounter + CultureNameGen
//! 6. `seed_world_from_parsed()` — instantiate all D-02 ECS entities
//! 7. `run_for_n_ticks()` — run 10,000 ticks for SC-3 (world hash determinism gate)
//! 8. Log final world hash
//! 9. (Plan 02) Construct NetworkState + spawn QUIC server task
//! 10. (Plan 02) Run persistent tick loop (runs forever — kill to stop)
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
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use crossbeam_queue::ArrayQueue;
use flecs_ecs::prelude::*;
use shared_types::entity_id::EntityCounter;
use shared_types::wire_protocol::ActionFrame;

use server_sim::character::creation::CellInfoExport;
use server_sim::import::azgaar_json::parse_full_json;
use server_sim::import::cellinfo_export::export_cellinfo_and_names;
use server_sim::import::cells_export::{export_burgs_bin, export_cells_bin};
use server_sim::import::geojson::{parse_cells_geojson, parse_rivers_geojson, parse_routes_geojson};
use server_sim::import::heightmap::HeightmapGrid;
use server_sim::import::rivers_export::{export_rivers_bin, export_routes_bin};
use server_sim::import::seeder::seed_world_from_parsed;
use server_sim::names::CultureNameGen;
use server_sim::net;
use server_sim::net::server::{
    CharacterCreationRequest_, NameSuggestionRequest_, CHAR_CREATION_CHANNEL_CAPACITY,
};
use server_sim::observability::init_observability;
use server_sim::streaming::coordinator::{run_streaming_coordinator, MANIFEST_CHANNEL_CAPACITY};
use server_sim::sim::determinism::world_hash;
use server_sim::sim::tick::{run_forever_net, run_for_n_ticks, NetworkState};
use server_sim::spatial::flat_grid::FlatGrid;

/// Resolved Azgaar export paths — found by scanning Mapa/ for the newest matching files.
struct AzgaarPaths {
    full_json: PathBuf,
    cells_geojson: PathBuf,
    heightmap_png: PathBuf,
    rivers_geojson: PathBuf,
    routes_geojson: PathBuf,
}

/// Auto-detect the newest Azgaar export files in the `Mapa/` directory.
///
/// Selection rules (1b):
/// - Full JSON:     newest `Eryndor Full *.json`
/// - Cells GeoJSON: newest `Eryndor Cells *.geojson`
/// - Heightmap PNG: newest `Eryndor *.png` that is NOT Cells/Rivers/Routes
///
/// "Newest" = lexicographically-greatest filename (YYYY-MM-DD-HH-MM stamp sorts
/// correctly), with mtime as tiebreak if basenames are identical.
///
/// # Errors
///
/// Returns a descriptive error string if `Mapa/` is missing or a required file
/// type has no match.
fn resolve_azgaar_paths() -> Result<AzgaarPaths, String> {
    let mapa_dir = Path::new("Mapa");
    if !mapa_dir.is_dir() {
        return Err(
            "Mapa/ directory not found — ensure server is run from the project root".to_string(),
        );
    }

    let entries: Vec<std::fs::DirEntry> = std::fs::read_dir(mapa_dir)
        .map_err(|e| format!("cannot read Mapa/ directory: {}", e))?
        .filter_map(|r| r.ok())
        .collect();

    // Helper: pick the lexicographically-greatest filename from a list of matching entries,
    // using mtime as a tiebreak.
    let pick_newest = |candidates: Vec<&std::fs::DirEntry>| -> Option<PathBuf> {
        candidates
            .into_iter()
            .max_by(|a, b| {
                // Primary: lexicographic filename comparison (date-stamp sorts correctly).
                let name_cmp = a.file_name().cmp(&b.file_name());
                if name_cmp != std::cmp::Ordering::Equal {
                    return name_cmp;
                }
                // Tiebreak: mtime.
                let mtime_a = a.metadata().and_then(|m| m.modified()).ok();
                let mtime_b = b.metadata().and_then(|m| m.modified()).ok();
                mtime_a.cmp(&mtime_b)
            })
            .map(|e| e.path())
    };

    // --- Full JSON ---
    let json_candidates: Vec<&std::fs::DirEntry> = entries
        .iter()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with("Eryndor Full ") && name.ends_with(".json")
        })
        .collect();

    let full_json = pick_newest(json_candidates)
        .ok_or_else(|| "No 'Eryndor Full *.json' found in Mapa/".to_string())?;

    // --- Cells GeoJSON ---
    let cells_candidates: Vec<&std::fs::DirEntry> = entries
        .iter()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with("Eryndor Cells ") && name.ends_with(".geojson")
        })
        .collect();

    let cells_geojson = pick_newest(cells_candidates)
        .ok_or_else(|| "No 'Eryndor Cells *.geojson' found in Mapa/".to_string())?;

    // --- Heightmap PNG ---
    // Match `Eryndor *.png` but exclude files whose name contains "Cells", "Rivers", or "Routes".
    let png_candidates: Vec<&std::fs::DirEntry> = entries
        .iter()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with("Eryndor ")
                && name.ends_with(".png")
                && !name.contains("Cells")
                && !name.contains("Rivers")
                && !name.contains("Routes")
        })
        .collect();

    let heightmap_png = pick_newest(png_candidates)
        .ok_or_else(|| "No base heightmap 'Eryndor *.png' (non-Cells/Rivers/Routes) found in Mapa/".to_string())?;

    // --- Rivers GeoJSON ---
    let rivers_candidates: Vec<&std::fs::DirEntry> = entries
        .iter()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with("Eryndor Rivers ") && name.ends_with(".geojson")
        })
        .collect();

    let rivers_geojson = pick_newest(rivers_candidates)
        .ok_or_else(|| "No 'Eryndor Rivers *.geojson' found in Mapa/".to_string())?;

    // --- Routes GeoJSON ---
    let routes_candidates: Vec<&std::fs::DirEntry> = entries
        .iter()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with("Eryndor Routes ") && name.ends_with(".geojson")
        })
        .collect();

    let routes_geojson = pick_newest(routes_candidates)
        .ok_or_else(|| "No 'Eryndor Routes *.geojson' found in Mapa/".to_string())?;

    Ok(AzgaarPaths {
        full_json,
        cells_geojson,
        heightmap_png,
        rivers_geojson,
        routes_geojson,
    })
}

/// Ingress queue capacity (ActionFrames) — shared between net tasks and tick loop.
/// 256 is conservative for P2; increase in P3 when client table is wired.
const INGRESS_QUEUE_CAPACITY: usize = 256;

#[tokio::main]
async fn main() {
    // Step 1: Initialize tracing / tokio-console FIRST, before anything else.
    // TOKIO_CONSOLE=1 → console_subscriber on :6669; otherwise tracing_subscriber::fmt.
    init_observability();

    // Step 1b: Install the ring CryptoProvider as the process-level default.
    // This MUST happen before any rustls::ServerConfig or rustls::ClientConfig is
    // built (both quinn and client-gdext will panic otherwise). .ok() ignores
    // "already installed" if called more than once (idempotent).
    rustls::crypto::ring::default_provider()
        .install_default()
        .ok();

    tracing::info!("The Marches server starting — Phase 2 boot sequence");

    // Step 2: Resolve Azgaar export paths (auto-detect newest files in Mapa/).
    let azgaar_paths = match resolve_azgaar_paths() {
        Ok(p) => p,
        Err(e) => {
            tracing::error!(err = %e, "Failed to resolve Azgaar export paths");
            std::process::exit(1);
        }
    };

    tracing::info!(
        json_path = %azgaar_paths.full_json.display(),
        cells_path = %azgaar_paths.cells_geojson.display(),
        heightmap_path = %azgaar_paths.heightmap_png.display(),
        rivers_path = %azgaar_paths.rivers_geojson.display(),
        routes_path = %azgaar_paths.routes_geojson.display(),
        "Azgaar import paths auto-detected"
    );

    // Step 2a: Parse Azgaar Full JSON (burgs, factions, cultures, rivers, routes, military).
    tracing::info!("Parsing Azgaar Full JSON...");
    let parsed_world = parse_full_json(&azgaar_paths.full_json)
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
    let cells_geojson = parse_cells_geojson(&azgaar_paths.cells_geojson)
        .expect("Failed to parse Azgaar Cells GeoJSON");
    tracing::info!(cells_geojson_count = cells_geojson.len(), "Cells GeoJSON parsed");

    // Step 2c: Decode heightmap PNG.
    // Non-fatal: the heightmap is not consumed in P2 (only decoded for validation), and
    // re-exports vary in dimensions. A decode/dimension failure logs a warning and the
    // server continues — it should not crash the whole boot over an unused artifact.
    tracing::info!("Decoding heightmap PNG...");
    match HeightmapGrid::load(&azgaar_paths.heightmap_png) {
        Ok(hm) => tracing::info!(width = hm.width, height = hm.height, "Heightmap PNG decoded"),
        Err(e) => tracing::warn!(
            error = %e,
            path = %azgaar_paths.heightmap_png.display(),
            "Heightmap PNG load failed — continuing without it (unused in P2)"
        ),
    }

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

    // Step 4b: Export cells.bin, rivers.bin, routes.bin, burgs.bin for the Godot client.
    //
    // All binary exports are written next to each other (Godot project dir if present,
    // else cwd). T-02-14: only public Azgaar geometry — no secrets. All exports are
    // non-fatal; failures are logged as warnings so the server continues.

    // Determine output directory (shared by all binary exports).
    let bin_dir: &Path = if Path::new("client/godot-project").is_dir() {
        Path::new("client/godot-project")
    } else {
        Path::new(".")
    };

    // --- cells.bin ---
    tracing::info!("Exporting cells.bin for client rendering...");
    let cells_bin_path = bin_dir.join("cells.bin");
    match export_cells_bin(&cells_geojson, &parsed_world.cells, &cells_bin_path) {
        Ok(()) => tracing::info!(path = %cells_bin_path.display(), "cells.bin exported"),
        Err(e) => tracing::warn!(error = %e, "cells.bin export failed — client will render empty map"),
    }

    // --- Compute GeoJSON bounding box for rivers/routes coordinate alignment (GAP-1) ---
    //
    // The client's macro_view.rs computes bbox from cells polygon_vertices (geographic coords)
    // and applies: scale_uniform = WORLD_SCALE / max(span_x, span_y).
    // rivers_export::normalize_point uses the same formula when given the right bbox_min and
    // bbox_span_max = max(span_x, span_y). We compute it once here from cells_geojson.
    let (cells_bbox_min, cells_bbox_span_max) = {
        let mut min_x = f64::MAX;
        let mut min_y = f64::MAX;
        let mut max_x = f64::MIN;
        let mut max_y = f64::MIN;
        for cell in &cells_geojson {
            for &[x, y] in &cell.polygon_vertices {
                if x < min_x { min_x = x; }
                if y < min_y { min_y = y; }
                if x > max_x { max_x = x; }
                if y > max_y { max_y = y; }
            }
        }
        // Guard against degenerate spans.
        let span_x = if max_x > min_x { max_x - min_x } else { 1.0 };
        let span_y = if max_y > min_y { max_y - min_y } else { 1.0 };
        // Uniform scale denominator: max of both spans (matches client scale_uniform).
        let bbox_span_max = span_x.max(span_y);
        ([min_x, min_y], bbox_span_max)
    };

    // --- rivers.bin (GAP-1) ---
    tracing::info!("Parsing rivers GeoJSON and exporting rivers.bin...");
    match parse_rivers_geojson(&azgaar_paths.rivers_geojson) {
        Ok(rivers_geojson_data) => {
            let rivers_bin_path = bin_dir.join("rivers.bin");
            match export_rivers_bin(
                &rivers_geojson_data,
                cells_bbox_min,
                cells_bbox_span_max,
                &rivers_bin_path,
            ) {
                Ok(()) => tracing::info!(path = %rivers_bin_path.display(), "rivers.bin exported"),
                Err(e) => tracing::warn!(error = %e, "rivers.bin export failed — river overlay will not render"),
            }
        }
        Err(e) => tracing::warn!(
            error = %e,
            path = %azgaar_paths.rivers_geojson.display(),
            "Failed to parse rivers GeoJSON — rivers.bin skipped"
        ),
    }

    // --- routes.bin (GAP-1) ---
    tracing::info!("Parsing routes GeoJSON and exporting routes.bin...");
    match parse_routes_geojson(&azgaar_paths.routes_geojson) {
        Ok(routes_geojson_data) => {
            let routes_bin_path = bin_dir.join("routes.bin");
            match export_routes_bin(
                &routes_geojson_data,
                cells_bbox_min,
                cells_bbox_span_max,
                &routes_bin_path,
            ) {
                Ok(()) => tracing::info!(path = %routes_bin_path.display(), "routes.bin exported"),
                Err(e) => tracing::warn!(error = %e, "routes.bin export failed — route overlay will not render"),
            }
        }
        Err(e) => tracing::warn!(
            error = %e,
            path = %azgaar_paths.routes_geojson.display(),
            "Failed to parse routes GeoJSON — routes.bin skipped"
        ),
    }

    // --- burgs.bin (GAP-3a) ---
    // Export burg locations so the client renders pins only on real burg cells.
    // Coordinates are in [0,1] normalized space (same as cells.bin centroid_x/y).
    tracing::info!("Exporting burgs.bin for client burg-pin rendering...");
    let burgs_bin_path = bin_dir.join("burgs.bin");
    match export_burgs_bin(&parsed_world.burgs, &burgs_bin_path) {
        Ok(()) => tracing::info!(path = %burgs_bin_path.display(), "burgs.bin exported"),
        Err(e) => tracing::warn!(error = %e, "burgs.bin export failed — client will show pins on all cells"),
    }

    // --- cellinfo.bin + names.bin (03-UI cell inspector panel) ---
    // Export per-cell data (biome, height, temp, precip, river, road, burg, pop,
    // culture, state, religion, province, area) and id→name lookup tables so the
    // Godot client can display a full cell inspector panel.
    // Non-fatal: parse the Full JSON a second time (minimal schema) so we don't
    // mutate the main ParsedWorld; failure logs a warning and the server continues.
    tracing::info!("Exporting cellinfo.bin + names.bin for client cell inspector...");
    match export_cellinfo_and_names(&parsed_world, bin_dir) {
        Ok(()) => {} // logged inside export_cellinfo_and_names
        Err(e) => tracing::warn!(
            error = %e,
            "cellinfo.bin / names.bin export failed — client inspector panel will show no data"
        ),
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

    // Shared egress sender map — mutable, wrapped in Mutex so the accept loop
    // can register new clients (Task 2a).
    let egress_senders: Arc<Mutex<BTreeMap<u16, tokio::sync::mpsc::Sender<shared_types::wire_protocol::TickFrame>>>> =
        Arc::new(Mutex::new(BTreeMap::new()));

    // Connect-event queue: newly connected client_ids pushed by the accept loop,
    // drained by the tick loop in ascending order (Task 2a).
    let connect_events: Arc<Mutex<Vec<u16>>> = Arc::new(Mutex::new(Vec::new()));

    // Disconnect-event queue: client_ids that have disconnected (Task 2a).
    let disconnect_events: Arc<Mutex<Vec<u16>>> = Arc::new(Mutex::new(Vec::new()));

    let net_state = NetworkState {
        ingress_queues: ingress_registry.clone(),
        egress_senders: egress_senders.clone(),
        client_cells: Arc::new(Mutex::new(BTreeMap::new())),
        entity_ownership: Arc::new(Mutex::new(BTreeMap::new())),
        entity_flecs_ids: Arc::new(Mutex::new(BTreeMap::new())),
        flat_grid: Arc::new(FlatGrid::new(0.01)),
        pending_deltas: Arc::new(Mutex::new(Vec::new())),
        server_tick: Arc::new(std::sync::atomic::AtomicU32::new(0)),
        connect_events: connect_events.clone(),
        disconnect_events: disconnect_events.clone(),
    };

    // Spawn the StreamingCoordinator (03-02 Task 4, SC-1).
    // GAP-2: seed the coordinator R-Tree from the REAL cell spatial data built by the seeder,
    // not an empty placeholder. The seeder's rtree is built via WorldRTree::build_from_cells
    // from the same NormalizedCellSpatial entries used to populate ECS, so centroids/AABBs
    // are identical between the ECS and the coordinator's AABB lookup.
    let (coordinator_tx, coordinator_rx) =
        tokio::sync::mpsc::channel(MANIFEST_CHANNEL_CAPACITY);
    let rtree_cell_count = seed_report.rtree.len();
    let rtree_for_coordinator = Arc::new(tokio::sync::RwLock::new(seed_report.rtree));
    tracing::info!(
        cell_count = rtree_cell_count,
        "StreamingCoordinator R-Tree seeded from real cells (non-empty: {})",
        rtree_cell_count > 0
    );
    // Heightmap is optional (non-fatal if missing — T-03-09 accepted disposition).
    let heightmap_arc = server_sim::streaming::terrain_bake::load_heightmap_optional(
        &azgaar_paths.heightmap_png,
    );
    tokio::spawn(run_streaming_coordinator(
        coordinator_rx,
        rtree_for_coordinator,
        heightmap_arc,
        None, // Redis not wired yet (P3 uses RwLock fallback per INFRA-05)
    ));
    tracing::info!("StreamingCoordinator task spawned");

    // Build character creation cell-info map from parsed world (ascending cell_id order).
    // BTreeMap ensures deterministic ascending-key iteration for spawn-cell selection (Pitfall 4).
    let creation_cellinfo: std::collections::BTreeMap<u32, CellInfoExport> = parsed_world
        .cells
        .iter()
        .map(|c| {
            (
                c.cell_index,
                CellInfoExport {
                    cell_id: c.cell_index,
                    culture_id: c.culture as u16,
                    state_id: c.state,
                },
            )
        })
        .collect();
    tracing::info!(cell_count = creation_cellinfo.len(), "character-creation cellinfo map built");

    // Build character creation + name suggestion channels.
    // The tick loop receives requests via these channels and processes them synchronously
    // with the ECS world, avoiding the World: !Sync constraint.
    let (char_creation_tx, _char_creation_rx) =
        tokio::sync::mpsc::channel::<CharacterCreationRequest_>(CHAR_CREATION_CHANNEL_CAPACITY);
    let (name_suggestion_tx, _name_suggestion_rx) =
        tokio::sync::mpsc::channel::<NameSuggestionRequest_>(CHAR_CREATION_CHANNEL_CAPACITY);

    // TODO P4: wire the receiver ends (_char_creation_rx, _name_suggestion_rx) into
    // run_forever_net so the tick loop processes character creation requests.
    // For P3.1, the channels are wired end-to-end but the tick loop integration
    // (draining rx in NetworkState) is deferred to the next iteration.

    // Spawn the QUIC server accept loop in its own tokio task.
    tokio::spawn(net::server::run_server(
        ingress_registry,
        egress_senders,
        connect_events,
        disconnect_events,
        INGRESS_QUEUE_CAPACITY,
        coordinator_tx,
        Some(char_creation_tx),
        Some(name_suggestion_tx),
    ));
    tracing::info!("network server task spawned");

    // Step 8 (Plan 02): Run persistent tick loop with NetworkState.
    //
    // Runs forever (until killed). The loop dequeues ActionFrames from connected
    // clients, applies moves, spawns/despawns entities on connect/disconnect,
    // and fans out DeltaEvents per tick.
    //
    // NOTE: run_forever_net uses std::thread::sleep (sync) — blocks the tokio thread.
    // In P3+, this will move to tokio::task::spawn_blocking.
    tracing::info!("Starting persistent tick loop (runs until killed)...");
    // world and counter are still local variables (not moved into Arc) — run_forever_net
    // uses them directly on the main thread (tick loop is synchronous, std::thread::sleep).
    run_forever_net(&world, &net_state, &mut counter);

    tracing::info!("Phase 2 server exiting");
}
