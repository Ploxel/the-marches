# Phase 2: Network + Lockstep + Client Bootstrap - Pattern Map

**Mapped:** 2026-05-28
**Files analyzed:** 14 new/modified files
**Analogs found:** 10 / 14

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `shared-types/src/wire_protocol.rs` | model | request-response | `shared-types/src/entity_id.rs` | role-match |
| `shared-types/src/lib.rs` | config | — | `shared-types/src/lib.rs` (existing) | exact (modify) |
| `server-sim/src/net/mod.rs` | config | — | `server-sim/src/sim/mod.rs` | role-match |
| `server-sim/src/net/server.rs` | service | request-response | `server-sim/src/main.rs` (tokio pattern) | partial |
| `server-sim/src/net/ingress.rs` | service | event-driven | `server-sim/src/spatial/flat_grid.rs` (queue bridge) | partial |
| `server-sim/src/net/egress.rs` | service | event-driven | `server-sim/src/persistence.rs` (async task stub) | partial |
| `server-sim/src/net/replay.rs` | utility | file-I/O | `server-sim/src/sim/determinism.rs` | role-match |
| `server-sim/src/sim/home_anchor.rs` | service | event-driven | `server-sim/src/persistence.rs` (async stub pattern) | partial |
| `server-sim/src/sim/tick.rs` | service | event-driven | `server-sim/src/sim/tick.rs` (existing — modify) | exact (modify) |
| `server-sim/Cargo.toml` | config | — | `server-sim/Cargo.toml` (existing — modify) | exact (modify) |
| `Cargo.toml` | config | — | `Cargo.toml` (existing — modify) | exact (modify) |
| `client-gdext/Cargo.toml` | config | — | `server-sim/Cargo.toml` | role-match |
| `client-gdext/src/lib.rs` | config | — | `server-sim/src/lib.rs` | role-match |
| `client-gdext/src/net_client.rs` | service | request-response | `server-sim/src/net/server.rs` (mirror) | partial |
| `client-gdext/src/macro_view.rs` | component | event-driven | no analog | none |
| `client/godot-project/` (project files) | config | — | no analog | none |
| `.github/workflows/replay-determinism.yml` | config | — | no analog | none |

---

## Pattern Assignments

### `shared-types/src/wire_protocol.rs` (model, request-response)

**Analog:** `shared-types/src/entity_id.rs`

**Imports pattern** (`entity_id.rs` lines 1-13):
```rust
//! Entity-ID token schema (D-09) — frozen in Plan 01.
// ... module-level doc comment explaining contract

use std::collections::BTreeMap;
```

**Core type definition pattern** (`entity_id.rs` lines 18-19):
```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
pub struct EntityId(pub u64);
```

Apply this derive pattern to all wire types. Note: `ActionFrame` and `DeltaEvent` need `Clone` but NOT `Copy` (they contain `Vec`). Use:
```rust
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
```

**Enum pattern** (`world_primitives.rs` lines 12-27):
```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[repr(u8)]
pub enum BiomeType {
    Marine = 0,
    HotDesert = 1,
    // ...
}
```

Wire enums (`ClientAction`, `DeltaEvent`) should use the same derive block. Use `#[repr(u8)]` only if the enum has no payload fields; `ClientAction` and `DeltaEvent` carry data so omit `#[repr(u8)]`.

**No-float discipline** — wire protocol types MUST NOT contain `f32` or `f64`. All positions are `u32` cell IDs. Compiler enforces this via `#![deny(clippy::float_arithmetic)]` in `server-sim/src/lib.rs` line 14.

**Concrete types to implement** (from RESEARCH.md Pattern 6):
```rust
// shared-types/src/wire_protocol.rs

use crate::entity_id::EntityId;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ActionFrame {
    pub tick: u32,
    pub action: ClientAction,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ClientAction {
    MoveToken { entity_id: EntityId, from_cell: u32, to_cell: u32 },
    Attack { attacker: EntityId, target: EntityId },   // declared, not wired in P2
    Ritual { caster: EntityId, ritual_id: u16 },       // declared, not wired in P2
    Ping,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct TickFrame {
    pub tick: u32,
    pub events: Vec<DeltaEvent>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum DeltaEvent {
    EntityMoved { id: EntityId, from_cell: u32, to_cell: u32 },
    EntitySpawned { id: EntityId, cell: u32, owner_faction: u16 },
    EntityDespawned { id: EntityId },
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ReplayFrame {
    pub tick: u32,
    pub client_id: u16,
    pub action: ClientAction,
    pub arrived_at_tick: u32,
}
```

---

### `shared-types/src/lib.rs` (config — modify existing)

**Analog:** `shared-types/src/lib.rs` lines 1-10 (existing file)

**Current state** (lines 1-10):
```rust
#![deny(unsafe_code)]

pub mod entity_id;
pub mod world_primitives;
pub mod components;
```

**Modification:** Add one line — `pub mod wire_protocol;`. The `#![deny(unsafe_code)]` at line 6 stays. No new deny attributes needed here (float denial lives in `server-sim/src/lib.rs`).

---

### `server-sim/src/net/mod.rs` (config — new module declaration)

**Analog:** `server-sim/src/sim/mod.rs`

Read `server-sim/src/sim/mod.rs` to get the module declaration pattern. Based on `lib.rs` line 19 (`pub mod sim;`) and `lib.rs` line 17-21, the pattern is:
```rust
// server-sim/src/net/mod.rs
pub mod server;
pub mod ingress;
pub mod egress;
pub mod replay;
```

Also add `pub mod net;` to `server-sim/src/lib.rs` alongside the existing module declarations (lines 17-24 of `lib.rs`).

---

### `server-sim/src/net/server.rs` (service, request-response)

**Analog:** `server-sim/src/main.rs` (tokio runtime + boot sequence pattern)

**Tokio runtime pattern** (`main.rs` lines 48-54):
```rust
#[tokio::main]
async fn main() {
    init_observability();
    // ...
}
```

The net server spawns tokio tasks rather than calling `#[tokio::main]` — it receives a `tokio::runtime::Handle` or runs inside the existing runtime. The existing runtime is already started at `main.rs` line 48.

**Tracing pattern** (`main.rs` lines 55-62):
```rust
tracing::info!("The Marches server starting — Phase 1 boot sequence");
tracing::info!(
    json_path = AZGAAR_FULL_JSON,
    // structured fields
    "Azgaar import paths configured"
);
```

All network events use `tracing::info!` with structured fields — match this style.

**Error handling pattern** (`main.rs` lines 64-66):
```rust
let parsed_world = parse_full_json(Path::new(AZGAAR_FULL_JSON))
    .expect("Failed to parse Azgaar Full JSON — ensure server is run from project root");
```

In the server.rs context, use `anyhow::Result<()>` return types and `?` propagation rather than `.expect()` at the leaf level. `anyhow` is already in `server-sim/Cargo.toml` line 25.

**Concrete structure** (from RESEARCH.md Pattern 2):
```rust
// server-sim/src/net/server.rs
use std::sync::Arc;
use quinn::{Endpoint, ServerConfig};
use crossbeam_queue::ArrayQueue;
use shared_types::wire_protocol::ActionFrame;

pub async fn run_server(
    ingress_queue: Arc<ArrayQueue<ActionFrame>>,
) -> anyhow::Result<()> {
    let endpoint = Endpoint::server(server_config, "0.0.0.0:7777".parse()?)?;
    tracing::info!(addr = "0.0.0.0:7777", "QUIC endpoint listening");

    while let Some(incoming) = endpoint.accept().await {
        let conn = incoming.await?;
        tracing::info!(remote = %conn.remote_address(), "client connected");
        tokio::spawn(handle_connection(conn, ingress_queue.clone()));
    }
    Ok(())
}
```

---

### `server-sim/src/net/ingress.rs` (service, event-driven)

**Analog:** `server-sim/src/spatial/flat_grid.rs` — the bounded-queue + deterministic ordering pattern

**Bounded queue pattern** (`flat_grid.rs` lines 29-36):
```rust
pub struct FlatGrid {
    pub cell_size: f64,
    cells: BTreeMap<(i32, i32), BTreeSet<u64>>,  // BTreeMap, not HashMap
}
```

The ingress queue bridges tokio-land to the sync tick loop. The `crossbeam_queue::ArrayQueue` (already in Cargo.toml line 23) is the bridge type — non-blocking push/pop across the boundary.

**Determinism constraint:** The ingress task dequeues into a `BTreeMap<ClientId, Vec<ActionFrame>>` before processing — sorted by ClientId — so that tick outcomes are deterministic regardless of network arrival order.

**Concrete pattern** (from RESEARCH.md §Integration with Existing P1 Code):
```rust
// server-sim/src/net/ingress.rs
use std::sync::Arc;
use crossbeam_queue::ArrayQueue;
use shared_types::wire_protocol::ActionFrame;

pub async fn run_ingress(
    mut recv: quinn::RecvStream,
    queue: Arc<ArrayQueue<ActionFrame>>,
) {
    loop {
        match recv_framed::<ActionFrame>(&mut recv).await {
            Ok(frame) => {
                if queue.push(frame).is_err() {
                    tracing::warn!("ingress queue full — dropping frame");
                }
            }
            Err(e) => {
                tracing::info!(err = %e, "ingress stream closed");
                break;
            }
        }
    }
}
```

**Frame framing helper** (from RESEARCH.md Pattern 1):
```rust
async fn recv_framed<T: serde::de::DeserializeOwned>(
    recv: &mut quinn::RecvStream,
) -> anyhow::Result<T> {
    use tokio::io::AsyncReadExt;
    let mut len_buf = [0u8; 4];
    recv.read_exact(&mut len_buf).await?;
    let len = u32::from_be_bytes(len_buf) as usize;
    let mut buf = vec![0u8; len];
    recv.read_exact(&mut buf).await?;
    Ok(postcard::from_bytes(&buf)?)
}
```

---

### `server-sim/src/net/egress.rs` (service, event-driven)

**Analog:** `server-sim/src/persistence.rs` (async task stub pattern)

**Async stub pattern** (`persistence.rs` lines 7-9):
```rust
pub async fn connect_postgres() -> anyhow::Result<()> {
    todo!("INFRA-03: wire sqlx PgPool in P3")
}
```

The egress task is a long-lived async loop draining a bounded `tokio::sync::mpsc::Receiver<TickFrame>` and writing framed bytes to the quinn send stream.

**Send framing helper** (from RESEARCH.md Pattern 1):
```rust
async fn send_framed(
    send: &mut quinn::SendStream,
    msg: &impl serde::Serialize,
) -> anyhow::Result<()> {
    use tokio::io::AsyncWriteExt;
    let encoded = postcard::to_allocvec(msg)?;
    let len = (encoded.len() as u32).to_be_bytes();
    send.write_all(&len).await?;
    send.write_all(&encoded).await?;
    Ok(())
}
```

**Tracing pattern** — match `observability.rs` style: structured fields, no bare string formatting in the field position.

---

### `server-sim/src/net/replay.rs` (utility, file-I/O)

**Analog:** `server-sim/src/sim/determinism.rs` (FNV-1a hasher + deterministic accumulation pattern)

**FNV-1a hasher pattern** (`determinism.rs` lines 27-51):
```rust
struct DetHasher {
    state: u64,
}
impl DetHasher {
    fn new(seed: u64) -> Self {
        Self { state: 0xcbf2_9ce4_8422_2325_u64 ^ seed }
    }
    fn write_u64(&mut self, val: u64) {
        self.state ^= val;
        self.state = self.state.wrapping_mul(0x0000_0100_0000_01B3);
    }
    fn finish(&self) -> u64 { self.state }
}
```

The `replay.rs` calls `world_hash()` from `determinism.rs` as the footer verification artifact — do not re-implement, import directly:
```rust
use crate::sim::determinism::world_hash;
```

**Replay file format** (from RESEARCH.md Pattern 8):
```
[header: 16 bytes]
  magic: b"MCHREPLAY" (9 bytes)
  version: u8 (1)
  tick_rate_hz: u8 (5)
  reserved: 5 bytes
[frames: length-prefixed postcard ReplayFrame, repeated]
[footer: 8 bytes — final_world_hash: u64 little-endian]
```

**Sorted accumulation pattern** (`determinism.rs` lines 95-110):
```rust
let mut pairs: Vec<(u64, u64)> = Vec::new();
world.each_entity::<&C>(|entity, comp| {
    pairs.push((entity.id().0, extract(comp)));
});
pairs.sort_unstable_by_key(|&(eid, _)| eid);
for (eid, val) in pairs {
    hasher.write_u64(eid);
    hasher.write_u64(val);
}
```

Apply the same sort-then-hash discipline if the replay runner needs to compare intermediate state.

---

### `server-sim/src/sim/home_anchor.rs` (service, event-driven)

**Analog:** `server-sim/src/persistence.rs` (async task + `anyhow::Result` return pattern)

**Async task stub pattern** (`persistence.rs` lines 1-17):
```rust
pub async fn connect_postgres() -> anyhow::Result<()> {
    todo!("...")
}
pub async fn connect_redis() -> anyhow::Result<()> {
    todo!("...")
}
```

**Concrete grace timer pattern** (from RESEARCH.md Pattern 5):
```rust
// server-sim/src/sim/home_anchor.rs
use tokio_util::sync::CancellationToken;
use tokio::time::{sleep, Duration};
use shared_types::entity_id::EntityId;

pub struct HomeAnchorSession {
    pub entity_id: EntityId,
    pub home_cell: u32,           // CellId as u32 — no f64 positions (D-07)
    pub cancel_token: CancellationToken,
}

pub async fn handle_disconnect(
    session: HomeAnchorSession,
    // Arc<Mutex<SimWorld>> or equivalent — planner resolves concrete type
) {
    let cancel = session.cancel_token.clone();
    tokio::spawn(async move {
        tokio::select! {
            _ = sleep(Duration::from_secs(30)) => {
                tracing::info!(
                    entity_id = session.entity_id.0,
                    home_cell = session.home_cell,
                    "grace window expired — transitioning to offline NPC"
                );
                // flip is_offline=true, record home_teleport_pending
                // (concrete ECS mutation — planner wires to flecs world)
            }
            _ = cancel.cancelled() => {
                tracing::info!(
                    entity_id = session.entity_id.0,
                    "client reconnected within grace window — no state change"
                );
            }
        }
    });
}
```

**D-17 exploit prevention:** Position update to Home cell MUST happen only in the `sleep(30s)` branch, AFTER `set_offline()`. Never in reconnect path.

---

### `server-sim/src/sim/tick.rs` (service, event-driven — modify existing)

**Analog:** `server-sim/src/sim/tick.rs` itself (lines 1-163)

**Integration hook — beginning of tick** (insert after `execute_tick` entry, before `world.progress()`, `determinism.rs` integration at line 57 is the reference):
```rust
// Dequeue all pending ActionFrames from all client ingress queues.
// Iterate clients in BTreeMap order for determinism (D-07).
// Apply validated frames as ECS mutations before world.progress().
```

**Integration hook — end of tick** (insert after `world.progress()` line 57 in `run_for_n_ticks`):
```rust
// After world.progress():
// 1. Collect DeltaEvents from this tick.
// 2. Run AOI filter per client via flat_grid.aoi_entities().
// 3. Push TickFrame to each client's bounded egress mpsc::Sender.
```

**5 Hz lockstep vs 20 Hz ECS:** The existing `TICK_BUDGET = 50ms` (line 19) stays for the ECS. The lockstep network tick fires every 4th ECS tick (tick_num % 4 == 0). No change to `TARGET_HZ` or `TICK_BUDGET`.

**Determinism constraint:** ActionFrame dequeue must use a `BTreeMap<ClientId, Vec<ActionFrame>>` sorted by `ClientId` before applying to the ECS. This mirrors the `pairs.sort_unstable_by_key` pattern from `determinism.rs` line 105.

---

### `server-sim/Cargo.toml` (config — modify existing)

**Analog:** `server-sim/Cargo.toml` lines 1-44 (existing file)

**Existing exact-pin pattern** (line 8):
```toml
flecs_ecs = "=0.2.2"
```

**New dependencies to add** (following existing style):
```toml
# Networking — QUIC transport (INFRA-06)
quinn = "0.11"
rustls = "0.23"
# Serialization — replaces bincode (bincode unmaintained; see RESEARCH.md)
postcard = { version = "1", features = ["alloc"] }
# Grace timer (LIFE-08)
tokio-util = { version = "0.7", features = ["rt"] }
# TLS cert generation for dev (P2 self-signed)
rcgen = "0.13"
```

**Note:** `serde` is already present (line 15), `crossbeam-queue` is already present (line 23), `tokio` is already present (line 9), `anyhow` is already present (line 25), `tracing` is already present (line 21).

---

### `Cargo.toml` (config — modify existing)

**Analog:** `Cargo.toml` lines 1-7 (existing file)

**Current state** (lines 1-3):
```toml
[workspace]
members = ["shared-types", "server-sim"]
resolver = "2"
```

**Modification:** Add `client-gdext` to the members array:
```toml
members = ["shared-types", "server-sim", "client-gdext"]
```

---

### `client-gdext/Cargo.toml` (config — new file)

**Analog:** `server-sim/Cargo.toml` (dependency style and exact-pin pattern)

**Exact-pin pattern** (`server-sim/Cargo.toml` line 8):
```toml
flecs_ecs = "=0.2.2"
```

Apply same strategy for gdext:
```toml
godot = { version = "=0.5.0", features = ["api-4-5"] }
```

**Full new file** (from RESEARCH.md Pattern 3):
```toml
[package]
name = "client-gdext"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
godot = { version = "=0.5.0", features = ["api-4-5"] }
shared-types = { path = "../shared-types" }
postcard = { version = "1", features = ["alloc"] }
serde = { version = "1", features = ["derive"] }
quinn = "0.11"
rustls = "0.23"
tokio = { version = "1", features = ["full"] }
tracing = "0.1"
anyhow = "1"
```

**Note:** `client-gdext` does NOT get `#![deny(clippy::float_arithmetic)]` — the client legitimately needs `f32`/`f64` for Godot screen coordinates, camera transforms, and mesh vertex positions. Only server-sim simulation paths deny float.

---

### `client-gdext/src/lib.rs` (config — new file)

**Analog:** `server-sim/src/lib.rs` lines 1-24

**Lint pattern** (`server-sim/src/lib.rs` lines 14-15):
```rust
#![deny(clippy::float_arithmetic)]
#![deny(unsafe_code)]
```

Client version keeps `#![deny(unsafe_code)]` but DROPS `float_arithmetic` (screen coordinates require floats):
```rust
#![deny(unsafe_code)]
```

**gdext entry point** (from RESEARCH.md Pattern 3):
```rust
use godot::prelude::*;

struct MarchesExtension;

#[gdextension]
unsafe impl ExtensionLibrary for MarchesExtension {}

pub mod net_client;
pub mod macro_view;
```

**Safety note:** `unsafe impl ExtensionLibrary` is required by the gdext API contract. This is the one `unsafe` block that must exist in `client-gdext` despite `#![deny(unsafe_code)]`. Add `#[allow(unsafe_code)]` on that impl block specifically, or move it to a dedicated entry module that is excluded from the deny.

---

### `client-gdext/src/net_client.rs` (service, request-response)

**Analog:** `server-sim/src/net/ingress.rs` and `server-sim/src/net/egress.rs` (mirror of the server-side pair)

The `net_client.rs` is the client-side mirror of the server's ingress/egress tasks. The framing helpers (`send_framed` / `recv_framed`) are shared logic — consider extracting to a `shared-types` utility or duplicating into both crates.

**GodotClass pattern** (from RESEARCH.md Pattern 3):
```rust
#[derive(GodotClass)]
#[class(base=Node)]
pub struct NetClient {
    base: Base<Node>,
    // tokio runtime handle, quinn connection handle
}

#[godot_api]
impl INode for NetClient {
    fn init(base: Base<Node>) -> Self { /* ... */ }
    fn ready(&mut self) { /* spawn tokio tasks, connect to server */ }
    fn process(&mut self, _delta: f64) { /* poll egress channel, emit signals */ }
}
```

**Tokio-inside-Godot pattern:** gdext `process()` runs on Godot's main thread. Quinn I/O runs on a separate tokio runtime created at `ready()`. Use a bounded `std::sync::mpsc::channel` (not tokio mpsc — it's cross-thread, not async) to pass `TickFrame` events from the tokio task into Godot's process loop.

---

### `client-gdext/src/macro_view.rs` (component, event-driven)

**No analog in existing codebase** — this is the first Godot GodotClass in the project.

Use RESEARCH.md Pattern 3 (GodotClass example) and Pattern 4 (45k cell mesh approach) directly. Key points for the planner:
- `MultiMeshInstance2D` for tokens (all same circle mesh, vary per instance transform + color)
- Single `MeshInstance2D` with one `ArrayMesh` for the 45k-cell biome background (built in Rust at startup)
- `TextureRect` with SVG-imported-as-texture for the parchment border overlay
- Camera pan/zoom via `Camera2D` with `_input()` / `_unhandled_input()` GDScript signal wiring

---

### `client/godot-project/marches.gdextension` (config — new file)

**No analog in existing codebase.**

**Full file content** (from RESEARCH.md Pattern 3 — workspace layout note is critical):
```ini
[configuration]
entry_symbol = "gdext_rust_init"
compatibility_minimum = 4.2
reloadable = true

[libraries]
windows.debug.x86_64   = "res://../../target/debug/client_gdext.dll"
windows.release.x86_64 = "res://../../target/release/client_gdext.dll"
linux.debug.x86_64     = "res://../../target/debug/libclient_gdext.so"
linux.release.x86_64   = "res://../../target/release/libclient_gdext.so"
macos.debug            = "res://../../target/debug/libclient_gdext.dylib"
macos.release          = "res://../../target/release/libclient_gdext.dylib"
```

**Path note:** Two `..` levels because the project is at `client/godot-project/` and the workspace `target/` is at the repo root. Verify with `ls target/debug/` from workspace root after first build.

---

### `.github/workflows/replay-determinism.yml` (config — new file)

**No analog in existing codebase.**

Use RESEARCH.md Pattern 9 directly. Key matrix:
```yaml
matrix:
  os: [ubuntu-latest, ubuntu-24.04-arm]
```

The `compare` job downloads artifacts from both arch jobs and asserts hash equality. The test binary writes `world_hash.txt` to disk for artifact upload.

---

## Shared Patterns

### Determinism Discipline
**Source:** `server-sim/src/lib.rs` lines 14-15 + `server-sim/src/sim/determinism.rs` lines 8-13
**Apply to:** All server-side modules in `server-sim/src/net/` and `server-sim/src/sim/home_anchor.rs`

```rust
// server-sim/src/lib.rs — already present; all new net/ modules inherit this
#![deny(clippy::float_arithmetic)]
#![deny(unsafe_code)]
```

All positions in wire types and simulation state use `u32` CellId, never `f32`/`f64`. The `flat_grid.rs` uses `f64` for grid position math ONLY because it is pre-existing P1 code; new P2 network code must not introduce new float paths.

### BTreeMap Over HashMap (Determinism)
**Source:** `server-sim/src/spatial/flat_grid.rs` lines 20 + 35 + `server-sim/src/sim/determinism.rs` lines 1-13
**Apply to:** Any map/set keyed by ClientId, EntityId, or cell positions in `net/server.rs`, `net/ingress.rs`, tick loop integration

```rust
use std::collections::{BTreeMap, BTreeSet};
// Never: use std::collections::{HashMap, HashSet};
```

### Tracing Structured Logging
**Source:** `server-sim/src/main.rs` lines 55-62 + `server-sim/src/observability.rs`
**Apply to:** All new files in `server-sim/src/net/` and `server-sim/src/sim/home_anchor.rs`

```rust
// Structured fields, not string formatting in field positions
tracing::info!(
    entity_id = session.entity_id.0,
    home_cell = session.home_cell,
    "grace window expired — transitioning to offline NPC"
);
// NOT: tracing::info!("grace window expired for entity {}", session.entity_id.0);
```

### anyhow Error Propagation
**Source:** `server-sim/src/persistence.rs` lines 7-9; `server-sim/Cargo.toml` line 25
**Apply to:** All async functions in `server-sim/src/net/` and `server-sim/src/sim/home_anchor.rs`

```rust
pub async fn example() -> anyhow::Result<()> {
    let result = some_operation()?;  // ? propagation
    Ok(())
}
```

### Postcard Wire Serialization
**Source:** RESEARCH.md Pattern 1 (replaces bincode — bincode unmaintained)
**Apply to:** `server-sim/src/net/ingress.rs`, `server-sim/src/net/egress.rs`, `server-sim/src/net/replay.rs`, `client-gdext/src/net_client.rs`

```rust
// Serialize: postcard::to_allocvec(&value)?
// Deserialize: postcard::from_bytes::<T>(&buf)?
// NOT: bincode::encode_to_vec(v, config)
```

### Exact Crate Pinning for Unstable Dependencies
**Source:** `server-sim/Cargo.toml` line 8 (`flecs_ecs = "=0.2.2"`)
**Apply to:** `godot` crate in `client-gdext/Cargo.toml`

```toml
# Pattern: pin exact version for alpha/recent crates
flecs_ecs = "=0.2.2"    # existing
godot = { version = "=0.5.0", features = ["api-4-5"] }  # new — same strategy
```

### Module Declaration Pattern
**Source:** `server-sim/src/lib.rs` lines 17-24
**Apply to:** `server-sim/src/lib.rs` (add `pub mod net;`), `client-gdext/src/lib.rs`

```rust
// Existing pattern in server-sim/src/lib.rs:
pub mod ecs_components;
pub mod import;
pub mod spatial;
pub mod sim;
pub mod names;
pub mod observability;
pub mod persistence;
// Add: pub mod net;
```

---

## No Analog Found

Files where no close match exists in the codebase — planner should use RESEARCH.md patterns directly:

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `client-gdext/src/macro_view.rs` | component | event-driven | No Godot/GDExtension code exists yet; use RESEARCH.md Pattern 3 + Pattern 4 |
| `client/godot-project/` (all .tscn, .godot, .gdignore) | config | — | No Godot project files exist; use RESEARCH.md Pattern 3 for .gdextension; standard Godot 4.5 project.godot |
| `.github/workflows/replay-determinism.yml` | config | — | No CI workflows exist; use RESEARCH.md Pattern 9 directly |

---

## Metadata

**Analog search scope:** `server-sim/src/**`, `shared-types/src/**`, `Cargo.toml`, `server-sim/Cargo.toml`
**Files scanned:** 19 source files + 2 Cargo.toml files
**Pattern extraction date:** 2026-05-28

**Key codebase invariants confirmed:**
- `#![deny(clippy::float_arithmetic)]` + `#![deny(unsafe_code)]` are crate-wide in `server-sim` — all new server modules inherit this
- `BTreeMap`/`BTreeSet` exclusively (no `HashMap`/`HashSet`) throughout existing code
- `tracing::info!` with structured fields is the logging convention
- `anyhow::Result` is the error return type for fallible functions
- `serde::{Serialize, Deserialize}` derives use the inline `serde::` path (not `use serde::{...}` at top of file) — see `entity_id.rs` line 18
- Exact version pinning for alpha/unstable crates (flecs_ecs pattern)
- tokio runtime already present; quinn is tokio-native; no new runtime needed in server-sim
- `crossbeam-queue` already in Cargo.toml — use `ArrayQueue` for the ingress queue bridge
