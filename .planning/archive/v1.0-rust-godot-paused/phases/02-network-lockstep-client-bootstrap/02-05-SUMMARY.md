---
phase: "02"
plan: "05"
gap_closure: true
subsystem: net/client/live-demo
tags: [rustls, quinn, map-autodetect, lockstep, entity-spawn, ownership, click-to-move, gdext]
requirements:
  - CLIENT-01
  - INFRA-06
key_files:
  created: []
  modified:
    - server-sim/src/main.rs
    - server-sim/src/net/server.rs
    - server-sim/src/sim/tick.rs
    - server-sim/Cargo.toml
    - shared-types/src/wire_protocol.rs
    - shared-types/src/entity_id.rs
    - client-gdext/src/net_client.rs
    - client-gdext/src/macro_view.rs
    - client-gdext/Cargo.toml
    - Cargo.lock
metrics:
  completed: "2026-05-29"
  tasks_completed: 3
  note: "Implemented by gsd-executor; session-limit interrupted before commit/SUMMARY — orchestrator verified, committed, and authored this SUMMARY."
---

# Phase 2 Plan 05 (gap_closure) — Live two-player demo + map auto-detection

Closes UAT Test 1 (`02-HUMAN-UAT.md`): wires the live lockstep demo glue and fixes data drift in map loading. Implemented across server + shared-types + client.

## What Was Built

### Task 1 — rustls CryptoProvider + Azgaar map auto-detection
- **rustls panic fixed.** `rustls::crypto::ring::default_provider().install_default().ok()` installed once at the top of `server-sim` `main()` and inside `NetClient::ready()` before the quinn endpoint is built. Added the `ring` feature to the rustls dependency in `server-sim/Cargo.toml` and `client-gdext/Cargo.toml`. Previously the QUIC server panicked in a tokio worker (`Could not automatically determine the process-level CryptoProvider`).
- **Map auto-detection.** Replaced the hardcoded dated `AZGAAR_*` constants in `main.rs` with `resolve_azgaar_paths()`: scans `Mapa/` and picks the newest `Eryndor Full *.json`, `Eryndor Cells *.geojson`, and base `Eryndor *.png` (excluding Cells/Rivers/Routes) by lexicographic filename (date-stamp sorts) with mtime tiebreak. No more breakage on re-export.

### Task 2 — Persistent server + per-client entity registration + egress/ownership
- `NetworkState` (`sim/tick.rs`): `egress_senders`, `entity_flecs_ids`, `entity_ownership` changed to `Arc<Mutex<BTreeMap<...>>>`; added `connect_events`/`disconnect_events: Arc<Mutex<Vec<u16>>>`.
- `net/server.rs`: accept loop registers each client's `egress_tx` into `egress_senders` (replaced the `let _ = egress_tx` TODO) and pushes the new `client_id` onto `connect_events`; disconnect deregisters and pushes `disconnect_events`.
- `sim/tick.rs` `process_connect_events()` (drained each tick in ascending `client_id` order for determinism): allocates an `EntityId`, spawns a flecs token entity at a deterministic start cell, records `entity_flecs_ids`/`entity_ownership`, broadcasts `EntitySpawned` to all clients, re-syncs existing players' tokens to the newcomer, and sends `EntityAssigned` to the owning client only. `process_disconnect_events()` emits `EntityDespawned` (with last cell, WR-05) and despawns the entity.
- `main.rs`: replaced `run_for_duration_net(1s)` with `run_forever_net()` — server now persistent.
- Wire protocol: added `DeltaEvent::EntityAssigned { entity_id }` (+ postcard round-trip test).

### Task 3 — Client auto-connect + ownership + click-to-move
- `NetClient::ready()` auto-connects to `DEFAULT_SERVER_ADDR = 127.0.0.1:7777` (overridable via `connect_to_server`/`server_address`). Stores `owned_entity_id` from the `EntityAssigned` event before MacroView polls.
- `MacroView`: tracks `owned_entity_id` + `owned_entity_cell`; left-click → `nearest_cell(world_pos)` → `NetClient.send_move(owned, from_cell, to_cell)`. Renders other players' tokens via existing `apply_delta_event`.

## Verification (orchestrator-run, PowerShell)
- `cargo build --workspace` — success (warnings only: unused `mut`).
- `cargo test --workspace` — **all pass** (70 server-sim lib incl. 3 new connect/spawn tests, 12 wire incl. EntityAssigned, 1 replay integration; 0 failures).
- `cargo test replay_determinism` — **passes**, determinism path untouched (changes confined to live net path, not `create_seeded_world`).
- `cargo run -p server-sim` — boots, **no rustls panic**, **UDP 7777 LISTENING** (verified via Get-NetUDPEndpoint, owning PID confirmed), runs persistently.
- Godot headless smoke — gdext initializes (API v4.5.stable.official), no extension/script errors.

## Manual two-player verification steps (for the user)
From the repo root, in PowerShell:
```powershell
cd "C:\Users\felix\Documents\The Marches"
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
# 1) Server (generates cells.bin, then serves persistently — leave running, Ctrl+C to stop):
cargo run -p server-sim
# 2) In TWO separate terminals, launch two clients from the repo root:
& $env:GODOT4_BIN --path "client/godot-project"
```
Expected: both clients show "Connected"; each sees two tokens; left-clicking a cell moves YOUR token, and the move appears on the other client in real time.

## Deviations / Notes
- Committed as a single atomic gap-closure commit (the executor died mid-stream before committing; changes across main.rs/net_client.rs span multiple tasks and could not be cleanly split by file without interactive hunk staging).
- The 10k-tick determinism boot gate still runs before the server opens the socket (a few seconds) — acceptable for P2 demo.
- Two-player GUI session requires the user (cannot run a GPU/GUI session from the agent); all code/compile/headless checks pass.
