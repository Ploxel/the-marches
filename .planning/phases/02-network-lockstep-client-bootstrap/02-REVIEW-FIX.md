---
phase: 02-network-lockstep-client-bootstrap
fixed_at: 2026-05-29
review_path: .planning/phases/02-network-lockstep-client-bootstrap/02-REVIEW.md
iteration: 1
findings_in_scope: 13
fixed: 14
skipped: 0
status: all_fixed
---

# Phase 2: Code Review Fix Report

**Source review:** 02-REVIEW.md
**Scope:** all 4 Critical (CR-01..CR-04) + all 9 Warning (WR-01..WR-09), plus one
trivial adjacent Info fix (IN-05).

## Summary

- Findings in scope: 13 (4 Critical + 9 Warning)
- Fixed: 14 (13 in-scope + IN-05 trivial adjacent)
- Skipped / deferred: 0 in-scope; Info IN-01..IN-04, IN-06 intentionally not addressed (out of scope)

## Verification

- `cargo build --workspace` — success
- `cargo test --workspace` — 80 passed, 0 failed (4 pre-existing ignored: seeder
  Azgaar-file test + geojson/kdtree doctests)
- `cargo test -- replay_determinism --nocapture` — passes and now exercises the
  real `run_replay()` path (world_hash = `bd56389496cc4994`).

## Fixed Issues

### Commit 9d1d6c3 — replay determinism (CR-01, CR-02, WR-02, WR-06, WR-09)

`server-sim/src/net/replay.rs`

- **CR-01 (fixed):** `apply_replay_frame` now resolves the exact entity by
  `entity_id` via a seeded `EntityId -> raw flecs id` map, mirroring
  `tick.rs::validate_and_apply_frame`, and moves exactly one entity. Added a
  regression test (`run_replay_moves_only_targeted_entity_in_shared_cell`) where
  two entities share `from_cell` — the old by-cell algorithm would have moved both.
- **CR-02 (fixed):** `replay_determinism` and the other replay tests now call
  `run_replay(&runner, seed, &initial)` against the loaded runner and assert the
  returned hash == live hash == footer. The CI determinism gate now exercises the
  production replay function instead of a hand-rolled inline world. `run_replay`
  gained an `&[InitialEntity]` parameter so the replay world starts from the same
  initial state the live run did.
- **WR-02 (fixed):** `run_replay` iterates `0..=final_tick`, applying each tick's
  frames then calling `world.progress()` once per tick (mirrors `execute_tick`),
  instead of applying all frames then a single `progress()`.
- **WR-06 (fixed):** `ReplayRunner::load` bounds file size
  (`MAX_REPLAY_FILE_BYTES` = 64 MiB), per-frame length (`MAX_REPLAY_FRAME_LEN` =
  4096), and frame count (`MAX_REPLAY_FRAMES`), and rejects zero-length frames.
- **WR-09 (fixed):** `from_cell`/`to_cell` are bound in the single outer
  `MoveToken` pattern; the double-destructure and dead `else { return }` are gone.

### Commit ab33b40 — server availability + lockstep wiring + fanout (CR-03, CR-04, WR-01, WR-04, WR-05, WR-07, WR-08)

`server-sim/src/net/server.rs`, `server-sim/src/main.rs`,
`server-sim/src/net/ingress.rs`, `server-sim/src/sim/tick.rs`

- **CR-03 (fixed):** the accept loop matches `incoming.await` and `continue`s on a
  per-connection handshake error instead of propagating it out of `run_server`.
- **CR-04 (fixed):** `NetworkState.ingress_queues` is now a shared
  `Arc<Mutex<BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>>>>` registry. The QUIC
  accept loop creates and registers one bounded queue per client; the tick loop
  drains the registry each lockstep tick; `handle_connection` deregisters on
  disconnect. Accepted client input is now applied to the world instead of pushed
  onto an orphan queue with no consumer.
- **WR-01 (fixed):** `NetworkState` carries `Arc<AtomicU32> server_tick`, published
  by the tick loop in `execute_tick`. `run_ingress` stamps
  `ReplayFrame.arrived_at_tick` from this real server tick (was a per-stream
  frame ordinal).
- **WR-04 (fixed):** fanout is gated by a single mechanism (grid-cell distance);
  the dead `flat_grid.aoi_entities` call and `let _ = aoi_set;` are removed.
- **WR-05 (fixed):** `event_source_cell` returns `EntityDespawned.cell` (see the
  wire change in the next commit) instead of `id.0 as u32`.
- **WR-07 (fixed, server):** `recv_framed` rejects zero-length frames before
  allocation.
- **WR-08 (fixed):** client id uses a `u32` counter; the server refuses new
  connections (closing them) once the `u16` wire-id space is exhausted instead of
  wrapping into a live id.

### Commit a6ced8b — client token renderer + despawn cell + zero-frame guard (WR-03, WR-05, WR-07)

`shared-types/src/wire_protocol.rs`, `client-gdext/src/macro_view.rs`,
`client-gdext/src/net_client.rs`

- **WR-05 (fixed, wire):** `DeltaEvent::EntityDespawned` gains `cell: u32`
  (the entity's last-known cell) so the server can AOI-filter despawns.
- **WR-03 (fixed):** `MacroView` uses a free-list of released instance indices.
  Released slots are reused on spawn and hidden offscreen on despawn;
  `visible_instance_count` stays at the high-water mark so live tokens are never
  hidden and slots never alias. Duplicate spawns for already-tracked ids are
  ignored.
- **WR-07 (fixed, client):** client `recv_framed` rejects zero-length frames.

### Commit e26d916 — CI cache key (IN-05, trivial adjacent)

`.github/workflows/replay-determinism.yml`

- **IN-05 (fixed):** cache key/restore-keys use `${{ matrix.os }}` instead of
  `${{ runner.os }}` (both arches reported `Linux`), preventing x86/ARM cache
  poisoning.

## Notes on logic verification

The replay-determinism fixes (CR-01/CR-02/WR-02) are semantic. They are verified
not just by compilation but by the `replay_determinism`,
`run_replay_matches_live_run_hash`,
`run_replay_moves_only_targeted_entity_in_shared_cell`, and
`run_replay_deterministic_across_two_runs` tests, which assert that the real
`run_replay` path reproduces the live-run `world_hash` (including the
shared-cell case that the old algorithm would have gotten wrong).

## Deferred (out of scope)

- IN-01 (entity_count metric hard-coded 0)
- IN-02 (`take_pending_events` placement in `#[godot_api]` block)
- IN-03 (`send_loop` busy-poll → tokio mpsc)
- IN-04 (`StatSheet` excluded from world_hash / doc overstatement)
- IN-06 (feature-gate skip-verify verifier)

These are documentation/quality Info items, not requested in this fix pass.

---

_Fixed: 2026-05-29_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
