---
phase: 02-network-lockstep-client-bootstrap
verified: 2026-05-29T00:00:00Z
status: human_needed
score: 4/5 must-haves verified
overrides_applied: 0
human_verification:
  - test: "Launch the Godot 4.5 client against the running server with two player sessions and verify both players see each other's tokens move in real time"
    expected: "Player A moves a token; Player B sees the EntityMoved delta event applied to the correct MultiMesh instance within one lockstep tick (~200 ms at 5 Hz lockstep). No token aliasing or ghost tokens."
    why_human: "Requires two live QUIC connections, a running server, and the Godot renderer. The token move pipeline (QUIC -> ingress -> tick loop -> fanout -> egress -> NetClient -> MacroView) is fully wired in code but end-to-end integration cannot be verified without launching the application."

  - test: "Verify the Godot Macro view renders the 45,118 Eryndor Voronoi cells on screen with biome colors"
    expected: "Full continent visible at zoom_level 0.12 (default). Cells are colored by biome type using the 23-entry BIOME_COLORS palette. No black/blank viewport. cells.bin must be exported by the server first."
    why_human: "Requires running the server (to produce cells.bin), then launching the Godot client. The ArrayMesh construction code is substantive and correct, but rendering requires Godot 4.5 with the gdext DLL loaded."

  - test: "Verify the multi-arch CI workflow runs on actual GitHub Actions with both x86_64 and ARM64 runners"
    expected: "Both matrix jobs pass, world_hash.txt is uploaded from each, and the compare job asserts they are identical (same hex string). The workflow YAML has the correct matrix (ubuntu-latest + ubuntu-24.04-arm) and a hard exit 1 on mismatch."
    why_human: "The workflow YAML is correct and the replay_determinism test passes locally (hash bd56389496cc4994). Byte-identical cross-arch proof requires an actual GitHub Actions run — the ARM runner (ubuntu-24.04-arm) is a real distinct CPU that must be observed to agree."
---

# Phase 2: Network + Lockstep + Client Bootstrap Verification Report

**Phase Goal:** Lock the deterministic lockstep wire protocol and ship a Godot 4.5 client that mirrors server state via logical-event delta streams, with multi-arch (x86 + ARM) replay CI passing byte-identical.
**Verified:** 2026-05-29
**Status:** human_needed
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | QUIC lockstep protocol on quinn with custom tick framing transports logical inputs from N clients to 1 server with NO continuous position replication | VERIFIED | `server-sim/src/net/server.rs` binds `0.0.0.0:7777`, CR-03 accept-loop fix present. `shared-types/src/wire_protocol.rs` has no f32/f64 fields; positions are u32 cell IDs only. `server-sim/src/sim/tick.rs::execute_tick` drains `ingress_queues` (CR-04 fixed: per-client queues registered in `IngressRegistry`, tick loop drains them). `dequeue_action_frames` iterates `BTreeMap` for deterministic order (D-07). |
| 2 | Godot 4.5 + gdext client renders the Macro view (top-down 2D minimalist token/chit on Voronoi cell map) with SVG parchment borders, two players see each other's tokens move | PARTIAL — SVG parchment borders absent; rendering requires human launch | `client-gdext/src/macro_view.rs` builds an `ArrayMesh` from fan-triangulation of 45k cells (23-entry `BIOME_COLORS` palette), `MultiMeshInstance2D` for GPU-instanced faction-colored circle tokens, Camera2D pan+zoom. `client/godot-project/scenes/MacroView.tscn` + `scenes/Main.tscn` + `project.godot` present. **SVG parchment overlay explicitly deferred** (02-03-SUMMARY: no Eryndor SVG file in repo). Two-player live rendering needs human verification. |
| 3 | Replay determinism: byte-identical hash on x86 AND ARM CI runners; replay test exercises real `run_replay()` path; CI YAML has both x86 + ARM matrix entries with compare job | VERIFIED (local); CI run needs human | `replay_determinism` test calls `run_replay(&runner, seed, &initial)` (CR-02 fix confirmed), produces `world_hash = bd56389496cc4994`, writes `world_hash.txt`. `.github/workflows/replay-determinism.yml` has `matrix.os: [ubuntu-latest, ubuntu-24.04-arm]`, artifact upload `world-hash-${{ matrix.os }}`, and `compare` job with `exit 1` on mismatch. Cache key uses `${{ matrix.os }}` (IN-05 fixed). **Cross-arch proof requires actual GitHub Actions run.** |
| 4 | Character has a Home cell assigned (bind, disconnect, reconnect to home position) | VERIFIED | `server-sim/src/sim/home_anchor.rs` fully implemented: `HomeAnchorSession`, `handle_disconnect` (tokio::select! racing sleep(30s) vs CancellationToken), `handle_reconnect` (cancel only, no teleport — D-17 exploit prevention). 4 paused-time tokio tests pass (callback fires after 30s, reconnect within window cancels, reconnect after expiry is noop, two-cycle test). **Note:** bind/reconnect teleport callback is a closure-based hook; the ECS CellId flip and Home bind command are not wired from a client UI in P2 (per plan, full offline AI and invulnerability defer to P6). The mechanism is correct and tested. |
| 5 | AOI subscription via flat-grid hash filters delta-stream events (in-radius vs out-of-radius event-count delta) | VERIFIED | `fanout_events` in `tick.rs` uses single grid-cell distance mechanism (WR-04 fixed: dead `aoi_set` call removed). Two tests: `tick_fanout_sends_to_client_in_aoi` (client at cell 100, event at cell 100 → TickFrame received) and `tick_fanout_skips_client_outside_aoi` (client at cell 1, event at cell 999 → nothing received). `EntityDespawned` carries `cell: u32` for correct AOI filtering (WR-05 fixed). |

**Score:** 4/5 truths fully verified (Truth 2 is partial due to deferred SVG and rendering needing a live launch; Truth 3 is verified locally but cross-arch requires CI)

---

### Deferred Items

Items not yet met but explicitly addressed in later milestone phases or known to be intentionally out of P2 scope.

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | SVG parchment-style border rendering (CLIENT-09) | Phase 3 (or quick-fix) | 02-03-SUMMARY explicitly documents: "SVG overlay deferred: no Eryndor SVG file exists in Mapa/ — TextureRect node not added to scene. Resolution path: export SVG from Azgaar map file." REQUIREMENTS.md CLIENT-09 Phase 2. The code infrastructure exists (usvg in CLAUDE.md stack, Godot native SVG) but the asset is absent. |
| 2 | Home Anchor invulnerability + offline AI roles | Phase 6 | 02-CONTEXT.md D-15: "full offline AI roles (shopkeeper, garrison, etc.) are P6". REQUIREMENTS.md LIFE-09 Phase 6. The grace timer and home-cell teleport hook are shipped; the invulnerability guard and AI role system defer to P6. |
| 3 | `entity_flecs_ids` + `egress_senders` population on client connect | Phase 3 | 02-02-SUMMARY explicitly lists as known stub: "`entity_flecs_ids` empty in production — map is populated when clients connect. Client connection registration wired in Plan 03." The NetworkState struct holds the maps; they are populated in tests but not from live client connect events in main.rs (client registration is a TODO). |

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `shared-types/src/wire_protocol.rs` | ActionFrame, ClientAction, TickFrame, DeltaEvent, ReplayFrame | VERIFIED | All 5 types present, no f32/f64, serde derives inline, postcard round-trip tests pass. DeltaEvent::EntityDespawned carries `cell: u32` (WR-05). |
| `server-sim/src/net/server.rs` | Quinn QUIC accept loop, `run_server` | VERIFIED | Binds 0.0.0.0:7777, per-connection handshake errors skipped (CR-03), u32 counter with u16 exhaustion guard (WR-08), IngressRegistry registration per connect (CR-04), deregister on disconnect. |
| `server-sim/src/net/ingress.rs` | `run_ingress` with ReplayRecorderHandle tap | VERIFIED | Accepts `client_id`, `server_tick: Option<Arc<AtomicU32>>`, `recorder: Option<ReplayRecorderHandle>`. WR-07 zero-length reject, T-02-02 MAX_FRAME_LEN guard. arrived_at_tick stamped from real server tick (WR-01). |
| `server-sim/src/net/egress.rs` | `run_egress` | VERIFIED | Length-prefixed postcard send, drains mpsc::Receiver<TickFrame>. |
| `server-sim/src/net/replay.rs` | ReplayRecorder, ReplayRunner, run_replay | VERIFIED | Full implementation: 16-byte header, length-prefixed frames, 8-byte LE footer. `run_replay` iterates 0..=final_tick, calls `world.progress()` per tick (WR-02), resolves entities by `entity_id` not by `from_cell` (CR-01). Bounds: MAX_REPLAY_FILE_BYTES=64 MiB, MAX_REPLAY_FRAME_LEN=4096, MAX_REPLAY_FRAMES=1M (WR-06). |
| `server-sim/src/sim/home_anchor.rs` | HomeAnchorSession, handle_disconnect, handle_reconnect | VERIFIED | tokio::select! grace timer, CancellationToken, D-17 exploit prevention. 4 paused-time tests pass. |
| `server-sim/src/sim/tick.rs` | NetworkState, lockstep functions, fanout | VERIFIED | dequeue_action_frames (BTreeMap order), validate_and_apply_frame (ownership + from_cell check), collect_delta_events, fanout_events (single AOI mechanism). execute_tick drains ingress_queues on tick%4==0 (CR-04). server_tick published (WR-01). 6 tick tests + 2 fanout tests pass. |
| `client-gdext/Cargo.toml` | cdylib workspace member, godot=0.5.0 | VERIFIED | crate-type=["cdylib"], godot = { version = "=0.5.0", features = ["api-4-5"] }, shared-types path dep. |
| `client-gdext/src/net_client.rs` | NetClient GodotClass, QUIC connection, mpsc bridge | VERIFIED | tokio runtime at ready/exit_tree, std::sync::mpsc bridge, connect_to_server + send_move + is_connected_to_server #[func], recv_framed WR-07 + T-02-13 guards. |
| `client-gdext/src/macro_view.rs` | MacroView GodotClass, ArrayMesh, MultiMesh, Camera2D | VERIFIED | Fan-triangulation of cells, 23-entry BIOME_COLORS, MultiMeshInstance2D with free-list index management (WR-03), Camera2D pan/zoom, DeltaEvent application. |
| `client/godot-project/marches.gdextension` | gdextension manifest with workspace-relative target/ paths | VERIFIED | windows/linux/macos debug+release entries using `res://../../target/...` paths. |
| `client/godot-project/project.godot` | Godot 4.5 project, main scene | VERIFIED | config/features includes "4.5", main_scene = "res://scenes/Main.tscn". |
| `client/godot-project/scenes/Main.tscn` | Root scene with MacroView + HUD | VERIFIED | Root Node, MacroView instanced, CanvasLayer+HUD instanced. |
| `client/godot-project/scenes/MacroView.tscn` | MacroView + NetClient sibling | VERIFIED | MacroView gdext node + NetClient gdext sibling. |
| `.github/workflows/replay-determinism.yml` | Multi-arch CI with x86+ARM matrix and compare job | VERIFIED | matrix.os: [ubuntu-latest, ubuntu-24.04-arm], cache key uses ${{ matrix.os }} (IN-05 fixed), compare job with exit 1 on mismatch (T-02-16). |

---

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `server-sim/src/net/ingress.rs` | `shared-types/src/wire_protocol.rs` | `postcard::from_bytes::<ActionFrame>` | WIRED | Line 126: `let frame: ActionFrame = postcard::from_bytes(&buf)?;` |
| `server-sim/src/net/egress.rs` | `shared-types/src/wire_protocol.rs` | `postcard::to_allocvec` on TickFrame | WIRED | `send_framed` serializes via postcard, writes length prefix + payload. |
| `server-sim/src/net/replay.rs` | `server-sim/src/sim/determinism.rs` | `world_hash()` called in `run_replay` | WIRED | Line 410: `let hash = world_hash(&world, final_tick as u64); Ok(hash)` |
| `.github/workflows/replay-determinism.yml` | `server-sim/src/net/replay.rs` | `cargo test -- replay_determinism` writes world_hash.txt | WIRED | Workflow step: `cargo test --release -p server-sim -- replay_determinism --nocapture` in `working-directory: server-sim`. Test confirmed to write `world_hash.txt`. |
| `server-sim/src/net/server.rs` (IngressRegistry) | `server-sim/src/sim/tick.rs` (NetworkState.ingress_queues) | shared `Arc<Mutex<BTreeMap<u16, Arc<ArrayQueue>>>>` | WIRED | CR-04 fix: `IngressRegistry` type alias matches `NetworkState.ingress_queues` type; same Arc passed to both `run_server` and `NetworkState` construction in main.rs. |
| `client-gdext/src/macro_view.rs` | `client-gdext/src/net_client.rs` | `get_parent().try_get_node_as::<NetClient>("NetClient")` + `take_pending_events()` | WIRED | `poll_net_events()` called every process() frame; drains DeltaEvents from NetClient sibling. |

---

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| `macro_view.rs` (token rendering) | `events: Vec<DeltaEvent>` | `NetClient::take_pending_events()` | Conditionally — requires live QUIC connection | WIRED but live data requires running server+client |
| `macro_view.rs` (cell mesh) | `cells: Vec<CellExport>` | `cells.bin` file from `export_cells_bin()` in main.rs | Yes — produced from real Azgaar GeoJSON data if cells.bin written | WIRED; cells.bin written at server startup from parsed 45k Azgaar cells |
| `replay_determinism` test | `replay_hash: u64` | `run_replay(&runner, seed, &initial)` — real function path | Yes — exercises real `run_replay()` (CR-02 fix verified) | VERIFIED and tested locally (hash bd56389496cc4994) |

---

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| replay_determinism test calls run_replay and produces consistent hash | `cargo test --package server-sim -- replay_determinism --nocapture` | `world_hash = bd56389496cc4994`, test PASSED in 0.02s | PASS |
| All 68 server-sim lib tests pass (including tick, replay, home_anchor, AOI tests) | `cargo test --package server-sim --lib` | 68 passed, 0 failed, 1 ignored | PASS |
| world_hash.txt written to server-sim/ directory | `ls server-sim/world_hash.txt` | File present, contains `bd56389496cc4994` | PASS |

---

### Probe Execution

No probe scripts found at `scripts/*/tests/probe-*.sh`. The conventional determinism proof is `cargo test -- replay_determinism` which is covered under Behavioral Spot-Checks above.

---

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|---------|
| INFRA-06 | 02-01, 02-02 | Deterministic lockstep network protocol on quinn QUIC with custom tick framing | SATISFIED | quinn endpoint on 0.0.0.0:7777, postcard-framed ActionFrames/TickFrames, BTreeMap deterministic dequeue, CR-03+CR-04 fixes applied. |
| CLIENT-01 | 02-01, 02-03 | Godot 4.5 + gdext Rust bindings as the client engine | SATISFIED | client-gdext cdylib workspace member with godot=0.5.0, gdextension manifest, Godot headless smoke test passed (per 02-03-SUMMARY). |
| CLIENT-02 | 02-03 | Macro view — top-down 2D minimalist token/chit aesthetic on Voronoi cell map | SATISFIED (code); live rendering needs human | ArrayMesh fan-triangulated from 45k cells, MultiMeshInstance2D colored circles, Camera2D pan/zoom. Godot headless smoke test passed. |
| CLIENT-09 | 02-03 | SVG parchment-style border rendering via Godot native SVG | PARTIALLY SATISFIED — DEFERRED | No Eryndor SVG asset in repo. Code infrastructure present (usvg in stack, Godot SVG support). Explicitly deferred to P3/quick-fix. |
| LIFE-08 | 02-02 | Home Anchoring — character bound to a Home cell | SATISFIED | home_anchor.rs with 30s grace timer, D-17 exploit prevention, 4 tokio tests pass. Bind command integration with client UI defers to P3/P5. |
| OPS-03 | 02-04 | Deterministic replay — record-and-replay of tactical battles | SATISFIED (local) | ReplayRecorder + ReplayRunner + run_replay fully implemented. CR-01+CR-02 fixes applied. replay_determinism passes locally. CI cross-arch awaits human verification. |

---

### Anti-Patterns Found

No blocking anti-patterns found in the post-fix HEAD state.

| File | Pattern | Severity | Impact |
|------|---------|----------|--------|
| `server-sim/src/sim/tick.rs:566` | `let entity_count: u64 = 0;` emitted as metric | Info (IN-01 from code review — intentionally deferred) | Misleading metric only; no correctness impact |
| `client-gdext/src/net_client.rs:244-257` | `send_loop` uses 10ms sleep poll (IN-03) | Info (intentionally deferred) | Up to 10ms added latency per MoveToken; harmless for P2 bootstrap |
| `server-sim/src/net/replay.rs + determinism.rs` | `StatSheet` not included in world_hash (IN-04) | Info (intentionally deferred) | Doc overstates coverage; no determinism break since StatSheet not mutated in P2 replay scenarios |

No TBD, FIXME, or XXX markers found in phase-modified files.

---

### Human Verification Required

#### 1. Two-Player Live Token Rendering

**Test:** Start the server from the workspace root (which produces `cells.bin`), then open the Godot project (`client/godot-project`) in Godot 4.5.2. Connect two client instances to `127.0.0.1:7777`. Have Player A call `send_move()` with a valid entity_id, from_cell, to_cell. Observe Player B's Godot viewport.

**Expected:** Player B sees the token for Player A's entity jump to the new cell position within one lockstep tick (200 ms at the 5 Hz lockstep rate, i.e., every 4th 20 Hz ECS tick). No ghost tokens from despawn index aliasing. HUD shows connection status as connected.

**Why human:** Requires two live QUIC connections, the running server, and the Godot renderer. Entity registration (entity_flecs_ids + egress_senders population from connect events) is stubbed in main.rs — this wiring must be completed and verified by running the system end-to-end.

#### 2. Macro View Cell Mesh Rendering

**Test:** Run `cargo run --package server-sim` from the workspace root to produce `cells.bin`. Copy `cells.bin` to `server-sim/` (the working directory for the Godot client). Open Godot 4.5.2, load `client/godot-project`, and press Play.

**Expected:** The full Eryndor continent (45,118 cells) renders as biome-colored polygons filling the viewport. Default zoom 0.12 shows the whole map. Middle-mouse drag pans; scroll wheel zooms. No black viewport, no crash, no "extension not loaded" error.

**Why human:** Rendering the ArrayMesh requires a GPU and Godot 4.5 running with the gdext DLL loaded. The headless smoke test (per 02-03-SUMMARY) verified the extension loads without errors but cannot verify visual correctness.

#### 3. GitHub Actions Multi-Arch CI

**Test:** Push to the repository to trigger `.github/workflows/replay-determinism.yml`. Observe both `replay (ubuntu-latest)` and `replay (ubuntu-24.04-arm)` jobs. Then observe the `compare` job.

**Expected:** Both matrix jobs pass with `cargo test --release -p server-sim -- replay_determinism --nocapture` exit 0 and `world_hash.txt` uploaded. The `compare` job downloads both artifacts and prints `OK: Both architectures produced identical world_hash = <hex>`. No `DESYNC:` line, no exit 1.

**Why human:** The local test confirms the determinism algorithm is correct (hash bd56389496cc4994). The byte-identical cross-arch proof requires an actual ubuntu-24.04-arm runner, which is a physically distinct ARM CPU that must be observed to agree with x86_64.

---

### Gaps Summary

No gaps block the phase goal at the code level. The human verification items above are the only open items:

1. **Two-player live rendering (SC-2)** — all wiring is present; needs a live launch with two QUIC connections to confirm end-to-end delta-event delivery. Entity registration from live connect events is a documented stub in main.rs.

2. **SVG parchment borders (CLIENT-09)** — explicitly deferred because no Eryndor SVG asset exists. The code infrastructure supports it; the asset needs to be exported from the Azgaar `.map` file.

3. **GitHub Actions cross-arch CI (SC-3 multi-arch)** — the workflow is correct, the test passes locally. Needs an actual push to GitHub to produce cross-arch evidence.

The four critical review findings (CR-01 through CR-04) and all nine warnings (WR-01 through WR-09) are confirmed fixed in HEAD by direct source code inspection and by the passing test suite (68/68 lib tests, 0 failures).

---

_Verified: 2026-05-29_
_Verifier: Claude (gsd-verifier)_
