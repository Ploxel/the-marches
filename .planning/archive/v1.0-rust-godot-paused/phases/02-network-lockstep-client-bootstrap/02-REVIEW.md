---
phase: 02-network-lockstep-client-bootstrap
reviewed: 2026-05-29T00:00:00Z
depth: standard
files_reviewed: 12
files_reviewed_list:
  - shared-types/src/wire_protocol.rs
  - server-sim/src/net/server.rs
  - server-sim/src/net/ingress.rs
  - server-sim/src/net/egress.rs
  - server-sim/src/net/replay.rs
  - server-sim/src/sim/home_anchor.rs
  - server-sim/src/sim/tick.rs
  - server-sim/src/import/cells_export.rs
  - server-sim/src/main.rs
  - client-gdext/src/net_client.rs
  - client-gdext/src/macro_view.rs
  - .github/workflows/replay-determinism.yml
findings:
  critical: 4
  warning: 9
  info: 6
  total: 19
status: issues_found
---

# Phase 2: Code Review Report

**Reviewed:** 2026-05-29
**Depth:** standard
**Files Reviewed:** 12
**Status:** issues_found

## Summary

This phase wires the QUIC lockstep transport, replay recorder/runner, Home Anchoring grace timer, cells.bin export, and the Godot macro client. The transport plumbing, framing bounds (T-02-02/T-02-13), Home Anchoring (D-17), and the BTreeMap determinism discipline are largely sound and well-documented.

However, the **headline determinism goal — byte-identical replay — is not actually exercised by the real code path**. The CI gate and all replay tests bypass `run_replay()` and hand-roll an equivalent world, so the one function that turns a `.replay` file into a `world_hash` is untested. That function also contains a state-divergent move-resolution algorithm (matches by `from_cell` and mutates *all* matching entities) that will produce different hashes than the live run as soon as two entities share a cell. Combined with an `arrived_at_tick` counter that does not mean what the protocol says it means, the replay subsystem cannot be trusted to reproduce live runs.

There are also two availability/integration defects in the server (accept loop dies on the first bad handshake; the global ingress queue the server fills is never drained by the tick loop) and an instance-index management bug in the client token renderer.

## Critical Issues

### CR-01: Replay runner resolves moves by `from_cell` and mutates every matching entity — diverges from live run

**File:** `server-sim/src/net/replay.rs:365-401`
**Issue:** `apply_replay_frame` ignores `entity_id` entirely. It scans all entities, collects every entity whose `CellId == from_cell`, and sets all of them to `to_cell`. The doc comment admits this only works "for the replay determinism test, each entity has a unique cell." This is a determinism defect, not a stub:
- The live path (`tick.rs::validate_and_apply_frame`) resolves the specific `entity_id` via `entity_flecs_ids` and moves exactly one entity.
- As soon as two entities occupy the same `from_cell` (legal in the world model), replay moves both and the live run moves one → different `world_hash`.
- Replay also has no `from_cell == to_cell` / ordering guard, so applying a chain of moves where a later frame's `from_cell` equals an earlier frame's `to_cell` can cascade incorrectly.

This breaks the phase's stated goal (D-19 byte-identical replay) for any non-trivial world.
**Fix:** Resolve the entity the same way the live path does. Populate `entity_flecs_ids` in `create_seeded_world`/replay setup and look up the exact entity:
```rust
ClientAction::MoveToken { entity_id, from_cell, to_cell } => {
    let Some(&raw) = flecs_ids.get(entity_id) else { return };
    let e = world.entity_from_id(Entity::from(raw));
    // optional: assert current cell == *from_cell to mirror live validation
    e.set(CellIdComponent(*to_cell));
}
```
The replay path must share the exact mutation logic of the live path, not approximate it.

### CR-02: Determinism gate never executes `run_replay` — the real replay path is untested by CI

**File:** `server-sim/src/net/replay.rs:744-884`, `.github/workflows/replay-determinism.yml:45-47`
**Issue:** The `replay_determinism` test (the OPS-03 CI artifact) records a `.replay` file, then **manually rebuilds a world and applies frames inline** (lines 840-851) instead of calling `run_replay(&runner, seed)`. Every other replay test does the same. Therefore:
- `run_replay()` and `apply_replay_frame()` (where CR-01 lives) are never run by the determinism gate.
- The cross-arch hash compared in `compare:` is computed from hand-written test code, not from the production replay function. A passing CI run does not prove the replay subsystem is deterministic — it proves two copies of the same test body agree.

The "byte-identical replay" headline is therefore unverified.
**Fix:** Make the CI test call `run_replay` against the loaded runner and assert the returned hash equals the footer and equals the live hash:
```rust
let runner = ReplayRunner::load(&replay_path)?;
let replay_hash = run_replay(&runner, seed)?; // exercise the real path
assert_eq!(replay_hash, live_hash);
```
This requires CR-01 (real entity resolution) and a way to seed initial entities into the replay world (see CR-04 / note in `create_seeded_world`).

### CR-03: QUIC accept loop terminates on the first failed handshake (DoS / availability)

**File:** `server-sim/src/net/server.rs:68-69`
**Issue:** `let conn = incoming.await?;` propagates any per-connection handshake error out of `run_server`, which ends the accept loop and shuts the server down. A single client that fails TLS, sends a malformed Initial, or drops mid-handshake takes the whole server offline. Untrusted clients control this path, so it is a trivial remote DoS.
**Fix:** Handle the per-connection error without exiting the loop:
```rust
let conn = match incoming.await {
    Ok(c) => c,
    Err(e) => {
        tracing::warn!(err = %e, "incoming connection failed handshake — skipping");
        continue;
    }
};
```

### CR-04: Server's global ingress queue is never drained — client actions are silently dropped

**File:** `server-sim/src/main.rs:163-182`, `server-sim/src/net/server.rs:122`, `server-sim/src/sim/tick.rs:118`
**Issue:** `main` creates `ingress_queue` (an `ArrayQueue<ActionFrame>`) and passes its clone to `run_server`, where `run_ingress` pushes received frames into it. But the tick loop drains `net_state.ingress_queues`, which is a **separate, empty `BTreeMap`** (`main.rs:170`). Nothing ever reads `ingress_queue`. Every frame a connected client sends is pushed onto a queue with no consumer; once it hits capacity (256) all further frames are dropped with a warn, and none are ever applied to the world. The two halves of the lockstep loop are not connected. The comments label this "Plan 03," but as shipped the server accepts input it can never act on — a correctness/data-loss defect, not a no-op stub.
**Fix:** Either route per-client queues into `NetworkState.ingress_queues` (register `(client_id, queue)` on connect) so the tick loop drains them, or have `run_ingress` push into the same map the tick loop reads. At minimum, do not silently discard accepted input — fail loudly or wire the single global queue into `dequeue_action_frames` for P2.

## Warnings

### WR-01: `arrived_at_tick` is a per-stream frame counter, not a server tick

**File:** `server-sim/src/net/ingress.rs:54,68`
**Issue:** The field is documented (wire_protocol.rs:102, ingress.rs:46) as "the tick at which this frame arrived." Implementation initializes `arrived_at_tick = 0` per stream and does `wrapping_add(1)` per frame — it is an ordinal of frames on that one connection, unrelated to `server_tick`. Replay groups and orders frames by `arrived_at_tick` (replay.rs:310-331); since every client's counter starts at 0 and increments in lockstep, the value carries no real arrival-time information and the cross-client ordering collapses to the `client_id` tie-break only. This silently weakens the replay ordering guarantee and makes the recorded `arrived_at_tick` misleading for any future analysis.
**Fix:** Plumb the actual server tick into `run_ingress` (an `Arc<AtomicU32>` of the current tick) and stamp `arrived_at_tick` from it, or rename the field to `client_frame_seq` and document that ordering is `(client_frame_seq, client_id)`. Do not present a per-stream counter as a global tick.

### WR-02: `run_replay` advances exactly one `world.progress()` regardless of tick span, and ignores per-tick ordering

**File:** `server-sim/src/net/replay.rs:324-336`
**Issue:** All frames across all `arrived_at_tick` buckets are applied back-to-back, then a single `world.progress()` is called. If any future system reacts to per-tick state between ticks (combat resolution, decay, etc.), replay will not reproduce the live run, which progresses once per tick. The live run in `execute_tick` applies frames then progresses *every* lockstep tick. Right now both happen to collapse to "apply all, progress once" only because P2 systems are inert — this is latent and will desync silently when systems are added.
**Fix:** Iterate ticks from 0..=final_tick, applying that tick's frames then calling `world.progress()` once per tick, mirroring `execute_tick`'s structure.

### WR-03: Token instance-index management corrupts the MultiMesh on despawn

**File:** `client-gdext/src/macro_view.rs:399-428,462-470`
**Issue:** Spawns assign `idx = token_count` and increment. Despawns remove the entity's index and do `token_count -= 1`, then `set_visible_instance_count(token_count)`. But the freed slot is never reused and live tokens are never compacted. Example: spawn A→idx0, B→idx1 (count 2, visible 2). Despawn A (removes idx0, count→1, visible→1). B still lives at idx1 but `visible_instance_count = 1` hides instance idx1 → B disappears while still tracked in `token_indices`. Conversely a later spawn reuses `idx = token_count = 1`, overwriting B's slot while B's entry still maps to idx1 → two entities alias one instance. The index allocator is incorrect.
**Fix:** Use a free-list of released indices and reuse them on spawn; keep `visible_instance_count` at the high-water mark (or compact by moving the last live token into the freed slot and updating both maps). Do not couple `visible_instance_count` to a count that no longer corresponds to the max occupied index.

### WR-04: `fanout_events` computes AOI twice and ignores the flat-grid query result

**File:** `server-sim/src/sim/tick.rs:313-355`
**Issue:** It calls `net.flat_grid.aoi_entities(...)` into `aoi_set`, then filters events with a completely separate hand-rolled grid-cell distance check (lines 319-332), and finally discards `aoi_set` via `let _ = aoi_set;` (line 355). The flat-grid AOI query — the documented mechanism — has no effect on what is actually sent; fanout is driven entirely by the duplicate inline computation. This is dead work and means the real AOI index is not what gates delivery, so AOI behavior will diverge from any future grid-based logic.
**Fix:** Decide on one mechanism. Either filter events against `aoi_set` (the grid query), or delete the unused `aoi_entities` call. Do not ship both with one silently discarded.

### WR-05: `EntityDespawned` AOI source-cell derivation is wrong

**File:** `server-sim/src/sim/tick.rs:374-380`
**Issue:** `event_source_cell` returns `id.0 as u32` for `EntityDespawned`, treating the low 32 bits of the EntityId (which is the `seq` field, packed bits 31-0) as a cell id. Despawn events will therefore be AOI-filtered against a nonsensical "cell," so clients will almost never receive despawns for entities leaving their view — tokens will linger forever on the client. The `as u32` truncation of a u64 entity id is a type/semantic bug.
**Fix:** `EntityDespawned` needs to carry the entity's last-known cell (add a `cell: u32` field to the variant) so fanout can AOI-filter it correctly, or broadcast despawns to all clients that currently track the id.

### WR-06: Replay frame parser allows zero-length and accepts arbitrary attacker-controlled frame counts

**File:** `server-sim/src/net/replay.rs:227-268`
**Issue:** `ReplayRunner::load` reads the entire file into memory (`read_to_end`) with no upper bound, then parses frames with no cap on count or per-frame length. The module doc (T-02-15) states replay files are unauthenticated. A crafted/oversized replay file can OOM the process before any hash check runs. Unlike the network path (MAX_FRAME_LEN = 4096), there is no bound here.
**Fix:** Stream-read with a bounded reader, enforce a per-frame `len <= MAX_FRAME_LEN`, and cap total frames / total file size. Reject (not panic) on violation.

### WR-07: `recv_framed` accepts zero-length frames and feeds empty buffers to postcard

**File:** `server-sim/src/net/ingress.rs:95-111`, `client-gdext/src/net_client.rs:300-314`
**Issue:** A length prefix of `0` passes the `> MAX_FRAME_LEN` check, allocates a 0-byte buffer, `read_exact` returns immediately, and `postcard::from_bytes(&[])` is called. This is not a crash, but it lets a client spin the server (and the client lets the server spin it) sending endless zero-length frames that produce a deserialize error per loop iteration without ever closing the stream on the ingress side — the ingress loop only breaks on `recv_framed` *error*, and a postcard error is returned as `Err`, so it does break. Acceptable, but a `len == 0` (or `len < MIN_FRAME_LEN`) fast-reject is clearer and avoids a pointless allocation + decode attempt.
**Fix:** Add `if len == 0 { return Err(anyhow::anyhow!("zero-length frame")); }` before allocation on both sides.

### WR-08: `client_id` wraps silently — connection 65536 collides with connection 0

**File:** `server-sim/src/net/server.rs:66,71`
**Issue:** `next_client_id` is a `u16` advanced with `wrapping_add(1)`. After 65,536 connections the IDs collide. `client_id` keys ownership and replay records; a collision lets a later client inherit a prior client's ownership/queue identity. For a long-lived MMO server this is reachable, and there is no reuse/free-list to make wrapping safe.
**Fix:** Use a wider counter (u32/u64) and map to the wire `u16` only where the protocol demands it, with explicit handling for exhaustion, or maintain a free-list of released IDs and refuse new connections when exhausted rather than wrapping into a live ID.

### WR-09: `apply_replay_frame` destructures the same action twice and has an unreachable `else`

**File:** `server-sim/src/net/replay.rs:367-381`
**Issue:** Inside `ClientAction::MoveToken { to_cell, .. }` the code re-matches `frame.action` with `let ClientAction::MoveToken { from_cell, .. } = &frame.action else { return; }`. The outer arm already guarantees the variant, so the `else { return }` is dead and the double-destructure is confusing. This is the kind of contortion that hides the real CR-01 bug.
**Fix:** Bind both `from_cell` and `to_cell` in the single outer pattern: `ClientAction::MoveToken { entity_id, from_cell, to_cell } => { ... }`.

## Info

### IN-01: `entity_count` metric hard-coded to 0

**File:** `server-sim/src/sim/tick.rs:542`
**Issue:** `let entity_count: u64 = 0;` is emitted as a metric every tick, so the `entity_count` field in tracing output is always 0 and misleading. `run_for_n_ticks` doesn't emit it at all (inconsistent).
**Fix:** Query `world.info()` / a count query, or drop the field until it's real.

### IN-02: `take_pending_events` is `pub` but not exposed via `#[func]`, while marked for GDScript use

**File:** `client-gdext/src/net_client.rs:187-193`
**Issue:** Doc says "Called by MacroView in process()" — it's called from Rust (macro_view.rs:382 via `bind_mut`), which is fine, but the surrounding `#[godot_api]` block mixes `#[func]` and non-`#[func]` methods. Confirm intent; if it's Rust-internal only, move it out of the `#[godot_api] impl` block to avoid implying it's a script API.
**Fix:** Move Rust-only helpers to a plain `impl NetClient` block.

### IN-03: `send_loop` busy-polls a sync channel with a 10ms sleep

**File:** `client-gdext/src/net_client.rs:242-257`
**Issue:** Bridging `std::sync::mpsc` into async via `try_recv` + `sleep(10ms)` adds up to 10ms latency per action and burns a wakeup every 10ms while idle. Functional, but a `tokio::sync::mpsc` (async `recv().await`) would be cleaner and lower-latency.
**Fix:** Use a tokio mpsc for the action channel so the send loop awaits instead of polling.

### IN-04: `world_hash` excludes `StatSheet` (fixed-point) though doc says fixed-point is included

**File:** `server-sim/src/sim/determinism.rs:73-83`
**Issue:** The module doc says the hash covers "integer/fixed-point simulation state," but `StatSheet` (I16F16 fixed-point, exercised in tests) is not folded into the hash. Any divergence in stats would go undetected by the determinism gate. Likely intentional for P2, but the doc overstates coverage.
**Fix:** Either hash `StatSheet` (its raw `to_bits()` is deterministic) or narrow the doc to list exactly which components are covered.

### IN-05: CI cache key/path mismatch may cause cache misses on the ARM runner

**File:** `.github/workflows/replay-determinism.yml:31-41`
**Issue:** The cache uses `key: ${{ runner.os }}-...` but both matrix entries report `runner.os == Linux`, so the x86 and ARM jobs share a cache key while building incompatible target artifacts. Restoring an x86 `target/` cache on the ARM job (or vice versa) can poison the build or force full rebuilds. Determinism of the *result* is unaffected, but builds may be slow or flaky.
**Fix:** Include `${{ matrix.os }}` (or `runner.arch`) in the cache key.

### IN-06: Self-signed cert + skip-verify is documented but mutually trust-anchorless

**File:** `server-sim/src/net/server.rs:138-154`, `client-gdext/src/net_client.rs:323-389`
**Issue:** Server generates an ephemeral self-signed cert and client skips all verification. This is clearly documented as P2-dev-only (T-02-01/T-02-11), so not a blocker, but note it provides zero authentication and zero MITM resistance even on localhost. Ensure the P3 ticket to add cert pinning is tracked, and that this code cannot be compiled into a release/production profile by accident (e.g., gate `SkipServerVerification` behind a `#[cfg(debug_assertions)]` or a feature flag).
**Fix:** Feature-gate the skip-verify verifier so a production build fails to compile if it's pulled in.

---

_Reviewed: 2026-05-29_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
