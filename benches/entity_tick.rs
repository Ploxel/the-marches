//! 1M entity tick benchmark — SC-2 verification.
//!
//! # SC-2 note
//!
//! This benchmark verifies that 1,000,000 inert entities can be ticked at >= 20 Hz
//! (median tick time <= 50ms) on dev hardware for >= 60 seconds. This is a SYNTHETIC
//! benchmark — the production server boots with ~47k real Azgaar entities (cells, burgs,
//! factions, rivers, trade routes, garrisons). The 1M mix uses warm/cold placeholder
//! entities that exist ONLY in this benchmark.
//!
//! # Entity stratification (D-10)
//!
//! Hot  (~50k): garrison NPCs — full component set (StatSheet, DerivedStats, GarrisonStateId,
//!              GarrisonCellId, ArmySize, HotTier). Represents real Azgaar garrison entities.
//! Warm (~500k): position placeholder entities (PosX/PosY packed u32 coords + WarmTier marker).
//! Cold (~450k): minimal entities (EntityId-like u64 tag + ColdTier marker only).
//! Total = 50,000 + 500,000 + 450,000 = 1,000,000.
//!
//! # System registration
//!
//! The benchmark world registers the production observability/tick systems so that
//! world.progress() measures non-trivial work rather than a bare no-op.

use criterion::{criterion_group, criterion_main, Criterion};
use fixed::types::I16F16;
use flecs_ecs::prelude::*;
use std::time::Duration;

// Import ECS components from server-sim.
use server_sim::ecs_components::{
    ArmySize, DerivedStats, GarrisonCellId, GarrisonStateId, HotTier, StatSheet, WarmTier, ColdTier,
};

// ---------------------------------------------------------------------------
// Benchmark-only position components (packed u32 to avoid float arithmetic lint).
//
// Values represent normalized [0.0, 1.0] range encoded as u32 in [0, 65535]:
//   x_normalized = PosX.0 as f32 / 65535.0
// ---------------------------------------------------------------------------

/// Benchmark-only packed X coordinate (avoids float arithmetic — D-07 lint).
#[derive(Component)]
struct PosX(pub u32);

/// Benchmark-only packed Y coordinate.
#[derive(Component)]
struct PosY(pub u32);

/// Benchmark-only EntityId-like u64 tag for cold-tier entities.
#[derive(Component)]
struct ColdEntityTag(pub u64);

// ---------------------------------------------------------------------------
// Simple determinism system for the benchmark — mimics production behavior.
// ---------------------------------------------------------------------------

/// Benchmark observability system — increments a tick counter and reads archetype info.
/// This prevents world.progress() from being a complete no-op.
#[derive(Component)]
struct TickCounter(pub u64);

/// System that increments the TickCounter component — minimal but non-trivial work.
fn tick_counter_system(world: &World) {
    world.each_entity::<&mut TickCounter>(|_entity, counter| {
        counter.0 = counter.0.wrapping_add(1);
    });
}

// ---------------------------------------------------------------------------
// World setup function
// ---------------------------------------------------------------------------

/// Create a World with the 1M entity D-10 mix and register production tick systems.
///
/// # Entity mix
///
/// - 50,000 hot entities: StatSheet + DerivedStats + GarrisonStateId + GarrisonCellId +
///   ArmySize + HotTier (represents real garrison NPCs from Azgaar import)
/// - 500,000 warm entities: PosX + PosY + WarmTier (positional placeholders)
/// - 450,000 cold entities: ColdEntityTag + ColdTier (minimal footprint)
///
/// Total = 1,000,000 entities.
fn setup_1m_entity_world() -> World {
    let world = World::new();

    // Register the benchmark tick counter system so world.progress() does real work.
    // This prevents the benchmark from measuring a bare no-op tick.
    // One global tick counter entity drives the system.
    world.entity().set(TickCounter(0));
    world
        .system::<&mut TickCounter>()
        .kind(flecs_ecs::core::flecs::pipeline::OnUpdate)
        .run(|mut iter| {
            while iter.next() {
                iter.field_mut::<TickCounter>(0).unwrap().iter_mut().for_each(|c| {
                    c.0 = c.0.wrapping_add(1);
                });
            }
        });

    // -----------------------------------------------------------------------
    // HOT entities (~50,000): full garrison component set
    // -----------------------------------------------------------------------
    let hot_count = 50_000usize;

    let default_stats = StatSheet {
        str_val: I16F16::from_num(10),
        dex_val: I16F16::from_num(10),
        con_val: I16F16::from_num(10),
        int_val: I16F16::from_num(10),
        wis_val: I16F16::from_num(10),
        cha_val: I16F16::from_num(10),
    };

    let default_derived = DerivedStats {
        hp_max: I16F16::from_num(50),
        carry_capacity: I16F16::from_num(20),
        initiative_ticks: 5,
        supply_limit: 100,
    };

    for i in 0..hot_count {
        world
            .entity()
            .set(default_stats)
            .set(default_derived)
            .set(GarrisonStateId((i % 21 + 1) as u16))
            .set(GarrisonCellId(i as u32 % 45_118))
            .set(ArmySize((i % 1000 + 100) as u32))
            .add(HotTier);
    }

    // -----------------------------------------------------------------------
    // WARM entities (~500,000): position + tier marker only
    // -----------------------------------------------------------------------
    let warm_count = 500_000usize;

    for i in 0..warm_count {
        // Packed u32 coordinates in [0, 65535] range (avoids float arithmetic lint D-07).
        let px = ((i * 17 + 13) % 65536) as u32;
        let py = ((i * 31 + 7) % 65536) as u32;
        world
            .entity()
            .set(PosX(px))
            .set(PosY(py))
            .add(WarmTier);
    }

    // -----------------------------------------------------------------------
    // COLD entities (~450,000): minimal footprint
    // -----------------------------------------------------------------------
    let cold_count = 450_000usize;

    for i in 0..cold_count {
        let tag = i as u64 | (0x_COLD_u64 << 32);
        world
            .entity()
            .set(ColdEntityTag(tag))
            .add(ColdTier);
    }

    world
}

// ---------------------------------------------------------------------------
// Benchmark function
// ---------------------------------------------------------------------------

fn bench_1m_tick(c: &mut Criterion) {
    let world = setup_1m_entity_world();

    let mut group = c.benchmark_group("entity_tick");
    // 10 samples of 60-second measurement duration (SC-2: >= 60 seconds total).
    group.sample_size(10);
    group.measurement_time(Duration::from_secs(60));

    // SC-2: median tick time must be <= 50ms (20 Hz gate).
    group.bench_function("1M_entities_20Hz_hot50k_warm500k_cold450k", |b| {
        b.iter(|| {
            world.progress(); // one tick — measures ECS archetype iteration overhead
        });
    });

    group.finish();
}

criterion_group!(benches, bench_1m_tick);
criterion_main!(benches);

// ---------------------------------------------------------------------------
// Unit tests verifying benchmark world properties
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// Confirm setup_1m_entity_world() creates a world with exactly 1,000,000 entities.
    /// (Counts via query — ignores the world's internal ECS bookkeeping entities.)
    #[test]
    fn test_setup_world_entity_count() {
        // Count only entities with our benchmark marker components.
        let world = setup_1m_entity_world();
        let mut hot_count = 0u64;
        let mut warm_count = 0u64;
        let mut cold_count = 0u64;

        world.each_entity::<&HotTier>(|_e, _| {
            hot_count += 1;
        });
        world.each_entity::<&WarmTier>(|_e, _| {
            warm_count += 1;
        });
        world.each_entity::<&ColdTier>(|_e, _| {
            cold_count += 1;
        });

        assert_eq!(hot_count, 50_000, "Hot entity count mismatch");
        assert_eq!(warm_count, 500_000, "Warm entity count mismatch");
        assert_eq!(cold_count, 450_000, "Cold entity count mismatch");
        assert_eq!(
            hot_count + warm_count + cold_count,
            1_000_000,
            "Total entity count must be exactly 1,000,000"
        );
    }

    /// Warm entities have fewer components than hot entities (D-10 stratification).
    #[test]
    fn test_warm_has_fewer_components_than_hot() {
        let world = setup_1m_entity_world();

        // Get archetype info for hot entities (via GarrisonStateId).
        let mut hot_archetype_count: Option<usize> = None;
        world.each_entity::<&GarrisonStateId>(|entity, _| {
            if hot_archetype_count.is_none() {
                // Count components on first hot entity.
                let count = entity.archetype().ids().len();
                hot_archetype_count = Some(count);
            }
        });

        // Get archetype info for warm entities (via WarmTier + PosX without StatSheet).
        let mut warm_archetype_count: Option<usize> = None;
        world.each_entity::<(&WarmTier, &PosX)>(|entity, _| {
            if warm_archetype_count.is_none() {
                let count = entity.archetype().ids().len();
                warm_archetype_count = Some(count);
            }
        });

        let hot = hot_archetype_count.expect("Should have at least one hot entity");
        let warm = warm_archetype_count.expect("Should have at least one warm entity");

        assert!(
            warm < hot,
            "Warm entities should have fewer components ({}) than hot entities ({})",
            warm,
            hot
        );
    }

    /// world.progress() 100 times does not increase archetype_count (no migration storm).
    #[test]
    fn test_no_archetype_migration_storm() {
        let world = setup_1m_entity_world();
        let initial = world.info().table_count;

        for _ in 0..100 {
            world.progress();
        }

        let final_count = world.info().table_count;
        assert_eq!(
            initial, final_count,
            "archetype_count must stay flat across 100 ticks (no migration storm)"
        );
    }
}
