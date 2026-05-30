//! ECS World seeder — instantiates all D-02 entity types from parsed Azgaar data.
//!
//! # Entity spawning order (deterministic)
//!
//! Entities are always spawned in ascending index order to ensure deterministic
//! EntityId assignment across runs with identical input:
//! 1. Factions (states, index 1..N)
//! 2. Voronoi cells (index 0..45117)
//! 3. Burgs (index 1..669)
//! 4. Rivers (index 0..865)
//! 5. Trade routes (ALL 824 routes)
//! 6. Garrisons (40 military groups)
//!
//! # D-05 compliance
//!
//! Peasant/villager entities are NOT spawned here. D-05 mandates that burg Population
//! is stored as a `u32` component — lazy spawn on fief/recruit events (P5).
//!
//! # D-10 compliance
//!
//! Hot/warm/cold tier markers are applied:
//! - Hot (HotTier): garrison entities — full component set, ticked at full rate.
//! - Warm (WarmTier): burg entities — medium component set.
//! - Cold (ColdTier): river and trade route entities — minimal component set.
//! Cell entities have no tier marker (they are always-live Macro metadata).

use fixed::types::I16F16;
use flecs_ecs::prelude::*;
use rand::SeedableRng;
use rand_chacha::ChaCha8Rng;
use shared_types::entity_id::{EntityCounter, EntityId, EntityKind};
use shared_types::world_primitives::{BiomeType, RiverType, TierType};

use crate::ecs_components::*;
use crate::import::azgaar_json::ParsedWorld;
use crate::names::{generate_culture_name, CultureNameGen};
use crate::spatial::flat_grid::FlatGrid;
use crate::spatial::kdtree::BurgKdTree;
use crate::spatial::rtree::{NormalizedCellSpatial, WorldRTree};

/// Summary of entities spawned during world seeding.
pub struct SeedReport {
    pub cell_count: u32,
    pub burg_count: u32,
    pub faction_count: u32,
    pub river_count: u32,
    pub trade_route_count: u32,
    pub garrison_count: u32,
    /// R-Tree spatial index over cell AABBs (ownership transferred to caller).
    pub rtree: WorldRTree,
    /// k-d tree over static burg positions (ownership transferred to caller).
    pub kdtree: BurgKdTree,
    /// Flat-grid AOI hash populated with all cell centroids.
    pub flat_grid: FlatGrid,
}

/// Seed the flecs World from parsed Azgaar data.
///
/// Spawns all D-02 entity types: cells, burgs, factions, rivers, trade routes, garrisons.
/// Returns a `SeedReport` with counts and spatial structures for caller use.
///
/// # Arguments
///
/// * `world` - Mutable reference to the flecs World.
/// * `parsed` - Parsed Azgaar data (from `parse_full_json`).
/// * `counter` - Monotonic EntityId counter (shard_id=0 in P1).
/// * `name_gen` - Name generator for garrison naming (garrisons have no Azgaar names).
pub fn seed_world_from_parsed(
    world: &World,
    parsed: &ParsedWorld,
    counter: &mut EntityCounter,
    name_gen: &CultureNameGen,
) -> anyhow::Result<SeedReport> {
    // Seeded RNG for garrison naming — world seed from Azgaar is "969012418".
    // Use a fixed seed derived from the world seed for reproducibility (D-07).
    let world_seed: u64 = 969_012_418;
    let mut rng = ChaCha8Rng::seed_from_u64(world_seed);

    // Build a quick map from state_index → culture_index for garrison naming.
    let state_culture: std::collections::BTreeMap<u16, u8> = parsed
        .states
        .iter()
        .map(|s| (s.state_index, s.culture))
        .collect();

    let mut flat_grid = FlatGrid::new(0.01);

    // -----------------------------------------------------------------------
    // Step A: Factions (states) — skip index 0 (neutral)
    // -----------------------------------------------------------------------
    let mut faction_count: u32 = 0;

    for state in parsed.states.iter().filter(|s| s.state_index > 0) {
        let seq = counter.next(EntityKind::Faction);
        let _entity_id = EntityId::new(0, 0, seq);

        // Derive DiplomacyColor from Azgaar hex color string (e.g., "#3a539b").
        let color = parse_hex_color(&state.color);

        world
            .entity()
            .set(FactionId(state.state_index))
            .set(FactionName(state.name.clone()))
            .set(CapitalBurgId(state.capital_burg_id))
            .set(FactionTier(TierType::Kingdom)) // P1 default: all factions = Kingdom
            .set(DiplomacyColor(color));

        faction_count += 1;
    }

    // -----------------------------------------------------------------------
    // Step B: Voronoi cells — iterate in ascending cell_index order
    // -----------------------------------------------------------------------
    let mut cell_count: u32 = 0;
    let mut cell_spatial: Vec<NormalizedCellSpatial> = Vec::with_capacity(parsed.cells.len());

    for cell in &parsed.cells {
        let seq = counter.next(EntityKind::Cell);
        let entity_id = EntityId::new(0, 0, seq);

        let biome = BiomeType::try_from(cell.biome).unwrap_or(BiomeType::Grassland);

        // Conservative AABB: ±0.005 half-width around centroid (actual polygon AABB
        // would require GeoJSON vertices; centroid-based approximation is sufficient for P1).
        let aabb = [
            cell.x_rel - 0.005,
            cell.y_rel - 0.005,
            cell.x_rel + 0.005,
            cell.y_rel + 0.005,
        ];

        world
            .entity()
            .set(CellId(cell.cell_index))
            .set(OwnerId(EntityId::new(0, 0, 0))) // Simplified: owner resolution deferred
            .set(CellBiome(biome))
            .set(CellHeight(cell.height))
            .set(Culture(cell.culture))
            .set(Religion(cell.religion))
            .set(HasRiver(cell.has_river))
            .set(CellAabb(aabb))
            .set(CellNeighbors(cell.neighbor_cell_ids.clone()));

        // Add to R-Tree entry list.
        cell_spatial.push(NormalizedCellSpatial {
            cell_index: cell.cell_index,
            x_rel: cell.x_rel,
            y_rel: cell.y_rel,
            aabb,
        });

        // Add to flat-grid AOI hash.
        flat_grid.insert(entity_id.0, cell.x_rel, cell.y_rel);

        cell_count += 1;
    }

    // -----------------------------------------------------------------------
    // Step C: Build R-Tree from all cell AABBs (bulk_load, not sequential).
    // -----------------------------------------------------------------------
    let rtree = WorldRTree::build_from_cells(&cell_spatial);

    // -----------------------------------------------------------------------
    // Step D: Burgs — skip index 0 (Azgaar sentinel "no burg")
    // -----------------------------------------------------------------------
    let mut burg_count: u32 = 0;
    let mut burg_positions: Vec<[f64; 2]> = Vec::new();
    let mut burg_indices: Vec<u32> = Vec::new();

    for burg in parsed.burgs.iter().filter(|b| b.burg_index > 0) {
        let seq = counter.next(EntityKind::Burg);
        let _entity_id = EntityId::new(0, 0, seq);

        // NOTE: Burgs use BurgName(burg.name.clone()) — Azgaar provides burg names directly.
        // Do NOT call generate_culture_name() for burgs.
        world
            .entity()
            .set(BurgId(burg.burg_index))
            .set(BurgCellId(burg.cell_index))
            .set(Population(burg.population))
            .set(BurgName(burg.name.clone()))
            .set(FactionId(burg.state))
            .set(IsCapital(burg.capital))
            .set(BurgType(burg.burg_type.clone()))
            .add(WarmTier); // Burgs are warm-tier per D-10 (tag = zero-sized).

        // Collect for k-d tree construction.
        burg_positions.push([burg.x_rel, burg.y_rel]);
        burg_indices.push(burg.burg_index);

        burg_count += 1;
    }

    // -----------------------------------------------------------------------
    // Step E: Build BurgKdTree from all burg positions.
    // -----------------------------------------------------------------------
    let kdtree = BurgKdTree::build_from_burgs(&burg_positions, &burg_indices);

    // -----------------------------------------------------------------------
    // Step F: Rivers
    // -----------------------------------------------------------------------
    let mut river_count: u32 = 0;

    for river in &parsed.rivers {
        let seq = counter.next(EntityKind::River);
        let _entity_id = EntityId::new(0, 0, seq);

        let river_kind = match river.river_type.as_str() {
            "River" => RiverType::River,
            "Stream" => RiverType::Stream,
            "Canal" => RiverType::Canal,
            _ => RiverType::River,
        };

        world
            .entity()
            .set(RiverId(river.river_index))
            .set(RiverCells(river.cells.clone()))
            .set(FlowRate(river.discharge))
            .set(RiverKind(river_kind))
            .add(ColdTier); // Rivers are cold-tier per D-10 (tag = zero-sized).

        river_count += 1;
    }

    // -----------------------------------------------------------------------
    // Step G: Trade routes — ALL 824 routes (no type or group filter, D-02).
    // -----------------------------------------------------------------------
    let mut trade_route_count: u32 = 0;

    for route in &parsed.trade_routes {
        let seq = counter.next(EntityKind::TradeRoute);
        let _entity_id = EntityId::new(0, 0, seq);

        // Full D-02 component set: TradeRouteId, FromBurgId, ToBurgId, CellPath, RoadQuality.
        world
            .entity()
            .set(TradeRouteId(route.route_index))
            .set(FromBurgId(route.from_burg))
            .set(ToBurgId(route.to_burg))
            .set(CellPath(route.cell_path.clone()))
            .set(RoadQuality(route.road_quality))
            .set(RouteGroup(route.road_quality)) // reuse quality as group proxy in P1
            .add(ColdTier); // Trade routes are cold-tier per D-10 (tag = zero-sized).

        trade_route_count += 1;
    }

    // -----------------------------------------------------------------------
    // Step H: Garrisons — named via generate_culture_name() (no Azgaar name field).
    // -----------------------------------------------------------------------
    let mut garrison_count: u32 = 0;

    for mg in &parsed.military_groups {
        let seq = counter.next(EntityKind::Garrison);
        let _entity_id = EntityId::new(0, 0, seq);

        // Look up culture for this garrison's state.
        let culture_id = state_culture.get(&mg.state).copied().unwrap_or(0);

        // Garrison entities have no pre-existing Azgaar name — use name generator.
        let char_name = generate_culture_name(culture_id, &mut rng, name_gen);

        // Default stat sheet (P1 placeholder — actual stats assigned in P5).
        let default_stats = StatSheet {
            str_val: I16F16::from_num(10),
            dex_val: I16F16::from_num(10),
            con_val: I16F16::from_num(10),
            int_val: I16F16::from_num(10),
            wis_val: I16F16::from_num(10),
            cha_val: I16F16::from_num(10),
        };

        // D-10: garrison entities are hot-tier (full component set, ticked at full rate).
        world
            .entity()
            .set(GarrisonStateId(mg.state))
            .set(GarrisonCellId(mg.cell))
            .set(ArmySize(mg.army_size))
            .set(CharName(char_name))
            .set(default_stats)
            .add(HotTier); // D-10: garrisons are hot-tier (tag = zero-sized).

        garrison_count += 1;
    }

    let report = SeedReport {
        cell_count,
        burg_count,
        faction_count,
        river_count,
        trade_route_count,
        garrison_count,
        rtree,
        kdtree,
        flat_grid,
    };

    tracing::info!(
        cell_count = report.cell_count,
        burg_count = report.burg_count,
        faction_count = report.faction_count,
        river_count = report.river_count,
        trade_route_count = report.trade_route_count,
        garrison_count = report.garrison_count,
        "World seeding complete"
    );

    Ok(report)
}

/// Parse a hex color string (e.g., "#3a539b") into [r, g, b] bytes.
/// Returns [128, 128, 128] on parse failure.
fn parse_hex_color(hex: &str) -> [u8; 3] {
    let h = hex.trim_start_matches('#');
    if h.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&h[0..2], 16),
            u8::from_str_radix(&h[2..4], 16),
            u8::from_str_radix(&h[4..6], 16),
        ) {
            return [r, g, b];
        }
    }
    [128, 128, 128]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::azgaar_json::parse_full_json;

    /// Helper: build a minimal synthetic ParsedWorld for unit tests (avoids file I/O).
    fn make_synthetic_world() -> ParsedWorld {
        use crate::import::azgaar_json::{
            NameBase, NormalizedCell, ParsedBurg, ParsedCulture, ParsedMilitaryGroup, ParsedRiver,
            ParsedRoute, ParsedState,
        };

        let cells: Vec<NormalizedCell> = (0u32..5)
            .map(|i| NormalizedCell {
                cell_index: i,
                x_rel: i as f64 * 0.1,
                y_rel: i as f64 * 0.1,
                height: 30,
                biome: 4,
                state: 1,
                culture: 0,
                religion: 0,
                province: 0,
                burg_id: 0,
                river_id: 0,
                has_river: false,
                neighbor_cell_ids: vec![],
                grid_index: i,
                area: 100,
                has_route: false,
                pop_raw: 0.0,
            })
            .collect();

        let burgs: Vec<ParsedBurg> = (1u32..=3)
            .map(|i| ParsedBurg {
                burg_index: i,
                cell_index: i,
                x_rel: i as f64 * 0.1,
                y_rel: i as f64 * 0.1,
                state: 1,
                culture: 0,
                name: format!("Burg{}", i),
                capital: i == 1,
                population: 1000 * i,
                burg_type: "Generic".to_string(),
            })
            .collect();

        let states: Vec<ParsedState> = vec![ParsedState {
            state_index: 1,
            name: "TestState".to_string(),
            capital_burg_id: 1,
            culture: 0,
            color: "#3a539b".to_string(),
        }];

        let cultures: Vec<ParsedCulture> = vec![ParsedCulture {
            culture_index: 0,
            name: "Wildlands".to_string(),
            base: 32,
            culture_type: "Generic".to_string(),
        }];

        let rivers: Vec<ParsedRiver> = (1u32..=2)
            .map(|i| ParsedRiver {
                river_index: i,
                source_cell: 0,
                mouth_cell: 4,
                discharge: 100,
                cells: vec![0, 1, 2],
                name: format!("River{}", i),
                river_type: "River".to_string(),
                parent: 0,
            })
            .collect();

        let trade_routes: Vec<ParsedRoute> = (0u32..3)
            .map(|i| ParsedRoute {
                route_index: i,
                from_burg: 1,
                to_burg: 2,
                cell_path: vec![1, 2, 3],
                road_quality: 1,
            })
            .collect();

        let military_groups: Vec<ParsedMilitaryGroup> = vec![ParsedMilitaryGroup {
            unit_index: 0,
            army_size: 500,
            cell: 2,
            state: 1,
            name: "TestGarrison".to_string(),
        }];

        ParsedWorld {
            graph_width: 3840,
            graph_height: 2160,
            population_rate: 1000.0,
            cells,
            burgs,
            states,
            cultures,
            rivers,
            trade_routes,
            military_groups,
            name_bases: vec![NameBase {
                name: "Human Generic".to_string(),
                min: "5".to_string(),
                max: "12".to_string(),
                d: "peolst".to_string(),
                b: "Aachen,Aalen,Arnsberg,Augsburg,Bautzen,Bergen,Berlin".to_string(),
            }],
            religions: vec![],
            provinces: vec![],
            grid_temp: vec![],
            grid_prec: vec![],
        }
    }

    /// Test: seeder produces correct cell_count from synthetic world.
    #[test]
    fn test_synthetic_cell_count() {
        let world = World::new();
        let parsed = make_synthetic_world();
        let mut counter = EntityCounter::new();
        let name_gen = CultureNameGen::new();

        let report = seed_world_from_parsed(&world, &parsed, &mut counter, &name_gen)
            .expect("seeding should succeed");

        assert_eq!(report.cell_count, 5, "Expected 5 cells from synthetic world");
    }

    /// Test: seeder produces correct burg_count from synthetic world.
    #[test]
    fn test_synthetic_burg_count() {
        let world = World::new();
        let parsed = make_synthetic_world();
        let mut counter = EntityCounter::new();
        let name_gen = CultureNameGen::new();

        let report = seed_world_from_parsed(&world, &parsed, &mut counter, &name_gen)
            .expect("seeding should succeed");

        assert_eq!(report.burg_count, 3, "Expected 3 burgs from synthetic world");
    }

    /// Test: seeder produces correct garrison_count from synthetic world.
    #[test]
    fn test_synthetic_garrison_count() {
        let world = World::new();
        let parsed = make_synthetic_world();
        let mut counter = EntityCounter::new();
        let name_gen = CultureNameGen::new();

        let report = seed_world_from_parsed(&world, &parsed, &mut counter, &name_gen)
            .expect("seeding should succeed");

        assert_eq!(report.garrison_count, 1, "Expected 1 garrison from synthetic world");
    }

    /// Test: seeder produces correct trade_route_count from synthetic world.
    #[test]
    fn test_synthetic_trade_route_count() {
        let world = World::new();
        let parsed = make_synthetic_world();
        let mut counter = EntityCounter::new();
        let name_gen = CultureNameGen::new();

        let report = seed_world_from_parsed(&world, &parsed, &mut counter, &name_gen)
            .expect("seeding should succeed");

        assert_eq!(report.trade_route_count, 3, "Expected 3 trade routes from synthetic world");
    }

    /// Integration test: seed from actual Eryndor files.
    /// Marked #[ignore] because it takes ~5-30 seconds (reads 53 MB JSON).
    #[test]
    #[ignore]
    fn test_eryndor_seed_counts() {
        let json_path = std::path::Path::new("Mapa/Eryndor Full 2026-05-28-07-06.json");
        if !json_path.exists() {
            eprintln!("Skipping: {:?} not found", json_path);
            return;
        }

        let parsed = parse_full_json(json_path).expect("parse should succeed");
        let world = World::new();
        let mut counter = EntityCounter::new();
        let name_gen = CultureNameGen::new();

        let report = seed_world_from_parsed(&world, &parsed, &mut counter, &name_gen)
            .expect("seeding should succeed");

        assert_eq!(report.cell_count, 45_118, "Expected 45,118 cells");
        assert_eq!(report.burg_count, 669, "Expected 669 burgs");
        assert_eq!(report.faction_count, 21, "Expected 21 non-neutral factions");
        assert_eq!(report.river_count, 866, "Expected 866 rivers");
        assert_eq!(report.garrison_count, 40, "Expected 40 garrisons");
        assert_eq!(report.trade_route_count, 824, "Expected 824 trade routes");
    }
}
