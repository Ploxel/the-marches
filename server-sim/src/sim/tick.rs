//! 20 Hz manual tick loop for the flecs_ecs World.
//!
//! The tick loop calls `world.progress()` at 20 Hz (50 ms tick budget). After each
//! tick it emits tracing metrics: `archetype_count`, `entity_count`, and `tick_us`.
//!
//! # Lockstep network integration (INFRA-06, Plan 02)
//!
//! Every 4th ECS tick (tick_num % 4 == 0), the lockstep network tick fires:
//! 1. `dequeue_action_frames` drains all client ingress queues in BTreeMap order (deterministic).
//! 2. `validate_and_apply_frame` validates ownership and applies MoveToken to the ECS.
//! 3. `collect_delta_events` harvests all EntityMoved events from the pending queue.
//! 4. `fanout_events` filters events per client by AOI radius 3 and pushes TickFrames.
//!
//! # Threat mitigations
//!
//! - T-02-06: entity ownership check in `validate_and_apply_frame`
//! - T-02-07: from_cell vs current ECS cell check; to_cell adjacency stub (full adjacency P4)
//! - T-02-08: at most 1 ActionFrame per client per lockstep tick (rate limit)
//! - T-02-10: ActionFrame.tick replay window check (REPLAY_WINDOW = 5 ticks)
//!
//! # Threading
//!
//! The tight loop uses `std::thread::sleep` (not `tokio::time::sleep`) to avoid
//! allocating a tokio task for timing overhead. This is intentional — the simulation
//! tick is synchronous and CPU-bound. NetworkState Arcs are cross-thread safe.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use flecs_ecs::prelude::*;
use tracing::info;

use shared_types::entity_id::EntityId;
use shared_types::wire_protocol::{ActionFrame, ClientAction, DeltaEvent, TickFrame};

use crate::ecs_components::CellId as CellIdComponent;
use crate::spatial::flat_grid::FlatGrid;

/// Target tick rate: 20 Hz = 50 ms per tick.
pub const TARGET_HZ: u32 = 20;

/// Target tick duration (50 ms).
pub const TICK_BUDGET: Duration = Duration::from_millis(50);

/// AOI radius in flat-grid cells for delta fanout (D-03).
pub const AOI_RADIUS: i32 = 3;

/// Replay window: reject ActionFrames more than this many ticks old (T-02-10).
pub const REPLAY_WINDOW: u32 = 5;

// ---------------------------------------------------------------------------
// NetworkState — shared state between the net tasks and the tick loop
// ---------------------------------------------------------------------------

/// Shared network state passed to the tick loop.
///
/// All fields are Arc-wrapped for safe sharing between the tokio net tasks and
/// the synchronous tick loop thread. BTreeMap is used exclusively (no HashMap —
/// D-07 determinism requirement).
pub struct NetworkState {
    /// Per-client bounded ingress queues (client_id → queue of ActionFrames).
    /// Capacity enforced by the net ingress task (T-02-03).
    ///
    /// Wrapped in a `Mutex` so the QUIC accept loop can register a queue when a
    /// client connects (CR-04) while the tick loop drains the map each lockstep
    /// tick. The map is small (one entry per connected client) and the lock is
    /// held only briefly to clone the queue handles, so contention is negligible.
    pub ingress_queues:
        Arc<Mutex<BTreeMap<u16, Arc<crossbeam_queue::ArrayQueue<ActionFrame>>>>>,

    /// Per-client egress mpsc senders for TickFrames.
    pub egress_senders: Arc<BTreeMap<u16, tokio::sync::mpsc::Sender<TickFrame>>>,

    /// Current cell for each client's entity (client_id → cell_id u32).
    /// Updated by `validate_and_apply_frame` when a MoveToken is applied.
    pub client_cells: Arc<Mutex<BTreeMap<u16, u32>>>,

    /// Server-authoritative map from EntityId → owning client_id (T-02-06).
    pub entity_ownership: Arc<BTreeMap<EntityId, u16>>,

    /// Maps logical EntityId (shared-types) → raw flecs entity u64 for ECS lookup.
    /// Populated when clients connect (Plan 03). Empty in P2 bootstrap.
    pub entity_flecs_ids: Arc<BTreeMap<EntityId, u64>>,

    /// Flat-grid AOI hash for event fanout filtering (AOI_RADIUS = 3).
    /// Cell coordinates are stored as normalized f64 in the grid.
    /// For P2, we map cell_id u32 → grid coords using a linear mapping.
    pub flat_grid: Arc<FlatGrid>,

    /// Pending delta events collected this tick. Filled by `push_delta_event`;
    /// drained by `collect_delta_events` and `fanout_events`.
    pub pending_deltas: Arc<Mutex<Vec<DeltaEvent>>>,

    /// The current server tick, published by the tick loop and read by the async
    /// ingress tasks so they can stamp `ReplayFrame.arrived_at_tick` with the real
    /// server tick at receive time (WR-01) — not a per-stream frame ordinal.
    pub server_tick: Arc<AtomicU32>,
}

impl NetworkState {
    /// Push a delta event into the pending queue for this tick.
    pub fn push_delta_event(&self, event: DeltaEvent) {
        if let Ok(mut guard) = self.pending_deltas.lock() {
            guard.push(event);
        }
    }
}

// ---------------------------------------------------------------------------
// Dequeue + validate + apply
// ---------------------------------------------------------------------------

/// Drain all client ingress queues in BTreeMap key order (deterministic).
///
/// Returns a BTreeMap<client_id, Vec<ActionFrame>> of all frames dequeued.
/// Rate limited to 1 frame per client per lockstep tick (T-02-08).
///
/// # Determinism (D-07)
///
/// BTreeMap iteration is key-sorted, so ClientId 1 is always processed before
/// ClientId 2 regardless of network arrival order.
pub fn dequeue_action_frames(
    net: &NetworkState,
) -> BTreeMap<u16, Vec<ActionFrame>> {
    let mut result: BTreeMap<u16, Vec<ActionFrame>> = BTreeMap::new();

    // Snapshot the (client_id, queue handle) pairs under the lock, then release
    // it before popping so we never hold the registry lock while draining (the
    // queues themselves are lock-free ArrayQueues). BTreeMap clone preserves
    // key order — deterministic (D-07).
    let queues: BTreeMap<u16, Arc<crossbeam_queue::ArrayQueue<ActionFrame>>> =
        match net.ingress_queues.lock() {
            Ok(g) => g.clone(),
            Err(_) => return result,
        };

    // Iterate in BTreeMap key order — deterministic (D-07).
    for (&client_id, queue) in &queues {
        // T-02-08: at most 1 frame per client per lockstep tick.
        if let Some(frame) = queue.pop() {
            // Check if there are more frames than allowed (rate excess).
            if queue.len() > 0 {
                tracing::warn!(
                    client_id,
                    excess = queue.len(),
                    "rate limit: client submitted multiple frames in one lockstep tick — excess left in queue"
                );
            }
            result.entry(client_id).or_default().push(frame);
        }
    }

    result
}

/// Validate and apply a single ActionFrame to the ECS world.
///
/// Validations performed:
/// - T-02-06: entity_id must be owned by sending client_id
/// - T-02-07: from_cell must match entity's current ECS CellId component
/// - T-02-07: to_cell adjacency stub (always accepted in P2; full check in P4 — TODO)
/// - T-02-10: frame.tick must be within REPLAY_WINDOW of server_current_tick
///
/// On success: updates the ECS CellId component and records a DeltaEvent.
/// On failure: logs a warn and returns without mutation.
pub fn validate_and_apply_frame(
    world: &World,
    frame: &ActionFrame,
    client_id: u16,
    net: &NetworkState,
    server_tick: u32,
) {
    // T-02-10: reject stale replay frames.
    if server_tick > frame.tick.saturating_add(REPLAY_WINDOW) {
        tracing::warn!(
            client_id,
            frame_tick = frame.tick,
            server_tick,
            replay_window = REPLAY_WINDOW,
            "rejected stale ActionFrame (T-02-10 replay protection)"
        );
        return;
    }

    match &frame.action {
        ClientAction::MoveToken {
            entity_id,
            from_cell,
            to_cell,
        } => {
            // T-02-06: verify entity ownership.
            let owned_by = net.entity_ownership.get(entity_id);
            if owned_by != Some(&client_id) {
                tracing::warn!(
                    client_id,
                    entity_id = entity_id.0,
                    actual_owner = owned_by.copied().unwrap_or(u16::MAX),
                    "rejected spoofed MoveToken — entity not owned by client (T-02-06)"
                );
                return;
            }

            // T-02-07: verify from_cell matches current ECS state.
            // Look up the raw flecs entity u64 from the entity_flecs_ids map.
            let flecs_raw = match net.entity_flecs_ids.get(entity_id) {
                Some(&raw) => raw,
                None => {
                    tracing::warn!(
                        client_id,
                        entity_id = entity_id.0,
                        "rejected MoveToken — entity not registered in flecs_ids map"
                    );
                    return;
                }
            };
            let entity_ref = world.entity_from_id(Entity::from(flecs_raw));

            // T-02-07: check from_cell matches entity's current ECS cell.
            // Use Option<&T> get pattern (flecs_ecs safe get API).
            let validation_result: Option<u32> =
                entity_ref.get::<Option<&CellIdComponent>>(|opt| opt.map(|c| c.0));

            match validation_result {
                Some(current) if current != *from_cell => {
                    tracing::warn!(
                        client_id,
                        entity_id = entity_id.0,
                        claimed_from = from_cell,
                        actual_cell = current,
                        "rejected MoveToken — from_cell does not match ECS cell (T-02-07)"
                    );
                    return;
                }
                None => {
                    tracing::warn!(
                        client_id,
                        entity_id = entity_id.0,
                        "rejected MoveToken — entity has no CellId component"
                    );
                    return;
                }
                _ => {}
            }

            // TODO P4: validate to_cell adjacency against the Voronoi neighbor graph.
            // For P2, all to_cell values are accepted (stub per plan spec).

            // Apply the move: update ECS CellId component.
            entity_ref.set(CellIdComponent(*to_cell));

            // Update client_cells tracking map.
            if let Ok(mut cells) = net.client_cells.lock() {
                cells.insert(client_id, *to_cell);
            }

            // Record DeltaEvent for fanout.
            net.push_delta_event(DeltaEvent::EntityMoved {
                id: *entity_id,
                from_cell: *from_cell,
                to_cell: *to_cell,
            });

            tracing::info!(
                client_id,
                entity_id = entity_id.0,
                from_cell,
                to_cell,
                "MoveToken applied"
            );
        }

        ClientAction::Attack { .. } | ClientAction::Ritual { .. } => {
            // Declared in schema but not wired in P2 (D-01).
            tracing::info!(client_id, "Attack/Ritual action received — not wired in P2");
        }

        ClientAction::Ping => {
            tracing::info!(client_id, "Ping received");
        }
    }
}

// ---------------------------------------------------------------------------
// Collect + fanout
// ---------------------------------------------------------------------------

/// Collect all pending delta events from this tick and return them.
///
/// Drains `net.pending_deltas` — after this call the queue is empty.
pub fn collect_delta_events(net: &NetworkState) -> Vec<DeltaEvent> {
    if let Ok(mut guard) = net.pending_deltas.lock() {
        std::mem::take(&mut *guard)
    } else {
        Vec::new()
    }
}

/// Fan out delta events to all connected clients filtered by AOI radius 3.
///
/// For each client with a known cell position, queries `flat_grid.aoi_entities`
/// around the client's current cell. If any event's source cell is within the
/// AOI of the client, the event is included in that client's TickFrame.
///
/// The TickFrame is sent via the client's bounded egress mpsc::Sender.
/// A full sender (back-pressure) logs a warn and skips the client for this tick.
///
/// # P2 coordinate mapping
///
/// flat_grid uses normalized f64 positions. We map cell_id → f64 via:
///   x = (cell_id % 1000) as f64 / 1000.0
///   y = (cell_id / 1000) as f64 / 1000.0
/// This is a placeholder — the real mapping uses Azgaar centroid data (P3).
pub fn fanout_events(events: &[DeltaEvent], net: &NetworkState, tick: u32) {
    if events.is_empty() {
        return;
    }

    let client_cells = match net.client_cells.lock() {
        Ok(g) => g.clone(),
        Err(_) => return,
    };

    for (&client_id, sender) in net.egress_senders.as_ref() {
        // Look up the client's current cell position for AOI calculation.
        let client_cell = match client_cells.get(&client_id) {
            Some(&c) => c,
            None => continue, // No known position — skip this client.
        };

        // Map cell_id to normalized coordinates for the AOI grid-cell computation.
        let (cx, cy) = cell_id_to_coords(client_cell);
        let (cc, cr) = coords_to_grid_cell(cx, cy, net.flat_grid.cell_size);

        // WR-04: fanout is gated by a single mechanism — grid-cell distance between
        // the event's source cell and the client's cell. The previous code also
        // called `flat_grid.aoi_entities(...)` and then discarded the result via
        // `let _ = aoi_set;`; that dead call is removed. (The flat_grid token index
        // is not populated in P2; per-entity AOI by token is a P3 concern.)
        let relevant: Vec<DeltaEvent> = events
            .iter()
            .filter(|event| {
                // WR-05: EntityDespawned now carries its last-known cell, so all
                // event variants AOI-filter against a real source cell.
                let source_cell = event_source_cell(event);
                let (ex, ey) = cell_id_to_coords(source_cell);
                let (ec, er) = coords_to_grid_cell(ex, ey, net.flat_grid.cell_size);
                let dc = (ec - cc).unsigned_abs() as i32;
                let dr = (er - cr).unsigned_abs() as i32;
                dc <= AOI_RADIUS && dr <= AOI_RADIUS
            })
            .cloned()
            .collect();

        if relevant.is_empty() {
            continue;
        }

        let frame = TickFrame {
            tick,
            events: relevant,
        };

        // Non-blocking send — drop if the egress channel is full (back-pressure).
        match sender.try_send(frame) {
            Ok(_) => {}
            Err(tokio::sync::mpsc::error::TrySendError::Full(_)) => {
                tracing::warn!(client_id, tick, "egress channel full — dropping TickFrame");
            }
            Err(tokio::sync::mpsc::error::TrySendError::Closed(_)) => {
                tracing::info!(client_id, "egress channel closed — client disconnected");
            }
        }
    }
}

/// Map a cell_id u32 to normalized [0,1] coordinates for the flat grid.
///
/// P2 stub: linear mapping. Real mapping uses Azgaar centroid data (P3).
fn cell_id_to_coords(cell_id: u32) -> (f64, f64) {
    let x = (cell_id % 1000) as f64 / 1000.0_f64;
    let y = (cell_id / 1000) as f64 / 1000.0_f64;
    (x, y)
}

/// Convert normalized coords to grid cell (column, row) using the given cell_size.
fn coords_to_grid_cell(x: f64, y: f64, cell_size: f64) -> (i32, i32) {
    ((x / cell_size) as i32, (y / cell_size) as i32)
}

/// Extract the source cell from a DeltaEvent for AOI filtering.
fn event_source_cell(event: &DeltaEvent) -> u32 {
    match event {
        DeltaEvent::EntityMoved { from_cell, .. } => *from_cell,
        DeltaEvent::EntitySpawned { cell, .. } => *cell,
        // WR-05: use the entity's last-known cell, not `id.0 as u32` (which was the
        // low 32 bits of the packed EntityId — a nonsensical cell key).
        DeltaEvent::EntityDespawned { cell, .. } => *cell,
    }
}

// ---------------------------------------------------------------------------
// Core tick functions (unchanged from P1)
// ---------------------------------------------------------------------------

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
        execute_tick(world, tick_num as u64, None);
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
        let _did_progress = execute_tick(world, tick_num, None);
        tick_num = tick_num.saturating_add(1);
    }
}

/// Run the simulation tick loop with network integration for the given wall-clock duration.
///
/// Same timing semantics as `run_for_duration`, but fires the lockstep network tick
/// (dequeue + fanout) every 4th ECS tick via the provided `NetworkState`.
///
/// # Arguments
///
/// * `world` - Reference to the flecs World.
/// * `duration` - How long to run the tick loop.
/// * `net` - Shared network state for lockstep integration.
pub fn run_for_duration_net(world: &World, duration: Duration, net: &NetworkState) {
    let loop_start = Instant::now();
    let mut tick_num: u64 = 0;

    while loop_start.elapsed() < duration {
        let _did_progress = execute_tick(world, tick_num, Some(net));
        tick_num = tick_num.saturating_add(1);
    }
}

/// Execute a single world tick and emit tracing metrics.
///
/// When `net_state` is `Some`, fires the lockstep network tick every 4th ECS tick
/// (tick_num % 4 == 0): dequeue ActionFrames, apply moves, fanout DeltaEvents.
///
/// Returns the bool returned by `world.progress()` (false if `world.quit()` was called).
fn execute_tick(world: &World, tick_num: u64, net_state: Option<&NetworkState>) -> bool {
    let tick_start = Instant::now();

    // Lockstep tick: dequeue and apply ActionFrames BEFORE world.progress().
    let server_tick = tick_num as u32;
    if let Some(net) = net_state {
        // WR-01: publish the current server tick so async ingress tasks can stamp
        // arrived_at_tick with the real tick at receive time.
        net.server_tick.store(server_tick, Ordering::Relaxed);
        if tick_num % 4 == 0 {
            let frames = dequeue_action_frames(net);
            for (client_id, client_frames) in &frames {
                for frame in client_frames {
                    validate_and_apply_frame(world, frame, *client_id, net, server_tick);
                }
            }
        }
    }

    let did_progress = world.progress();

    let tick_elapsed = tick_start.elapsed();
    let tick_us = tick_elapsed.as_micros() as u64;

    // Retrieve world metadata for metrics.
    let world_info = world.info();
    let archetype_count = world_info.table_count as u64;
    let entity_count: u64 = 0;

    info!(
        tick = tick_num,
        tick_us,
        archetype_count,
        entity_count,
        "tick complete"
    );

    // Lockstep tick: fanout DeltaEvents AFTER world.progress().
    if let Some(net) = net_state {
        if tick_num % 4 == 0 {
            let events = collect_delta_events(net);
            fanout_events(&events, net, server_tick);
        }
    }

    // Sleep the remainder of the tick budget (if any).
    if tick_elapsed < TICK_BUDGET {
        let remaining = TICK_BUDGET - tick_elapsed;
        std::thread::sleep(remaining);
    }

    did_progress
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::sync::{Arc, Mutex};

    use crossbeam_queue::ArrayQueue;
    use flecs_ecs::prelude::*;
    use shared_types::entity_id::EntityId;
    use shared_types::wire_protocol::{ActionFrame, ClientAction, DeltaEvent, TickFrame};
    use tokio::sync::mpsc;

    use super::*;

    // ---------------------------------------------------------------------------
    // Test helpers
    // ---------------------------------------------------------------------------

    /// Build a minimal NetworkState for testing.
    /// Returns the NetworkState plus the raw flecs entity IDs map for caller use.
    fn make_network_state(
        clients: &[(u16, u32)], // (client_id, current_cell)
        ownership: Vec<(EntityId, u16)>,
        flecs_ids: Vec<(EntityId, u64)>,
    ) -> (
        NetworkState,
        BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>>,
        BTreeMap<u16, mpsc::Receiver<TickFrame>>,
    ) {
        let mut ingress_map: BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>> = BTreeMap::new();
        let mut egress_senders_map: BTreeMap<u16, tokio::sync::mpsc::Sender<TickFrame>> =
            BTreeMap::new();
        let mut egress_receivers_map: BTreeMap<u16, mpsc::Receiver<TickFrame>> = BTreeMap::new();
        let mut client_cells_map: BTreeMap<u16, u32> = BTreeMap::new();

        for &(client_id, cell) in clients {
            ingress_map.insert(client_id, Arc::new(ArrayQueue::new(64)));
            let (tx, rx) = mpsc::channel(16);
            egress_senders_map.insert(client_id, tx);
            egress_receivers_map.insert(client_id, rx);
            client_cells_map.insert(client_id, cell);
        }

        let mut ownership_map: BTreeMap<EntityId, u16> = BTreeMap::new();
        for (eid, cid) in ownership {
            ownership_map.insert(eid, cid);
        }

        let mut flecs_ids_map: BTreeMap<EntityId, u64> = BTreeMap::new();
        for (eid, raw) in flecs_ids {
            flecs_ids_map.insert(eid, raw);
        }

        let flat_grid = FlatGrid::new(0.001); // small cell_size for P2 test

        let net = NetworkState {
            ingress_queues: Arc::new(Mutex::new(ingress_map.clone())),
            egress_senders: Arc::new(egress_senders_map),
            client_cells: Arc::new(Mutex::new(client_cells_map)),
            entity_ownership: Arc::new(ownership_map),
            entity_flecs_ids: Arc::new(flecs_ids_map),
            flat_grid: Arc::new(flat_grid),
            pending_deltas: Arc::new(Mutex::new(Vec::new())),
            server_tick: Arc::new(AtomicU32::new(0)),
        };

        (net, ingress_map, egress_receivers_map)
    }

    /// Create a flecs entity with CellId and return its raw flecs entity u64.
    fn make_entity_at(world: &World, cell: u32) -> u64 {
        let e = world.entity();
        e.set(CellIdComponent(cell));
        e.id().0
    }

    // ---------------------------------------------------------------------------
    // Existing tick tests (must still pass — backward compat)
    // ---------------------------------------------------------------------------

    /// Test that the tick loop executes without panicking on a freshly created world.
    #[test]
    fn tick_loop_runs_without_panic() {
        let world = World::new();
        run_n_ticks(&world, 3);
    }

    /// Test that archetype_count stays flat across 5 ticks with no entity changes.
    #[test]
    fn archetype_count_stable_with_no_mutations() {
        let world = World::new();
        let initial_tables = world.info().table_count;
        run_n_ticks(&world, 5);
        let final_tables = world.info().table_count;
        assert_eq!(
            initial_tables, final_tables,
            "archetype count must not change across 5 ticks with no mutations"
        );
    }

    // ---------------------------------------------------------------------------
    // Test 1: dequeue_action_frames dequeues in BTreeMap order
    // ---------------------------------------------------------------------------

    #[test]
    fn tick_dequeue_btreemap_order() {
        let entity_1 = EntityId(0x0001_0000_0000_0001);
        let entity_2 = EntityId(0x0001_0000_0000_0002);

        let (net, ingress, _) = make_network_state(
            &[(1, 10), (2, 20)],
            vec![(entity_1, 1), (entity_2, 2)],
            vec![],
        );

        // Push a frame for client 2 FIRST, then client 1.
        let frame2 = ActionFrame {
            tick: 0,
            action: ClientAction::MoveToken {
                entity_id: entity_2,
                from_cell: 20,
                to_cell: 21,
            },
        };
        let frame1 = ActionFrame {
            tick: 0,
            action: ClientAction::MoveToken {
                entity_id: entity_1,
                from_cell: 10,
                to_cell: 11,
            },
        };

        ingress[&2].push(frame2).unwrap();
        ingress[&1].push(frame1).unwrap();

        let result = dequeue_action_frames(&net);

        // BTreeMap key order: client 1 before client 2.
        let keys: Vec<u16> = result.keys().copied().collect();
        assert_eq!(keys, vec![1u16, 2u16], "dequeue must be in BTreeMap key order");
    }

    // ---------------------------------------------------------------------------
    // Test 2: MoveToken updates the ECS cell component
    // ---------------------------------------------------------------------------

    #[test]
    fn tick_move_token_updates_ecs_cell() {
        let entity_id = EntityId(0x0001_0000_0000_0042);
        let world = World::new();
        let flecs_raw = make_entity_at(&world, 100);

        let (net, _, _) = make_network_state(
            &[(1, 100)],
            vec![(entity_id, 1)],
            vec![(entity_id, flecs_raw)],
        );

        let frame = ActionFrame {
            tick: 0,
            action: ClientAction::MoveToken {
                entity_id,
                from_cell: 100,
                to_cell: 200,
            },
        };

        validate_and_apply_frame(&world, &frame, 1, &net, 0);

        // Verify the ECS CellId was updated.
        let e = world.entity_from_id(Entity::from(flecs_raw));
        let cell: Option<u32> = e.get::<Option<&CellIdComponent>>(|opt| opt.map(|c| c.0));
        assert_eq!(cell, Some(200u32), "ECS CellId must be updated to to_cell after MoveToken");
    }

    // ---------------------------------------------------------------------------
    // Test 3: MoveToken with non-owned entity is rejected
    // ---------------------------------------------------------------------------

    #[test]
    fn tick_move_token_rejects_unowned_entity() {
        // entity_id is owned by client 2, but client 1 tries to move it.
        let entity_id = EntityId(0x0001_0000_0000_0099);
        let world = World::new();
        let flecs_raw = make_entity_at(&world, 20);

        let (net, _, _) = make_network_state(
            &[(1, 10), (2, 20)],
            vec![(entity_id, 2)], // owned by client 2
            vec![(entity_id, flecs_raw)],
        );

        let frame = ActionFrame {
            tick: 0,
            action: ClientAction::MoveToken {
                entity_id,
                from_cell: 20,
                to_cell: 30,
            },
        };

        // Client 1 tries to move client 2's entity — must be rejected.
        validate_and_apply_frame(&world, &frame, 1, &net, 0);

        // Verify ECS cell was NOT changed.
        let e = world.entity_from_id(Entity::from(flecs_raw));
        let cell: Option<u32> = e.get::<Option<&CellIdComponent>>(|opt| opt.map(|c| c.0));
        assert_eq!(cell, Some(20u32), "ECS cell must not change when ownership check fails");

        // Verify no delta event was emitted.
        let deltas = collect_delta_events(&net);
        assert!(deltas.is_empty(), "no DeltaEvent must be emitted for a rejected frame");
    }

    // ---------------------------------------------------------------------------
    // Test 4: fanout_events sends EntityMoved to clients whose AOI covers the event
    // ---------------------------------------------------------------------------

    #[tokio::test]
    async fn tick_fanout_sends_to_client_in_aoi() {
        // Client 1 is at cell 100; event source is also cell 100 → same grid cell.
        let (net, _, mut receivers) =
            make_network_state(&[(1, 100)], vec![], vec![]);

        // Push event with source cell 100.
        let events = vec![DeltaEvent::EntityMoved {
            id: EntityId(1),
            from_cell: 100,
            to_cell: 101,
        }];

        // Insert the client's position into the flat_grid so AOI has something to hit.
        // (cell 100 maps to x=0.1, y=0.0 in our stub mapping)
        // The event source (cell 100) maps to the same coords, so it's within AOI.

        fanout_events(&events, &net, 0);

        // Small yield to allow async work — but fanout_events is sync (try_send).
        let rx = receivers.get_mut(&1).unwrap();
        // try_recv should have a TickFrame.
        match rx.try_recv() {
            Ok(frame) => {
                assert_eq!(frame.tick, 0);
                assert_eq!(frame.events.len(), 1);
            }
            Err(_) => panic!("client 1 should have received a TickFrame"),
        }
    }

    // ---------------------------------------------------------------------------
    // Test 5: fanout_events sends nothing to clients whose AOI is far from the event
    // ---------------------------------------------------------------------------

    #[tokio::test]
    async fn tick_fanout_skips_client_outside_aoi() {
        // Client 1 is at cell 1 (x≈0.001, y≈0.0).
        // Event source is cell 999 (x≈0.999, y≈0.0) — far away.
        // With cell_size=0.001 and AOI_RADIUS=3, the event is many grid cells away.
        let (net, _, mut receivers) = make_network_state(&[(1, 1)], vec![], vec![]);

        let events = vec![DeltaEvent::EntityMoved {
            id: EntityId(2),
            from_cell: 999,
            to_cell: 998,
        }];

        fanout_events(&events, &net, 0);

        let rx = receivers.get_mut(&1).unwrap();
        assert!(
            rx.try_recv().is_err(),
            "client 1 must NOT receive events from cells outside its AOI"
        );
    }

    // ---------------------------------------------------------------------------
    // Test 6: lockstep fires on tick_num % 4 == 0 only
    // ---------------------------------------------------------------------------

    #[test]
    fn tick_lockstep_fires_every_4th_tick() {
        let entity_id = EntityId(0x0001_0000_0000_0001);
        let world = World::new();
        let flecs_raw = make_entity_at(&world, 10);

        let (net, ingress, _) = make_network_state(
            &[(1, 10)],
            vec![(entity_id, 1)],
            vec![(entity_id, flecs_raw)],
        );

        // Push a frame into the ingress queue.
        let push_frame = || {
            ingress[&1]
                .push(ActionFrame {
                    tick: 0,
                    action: ClientAction::MoveToken {
                        entity_id,
                        from_cell: 10,
                        to_cell: 11,
                    },
                })
                .ok();
        };

        // On tick 1 (not % 4), no dequeue should happen.
        push_frame();
        execute_tick(&world, 1, Some(&net));

        // Frame should still be in the queue (not dequeued on tick 1).
        assert_eq!(ingress[&1].len(), 1, "frame must remain in queue on non-lockstep tick");

        // On tick 4 (% 4 == 0), dequeue fires.
        execute_tick(&world, 4, Some(&net));

        // Frame should be consumed on tick 4.
        assert_eq!(ingress[&1].len(), 0, "frame must be consumed on lockstep tick (% 4 == 0)");
    }
}
