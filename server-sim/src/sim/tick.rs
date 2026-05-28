//! 20 Hz manual tick loop for the flecs_ecs World.
//!
//! The tick loop calls `world.progress()` at 20 Hz (50 ms tick budget). After each
//! tick it emits tracing metrics: `archetype_count`, `entity_count`, and `tick_us`.
//!
//! Threading: the tight loop uses `std::thread::sleep` (not `tokio::time::sleep`)
//! to avoid allocating a tokio task for timing overhead. This is intentional —
//! the simulation tick is synchronous and CPU-bound.

use std::time::{Duration, Instant};

use flecs_ecs::prelude::*;
use tracing::info;

/// Target tick rate: 20 Hz = 50 ms per tick.
pub const TARGET_HZ: u32 = 20;

/// Target tick duration (50 ms).
pub const TICK_BUDGET: Duration = Duration::from_millis(50);

/// Advance the world by the given number of ticks, measuring and logging each one.
///
/// This function is suitable for integration tests and limited-duration runs.
/// For the production tick loop, see `run_for_duration`.
///
/// # Arguments
///
/// * `world` - Reference to the flecs World.
/// * `ticks` - Number of ticks to execute.
pub fn run_n_ticks(world: &World, ticks: u32) {
    for tick_num in 0..ticks {
        execute_tick(world, tick_num as u64);
    }
}

/// Run the world for exactly `n` u64 ticks, emitting world_hash every `emit_hash_every` ticks.
///
/// This is the primary function for SC-3 (determinism gate) verification. It tracks
/// archetype_count before and after and warns if it grows (T-07-03).
///
/// Records per-tick timings and emits min/max/avg summary at the end.
///
/// # Arguments
///
/// * `world` - Reference to the flecs World.
/// * `n` - Number of ticks to execute.
/// * `emit_hash_every` - Emit world_hash every N ticks (0 = never).
pub fn run_for_n_ticks(world: &World, n: u64, emit_hash_every: u64) {
    use crate::sim::determinism::world_hash;

    let initial_archetype_count = world.info().table_count;
    let mut tick_times_us: Vec<u64> = Vec::with_capacity(n as usize);

    for tick_num in 0..n {
        let tick_start = std::time::Instant::now();
        world.progress();
        let elapsed_us = tick_start.elapsed().as_micros() as u64;
        tick_times_us.push(elapsed_us);

        let archetype_count = world.info().table_count as u64;

        // Emit world_hash checkpoint every N ticks.
        if emit_hash_every > 0 && (tick_num + 1) % emit_hash_every == 0 {
            let hash = world_hash(world, tick_num + 1);
            info!(
                world_hash = %hash,
                tick = %(tick_num + 1),
                "hash checkpoint"
            );
        }

        // Check for archetype migration storm (T-07-03).
        let current_archetype_count = world.info().table_count;
        if current_archetype_count > initial_archetype_count {
            tracing::warn!(
                initial_archetype_count,
                current_archetype_count,
                tick = tick_num,
                "archetype_count grew — possible migration storm (T-07-03)"
            );
        }

        info!(
            tick = tick_num,
            tick_us = elapsed_us,
            archetype_count,
            "tick complete"
        );
    }

    // Emit min/max/avg summary.
    if !tick_times_us.is_empty() {
        let min_us = tick_times_us.iter().copied().min().unwrap_or(0);
        let max_us = tick_times_us.iter().copied().max().unwrap_or(0);
        let avg_us = tick_times_us.iter().sum::<u64>() / tick_times_us.len() as u64;

        info!(
            ticks = n,
            min_tick_us = min_us,
            max_tick_us = max_us,
            avg_tick_us = avg_us,
            "tick loop complete — timing summary"
        );
    }
}

/// Run the simulation tick loop for the given wall-clock duration.
///
/// The loop calls `world.progress()` repeatedly, sleeping any remaining budget
/// after each tick to maintain approximately 20 Hz throughput. Metrics are emitted
/// via `tracing::info!` after each tick.
///
/// # Arguments
///
/// * `world` - Reference to the flecs World (single-threaded access assumed).
/// * `duration` - How long to run the tick loop.
pub fn run_for_duration(world: &World, duration: Duration) {
    let loop_start = Instant::now();
    let mut tick_num: u64 = 0;

    while loop_start.elapsed() < duration {
        let _did_progress = execute_tick(world, tick_num);
        tick_num = tick_num.saturating_add(1);
    }
}

/// Execute a single world tick and emit tracing metrics.
///
/// Returns the bool returned by `world.progress()` (false if `world.quit()` was called).
fn execute_tick(world: &World, tick_num: u64) -> bool {
    let tick_start = Instant::now();

    let did_progress = world.progress();

    let tick_elapsed = tick_start.elapsed();
    let tick_us = tick_elapsed.as_micros() as u64;

    // Retrieve world metadata for metrics.
    let world_info = world.info();
    // table_count = number of live archetype tables (archetypes in flecs terminology).
    let archetype_count = world_info.table_count as u64;
    // entity_count: world_info does not expose total entity count directly;
    // use frame_count_total as a proxy for tick sequencing, and track entity
    // spawning separately in the seeder. For now, emit 0 and override in plan 07
    // when the import pipeline is wired and entity count is known.
    let entity_count: u64 = 0;

    info!(
        tick = tick_num,
        tick_us,
        archetype_count,
        entity_count,
        "tick complete"
    );

    // Sleep the remainder of the tick budget (if any).
    if tick_elapsed < TICK_BUDGET {
        let remaining = TICK_BUDGET - tick_elapsed;
        std::thread::sleep(remaining);
    }

    did_progress
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Test that the tick loop executes without panicking on a freshly created world.
    #[test]
    fn tick_loop_runs_without_panic() {
        let world = World::new();
        // Run 3 ticks — just enough to confirm the loop doesn't crash.
        run_n_ticks(&world, 3);
    }

    /// Test that archetype_count stays flat across 5 ticks with no entity changes.
    #[test]
    fn archetype_count_stable_with_no_mutations() {
        let world = World::new();
        let initial_tables = world.info().table_count;
        run_n_ticks(&world, 5);
        let final_tables = world.info().table_count;
        // No entities added/removed, archetype count must not grow.
        assert_eq!(
            initial_tables, final_tables,
            "archetype count must not change across 5 ticks with no mutations"
        );
    }
}
