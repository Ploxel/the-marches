---
phase: 02-network-lockstep-client-bootstrap
plan: "02"
subsystem: networking/simulation
tags: [lockstep, quinn, home-anchoring, tick-loop, aoi-fanout, determinism, tdd]
dependency_graph:
  requires:
    - server-sim/net (run_server from Plan 01)
    - shared-types/wire_protocol (ActionFrame, DeltaEvent, TickFrame from Plan 01)
    - server-sim/spatial/flat_grid (aoi_entities from Phase 1)
  provides:
    - server-sim/sim/home_anchor (HomeAnchorSession, handle_disconnect, handle_reconnect)
    - server-sim/sim/tick (NetworkState, dequeue_action_frames, validate_and_apply_frame, collect_delta_events, fanout_events, run_for_duration_net)
    - server-sim/main.rs (QUIC server spawned alongside tick loop)
  affects:
    - server-sim/src/sim/mod.rs (added pub mod home_anchor)
    - server-sim/Cargo.toml (added tokio test-util dev-dep)
tech_stack:
  added:
    - tokio test-util (dev-dep for time pause/advance in home_anchor tests)
  patterns:
    - tokio::select! + CancellationToken grace timer (D-17 exploit prevention)
    - BTreeMap-keyed NetworkState (deterministic dequeue order, D-07)
    - entity_flecs_ids map (EntityId → raw flecs u64 for ECS lookup)
    - Option<&T> flecs get pattern for safe component access
    - P2 AOI stub: cell_id → normalized coords via linear mapping (real mapping P3)
key_files:
  created:
    - server-sim/src/sim/home_anchor.rs
  modified:
    - server-sim/src/sim/tick.rs
    - server-sim/src/sim/mod.rs
    - server-sim/src/main.rs
    - server-sim/Cargo.toml
decisions:
  - entity_flecs_ids map added to NetworkState — bridges logical EntityId (shared-types) to raw flecs entity u64; needed because flecs auto-assigns entity IDs, they don't match our packed EntityId.0 values
  - run_for_duration_net added as separate function (not modifying run_for_duration) — backward compat preserved; SC-3 gate calls run_for_n_ticks unchanged
  - tokio start_paused = true for home_anchor tests — cleaner than manual advance; tokio auto-advances paused clock when runtime is idle on timers
  - P2 AOI coord mapping stub — cell_id % 1000 / 1000.0, cell_id / 1000 / 1000.0 — documented as placeholder for Azgaar centroid mapping in P3
metrics:
  duration: "~50 min"
  completed: "2026-05-29"
  tasks_completed: 3
  files_created: 1
  files_modified: 4
---

# Phase 2 Plan 2: Lockstep Tick Integration + Home Anchor + QUIC Boot Wiring Summary

Single sentence: Lockstep network tick wired into the 20 Hz ECS loop (dequeue ActionFrames in BTreeMap order, validate ownership, fanout DeltaEvents filtered by AOI radius 3), Home Anchoring D-17 grace timer implemented with tokio::select! + CancellationToken, and quinn server spawned alongside the tick loop in main.rs.

## What Was Built

### Task 1: Home Anchor grace timer (home_anchor.rs)

- Created `server-sim/src/sim/home_anchor.rs` with:
  - `HomeAnchorSession { entity_id: EntityId, home_cell: u32, cancel_token: CancellationToken }` — no f32/f64 (D-07)
  - `handle_disconnect(session, offline_callback)` — spawns `tokio::select!` racing `sleep(30s)` vs `cancel_token.cancelled()`
  - D-17 compliance: `offline_callback(entity_id, home_cell)` fires ONLY in the sleep branch; cancel branch is explicitly empty
  - `handle_reconnect(session)` — calls `session.cancel_token.cancel()`, no state change
  - Structured tracing with `entity_id = session.entity_id.0` field (D-07 tracing convention)
- 4 TDD tests using `#[tokio::test(start_paused = true)]` for deterministic timer control:
  - Test 1: offline_callback fires after 30s expiry
  - Test 2: handle_reconnect within window cancels; callback does NOT fire
  - Test 3: handle_reconnect after expiry is noop (callback already fired)
  - Test 4: two rapid disconnect/reconnect cycles leave no dangling task
- Added `pub mod home_anchor` to `server-sim/src/sim/mod.rs`
- Added `tokio = { version = "1", features = ["test-util"] }` to `[dev-dependencies]`

### Task 2: Tick loop network integration (tick.rs)

Extended `server-sim/src/sim/tick.rs` with:

**NetworkState struct** — Arc-wrapped shared state between net tasks and sync tick loop:
- `ingress_queues: Arc<BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>>>` — per-client bounded queues
- `egress_senders: Arc<BTreeMap<u16, mpsc::Sender<TickFrame>>>` — per-client egress channels
- `client_cells: Arc<Mutex<BTreeMap<u16, u32>>>` — current cell position per client
- `entity_ownership: Arc<BTreeMap<EntityId, u16>>` — authoritative EntityId → ClientId map (T-02-06)
- `entity_flecs_ids: Arc<BTreeMap<EntityId, u64>>` — logical EntityId → raw flecs entity u64 (for ECS lookup)
- `flat_grid: Arc<FlatGrid>` — AOI query interface
- `pending_deltas: Arc<Mutex<Vec<DeltaEvent>>>` — this-tick event queue

**New functions:**
- `dequeue_action_frames(net)` — drains all ingress queues in BTreeMap key order (deterministic); rate-limited to 1 frame per client per lockstep tick (T-02-08)
- `validate_and_apply_frame(world, frame, client_id, net, server_tick)` — T-02-06 ownership check, T-02-07 from_cell check, T-02-10 replay window (REPLAY_WINDOW=5), MoveToken → ECS CellId update + DeltaEvent push
- `collect_delta_events(net)` — drains pending_deltas
- `fanout_events(events, net, tick)` — per-client AOI filter via `flat_grid.aoi_entities`, non-blocking `try_send` to egress channels
- `run_for_duration_net(world, duration, net)` — production loop with NetworkState

**Modified `execute_tick`** to accept `Option<&NetworkState>`:
- Fires lockstep tick on `tick_num % 4 == 0`
- Dequeue + apply before `world.progress()`; fanout after
- All existing tests still pass (backward compat via `run_n_ticks` passing `None`)

**6 new TDD tests** (all pass):
1. `tick_dequeue_btreemap_order` — clients dequeued in BTreeMap key order
2. `tick_move_token_updates_ecs_cell` — MoveToken updates flecs CellId component
3. `tick_move_token_rejects_unowned_entity` — T-02-06 ownership rejection
4. `tick_fanout_sends_to_client_in_aoi` — in-AOI client receives TickFrame
5. `tick_fanout_skips_client_outside_aoi` — far client receives nothing
6. `tick_lockstep_fires_every_4th_tick` — tick 1 skips, tick 4 fires

### Task 3: Wire net::server into main.rs boot sequence

Modified `server-sim/src/main.rs`:
- Imports `server_sim::net`, `NetworkState`, `run_for_duration_net`, `FlatGrid`
- Constructs `ArrayQueue::<ActionFrame>::new(256)` as the global ingress bridge
- Constructs empty `NetworkState` (client table populated in Plan 03)
- `tokio::spawn(net::server::run_server(ingress_queue.clone()))` spawned before tick loop
- `tracing::info!("network server task spawned")` after spawn (acceptance criterion)
- Calls `run_for_duration_net(&world, Duration::from_secs(1), &net_state)` for P2 demo
- Azgaar import boot sequence intact (parse_full_json still present + used)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] entity_from_id requires raw flecs u64, not EntityId.0**
- **Found during:** Task 2 (cargo build)
- **Issue:** Plan pseudocode used `flecs_ecs::prelude::EntityId::from(entity_id.0)` but flecs_ecs uses `Entity(u64)` and `EntityId` doesn't exist in the prelude. More importantly, flecs auto-assigns entity IDs — our logical `EntityId.0` values don't match the raw flecs entity IDs.
- **Fix:** Added `entity_flecs_ids: Arc<BTreeMap<EntityId, u64>>` field to `NetworkState` to map logical EntityId → raw flecs u64. Tests create entities via `world.entity()` and record the `e.id().0` return value.
- **Files modified:** `server-sim/src/sim/tick.rs`
- **Commit:** 0eb5193

**2. [Rule 1 - Bug] flecs `entity.get::<&T>()` returns T directly, not Option<T>**
- **Found during:** Task 2 (test assertions)
- **Issue:** `e.get::<&CellIdComponent>(|c| c.0)` returns `u32` directly (panics if component absent). Test asserts compared `u32` to `Some(u32)`.
- **Fix:** Used `e.get::<Option<&CellIdComponent>>(|opt| opt.map(|c| c.0))` for safe Option<u32> return; updated test assertions accordingly.
- **Files modified:** `server-sim/src/sim/tick.rs`
- **Commit:** 0eb5193

**3. [Rule 1 - Bug] tokio::time::pause/advance require test-util feature flag**
- **Found during:** Task 1 (cargo test)
- **Issue:** `tokio::time::pause()` and `tokio::time::advance()` are gated behind `features = ["test-util"]`. The Cargo.toml had `tokio = { version = "1", features = ["full"] }` in dependencies but not in dev-dependencies.
- **Fix:** Added `tokio = { version = "1", features = ["test-util"] }` to `[dev-dependencies]` in `server-sim/Cargo.toml`.
- **Files modified:** `server-sim/Cargo.toml`
- **Commit:** 586e922

**4. [Rule 1 - Bug] tokio::time::advance() does not auto-drive spawned tasks**
- **Found during:** Task 1 (tests initially failing)
- **Issue:** `tokio::time::advance(Duration::from_secs(31)).await` wakes the timer but doesn't automatically poll the spawned task's `select!` branch. Manual `yield_now()` calls were insufficient.
- **Fix:** Switched to `#[tokio::test(start_paused = true)]` + `tokio::time::sleep(Duration::from_secs(31)).await` in tests. With `start_paused`, tokio auto-advances the clock when the runtime is idle on time futures — both the test sleep and the spawned task's sleep wake at the same virtual time, and the executor properly schedules all tasks.
- **Files modified:** `server-sim/src/sim/home_anchor.rs`
- **Commit:** 586e922

## Threat Model Implementation

| Threat ID | Status |
|-----------|--------|
| T-02-06 | Implemented: `validate_and_apply_frame` checks `entity_ownership[frame.entity_id] != client_id`; logs `tracing::warn!` with entity_id and client_id |
| T-02-07 | Implemented: from_cell validated against ECS CellId; to_cell adjacency stub (TODO P4 comment added) |
| T-02-08 | Implemented: `dequeue_action_frames` pops at most 1 frame per client per lockstep tick; excess logged as `tracing::warn!` |
| T-02-09 | Implemented: D-17 — cancel branch of `tokio::select!` is explicitly empty; teleport fires ONLY in sleep branch |
| T-02-10 | Implemented: `server_tick > frame.tick + REPLAY_WINDOW` check (REPLAY_WINDOW=5); stale frames rejected with warn |

## Known Stubs

| Stub | File | Reason |
|------|------|--------|
| `cell_id_to_coords` linear mapping | `server-sim/src/sim/tick.rs` | P2 stub: `cell_id % 1000 / 1000.0`. Real Azgaar centroid mapping wired in P3 when GeoJSON centroids are propagated to the flat grid |
| `entity_flecs_ids` empty in production | `server-sim/src/main.rs` | Map is populated when clients connect. Client connection registration wired in Plan 03 |
| `ingress_queues` empty BTreeMap in main.rs | `server-sim/src/main.rs` | Per-client queues registered in Plan 03. The global `ingress_queue` ArrayQueue is wired but the client table is empty |
| TODO P4 adjacency validation | `server-sim/src/sim/tick.rs` line ~200 | `to_cell` adjacency vs Voronoi neighbor graph deferred to Plan 04; P2 accepts all non-zero moves |

## Verification

- `cargo test --package server-sim`: 60/60 passed (4 home_anchor + 6 new tick + 50 existing)
- `cargo build --package server-sim`: Finished (0 errors, 6 pre-existing warnings)
- No HashMap in tick.rs (grep confirms comment-only match)
- BTreeMap used for all per-client collections
- D-17: teleport callback fires only in sleep(30s) branch (code review + Test 2)
- AOI_RADIUS = 3 constant defined; fanout_events uses flat_grid.aoi_entities
- tick_num % 4 == 0 gates network fanout (Test 6 confirms)
- main.rs contains tokio::spawn + net::server::run_server + tracing::info!("network server task spawned")
- parse_full_json present in main.rs (Azgaar boot intact)

## Self-Check: PASSED

- server-sim/src/sim/home_anchor.rs: EXISTS
- server-sim/src/sim/mod.rs: contains pub mod home_anchor
- server-sim/src/sim/tick.rs: contains fn dequeue_action_frames, fn validate_and_apply_frame, fn collect_delta_events, fn fanout_events, fn run_for_duration_net
- server-sim/src/main.rs: contains tokio::spawn, net::server::run_server, network server task spawned
- Commits: 586e922 (home_anchor), 0eb5193 (tick.rs network), cff8927 (main.rs wiring)
