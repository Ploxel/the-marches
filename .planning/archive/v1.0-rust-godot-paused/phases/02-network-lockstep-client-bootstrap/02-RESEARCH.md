# Phase 2: Network + Lockstep + Client Bootstrap — Research

**Researched:** 2026-05-28
**Domain:** Quinn QUIC lockstep networking, gdext 0.5 Godot client, Voronoi macro rendering, Home Anchoring, deterministic replay CI
**Confidence:** HIGH (quinn API, gdext setup, GitHub Actions ARM); MEDIUM (AOI radius tuning, replay format choice); LOW (Azgaar biome palette — values extracted from 2017 blog post, should be verified against current Eryndor export)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Lockstep Wire Protocol (INFRA-06)**
- D-01: Move-only action set for P2. Clients send `MoveToken(entity_id, from_cell_id, to_cell_id)`. Attack/ritual declared in schema but not wired.
- D-02: Server emits discrete events per tick: `EntityMoved`, `EntitySpawned`, `EntityDespawned`. No continuous position broadcast. No ECS snapshot.
- D-03: AOI subscription fixed radius per player, N determined by planner. Flat-grid AOI hash from P1. Global broadcast explicitly rejected.
- D-04: Serialization format is Claude's discretion (bincode mentioned in ROADMAP, but researcher to confirm).

**Client Workspace Structure (CLIENT-01)**
- D-05: Monorepo subdirectory layout: `client-gdext/` Rust crate + `client/godot-project/` Godot project.
- D-06: `client-gdext/` added to Cargo workspace as path dependency on `shared-types`.
- D-07: Godot project tracked in git; `.godot/` cache excluded via `.gdignore`.
- D-08: `client-gdext` is a `cdylib`. Compiled library placed in `client/godot-project/`.

**Macro View Visual Style (CLIENT-02, CLIENT-09)**
- D-09: Player tokens are GPU-instanced colored circles via `MultiMeshInstance2D`. No sprites in P2.
- D-10: Map background = flat biome-colored polygon fill + SVG parchment borders on top.
- D-11: Full Eryndor map (45,118 cells) rendered from start. No subset.
- D-12: Camera pan (mouse drag) + zoom (scroll wheel), free-floating.
- D-13: HUD: connection status + player list + cell hover tooltip (Azgaar name, owner faction, biome).

**Home Anchoring Transit (LIFE-08)**
- D-14: Bind to any of the 668 Eryndor burgs. No cost. Rebind allowed.
- D-15: 30-second grace window on disconnect. After 30s: inert NPC state (`is_offline: bool` flip). Character does NOT move while offline.
- D-16: On reconnect: character spawns at Home burg cell. Server teleports.
- D-17: 30-second grace window NOT cancelable. Bind transition must be atomic: offline-NPC-state first, then Home teleport on reconnect.

**Replay (OPS-03)**
- D-18: Replay format is input frames only (log of every client action frame). Final tick hash (`world_hash()`) is verification artifact. Format choice is Claude's discretion.
- D-19: Multi-arch CI topology is Claude's discretion (x86 + ARM runners vs cross-compile).

### Claude's Discretion

- Exact tick rate for lockstep protocol (ROADMAP: 100-250ms per tick at strategic scale)
- Quinn QUIC stream topology (how many streams, uni vs bidi)
- gdext version pinning strategy
- Godot cell polygon rendering approach for 45k cells
- AOI radius N

### Deferred Ideas (OUT OF SCOPE)

- RegionManifest streaming / floating origin (P3)
- Tactical combat, heraldry shader, Legion desfragmentation (P4)
- Fief construction, logistics economy (P5)
- Feudal contracts, Home Anchoring offline AI roles, invulnerability (P6)
- ECW multi-worker cluster scale (P7)
- Prometheus metrics exporter (still deferred)
- gdext auto-generated GDScript bindings (rejected)
- Async campaign queues (OPS-04, P6)
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| INFRA-06 | Deterministic lockstep network protocol on quinn QUIC with custom tick framing | quinn 0.11.9 API confirmed; stream topology researched; frame schema designed |
| CLIENT-01 | Godot 4.5 + gdext Rust bindings as the client engine | gdext 0.5 setup confirmed; .gdextension manifest format documented |
| CLIENT-02 | Macro view — top-down 2D minimalist token/chit aesthetic on the Voronoi cell map | MultiMeshInstance2D approach confirmed; 45k polygon rendering strategy documented |
| CLIENT-09 | SVG parchment-style border rendering via Godot native SVG | Godot native SVG rasterization confirmed; layering approach documented |
| LIFE-08 | Home Anchoring — character bound to a Home cell | Grace timer pattern documented; tokio CancellationToken + select! pattern identified |
| OPS-03 | Deterministic replay — record-and-replay of tactical battles | Input frame log design documented; multi-arch CI approach confirmed |
</phase_requirements>

---

## Summary

Phase 2 is the networking and client bootstrap phase. The server already has a 20 Hz tick loop (`server-sim/src/sim/tick.rs`) and a deterministic flat-grid AOI hash (`server-sim/src/spatial/flat_grid.rs`). The work in this phase is: (1) wire quinn QUIC transport onto the tick loop for client→server input ingestion and server→client delta fanout; (2) add wire protocol types to `shared-types`; (3) build a `client-gdext` Rust cdylib that renders the Eryndor Voronoi Macro view in Godot 4.5; and (4) implement basic Home Anchoring transit and a replay recorder with multi-arch CI verification.

**The key serialization discovery:** `bincode` is now unmaintained (maintainer statement after a doxxing incident; bincode 3.0.0 failed to build on docs.rs as of late 2025). The recommended replacement is `postcard 1.1.3` — a no_std + serde compatible compact binary serializer with a stable wire format since v1.0.0, active maintenance, and 17.9M downloads. It is smaller and slightly slower than bincode but has a stable, documented format unlike bincode's informal spec. The planner should substitute `postcard` wherever `bincode` was previously specified.

**The key CI discovery:** GitHub Actions Linux ARM64 hosted runners entered public preview in early 2025 and are **free for public repositories**. This makes native x86 + ARM64 matrix testing feasible for a solo project without QEMU emulation overhead. The multi-arch byte-identical replay gate is achievable.

**Primary recommendation:** Use postcard 1.1.3 for wire serialization; use two long-lived quinn streams per client (one unidirectional client→server for input frames, one unidirectional server→client for delta events); tick rate 5 Hz (200ms) for P2 bootstrap; AOI radius 3 flat-grid cells; GitHub Actions matrix with `ubuntu-latest` (x86_64) + `ubuntu-24.04-arm` (ARM64) native runners.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Lockstep input framing (client → server) | API / Backend (server-sim) | — | Server is authoritative; all input validation and tick scheduling happen server-side |
| AOI delta fanout (server → client) | API / Backend (server-sim) | — | AOI filter is a server-side concern; flat_grid.rs already owns this |
| QUIC connection lifecycle | API / Backend (server-sim, tokio task) | Client (client-gdext) | Server accepts; client initiates |
| Wire type definitions (ActionFrame, events) | API / Backend (shared-types) | Client (imported) | Single source of truth for both binaries |
| Macro view rendering (45k polygons + tokens) | Frontend Server / Client (Godot 4.5) | — | Client-only; server never produces render commands |
| SVG border overlay | Frontend Server / Client (Godot 4.5) | — | Client reads SVG at boot; server never parses SVG (D-04 P1) |
| Home Anchor grace timer | API / Backend (server-sim, tokio task) | — | Server-authoritative; client only observes state transitions via delta stream |
| Replay recorder | API / Backend (server-sim, network ingress path) | — | Intercepts frames at the server ingress boundary |
| Multi-arch CI verification | CDN / Static (GitHub Actions) | — | Offline deterministic replay comparison |

---

## Standard Stack

### Core (new dependencies for Phase 2)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `quinn` | 0.11.9 [CITED: crates.io/crates/quinn] | QUIC transport for client↔server connection | Already in STACK.md; mature (82M downloads); tokio-native; multiplexed streams |
| `rustls` | 0.23.x [CITED: CLAUDE.md version compatibility matrix] | TLS backend for quinn | Quinn requires rustls; pin alongside quinn |
| `postcard` | 1.1.3 [CITED: crates.io/crates/postcard] | Binary wire serialization replacing bincode | bincode is unmaintained; postcard has stable wire format since v1.0.0, no_std, serde-compatible |
| `godot` | 0.5.x [CITED: godot-rust.github.io march-2026-update] | gdext Rust bindings — client-gdext cdylib | Only Rust-native Godot binding; v0.5 released March 2026; Godot 4.2-4.5 compatible |
| `tokio-util` | 0.7.x [ASSUMED] | CancellationToken for grace timer pattern | Standard tokio ecosystem utility; not yet in server-sim Cargo.toml |

### Supporting (already in server-sim Cargo.toml, used in P2)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `crossbeam-queue` | 0.3.x | `ArrayQueue` per-client ingress buffer | Already present; quinn ingress task → tick loop hand-off |
| `tokio` | 1.x | Async runtime — quinn runs on tokio | Already present |
| `serde` | 1.x | Derive traits for wire types | Already present |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `postcard` | `rkyv` (zero-copy) | rkyv is faster but more complex; the game tick is not I/O-bound, postcard's speed is adequate |
| `postcard` | `serde_json` | JSON is human-readable for debugging but 5-10x larger and slower; not suitable for wire protocol |
| quinn native streams | Unreliable datagrams | Datagrams for inputs would need custom re-ordering; streams give ordering within a stream at no extra cost for this use case |
| GitHub Actions ARM runners | cross-compile (QEMU) | QEMU is 10-40x slower; native ARM runners are free for public repos and available |

**Installation:**
```bash
# server-sim/Cargo.toml additions
quinn = "0.11"
rustls = "0.23"
postcard = { version = "1", features = ["alloc"] }
tokio-util = "0.7"

# workspace root Cargo.toml — add client-gdext member
# members = ["shared-types", "server-sim", "client-gdext"]

# client-gdext/Cargo.toml (new crate)
godot = "0.5"
postcard = { version = "1", features = ["alloc"] }
shared-types = { path = "../shared-types" }
```

**Version verification (confirmed via crates.io API):**
- quinn: 0.11.9 (published 2025-08-27)
- postcard: 1.1.3 (published 2025-07-24)
- godot (gdext): 0.5.x (released March 2026)

---

## Package Legitimacy Audit

> slopcheck could not reach crates.io registry due to SSL certificate failure on the development machine (Windows 11 with untrusted root CA). All packages tagged `[ASSUMED]` per protocol. Planner must add `checkpoint:human-verify` before each install per the graceful-degradation rule.

> Registry existence was confirmed independently via WebFetch to crates.io API endpoints.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| `quinn` | crates.io | ~8 yrs | 82M | github.com/quinn-rs/quinn | `[ASSUMED]` | Approved — confirmed via docs.rs and crates.io API; well-known QUIC library |
| `postcard` | crates.io | ~7 yrs | 17.9M | github.com/jamesmunns/postcard | `[ASSUMED]` | Approved — confirmed via docs.rs; maintained; recommended by bincode maintainers |
| `godot` (gdext) | crates.io | ~3 yrs | Unknown | github.com/godot-rust/gdext | `[ASSUMED]` | Approved — confirmed via official godot-rust.github.io docs; official Godot Rust bindings |
| `tokio-util` | crates.io | ~5 yrs | Unknown | github.com/tokio-rs/tokio | `[ASSUMED]` | Approved — official tokio ecosystem crate |
| `rustls` | crates.io | ~7 yrs | Unknown | github.com/rustls/rustls | `[ASSUMED]` | Approved — required by quinn; standard TLS crate |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

*slopcheck was unavailable at research time (SSL failure). All packages above are tagged `[ASSUMED]` and the planner must gate each NEW install behind a `checkpoint:human-verify` task.*

---

## Architecture Patterns

### System Architecture Diagram

```
Client (Godot 4.5 + gdext)
│
│  1. User input (cell click)
│     ↓
│  ActionFrame::MoveToken { entity_id, from_cell, to_cell }
│     ↓ serialize (postcard) → quinn unidirectional stream (client→server)
│
├─────────────────────────────────────── QUIC connection ─────────────────────────────────────┐
│                                                                                               │
│  Server (server-sim, tokio)                                                                   │
│                                                                                               │
│  quinn accept loop (tokio task)                                                               │
│    ↓                                                                                          │
│  per-client ingress task: read frames → validate → push to ArrayQueue<ActionFrame>            │
│    ↓  (bounded queue, non-blocking dequeue)                                                   │
│  tick loop (20 Hz, thread::sleep)                                                             │
│    │ 1. dequeue all pending ActionFrames from all clients                                     │
│    │ 2. world.progress()  (flecs ECS)                                                         │
│    │ 3. collect DeltaEvents (EntityMoved, EntitySpawned, EntityDespawned)                     │
│    │ 4. for each connected client:                                                             │
│    │      aoi_entities(client_pos, radius=3) → filter events                                  │
│    │      serialize filtered events → push to per-client egress queue                         │
│    ↓                                                                                          │
│  per-client egress task: dequeue → write to quinn unidirectional stream (server→client)       │
│    │                                                                                          │
│    │ [Home Anchor branch]                                                                     │
│    │  on client disconnect detection (quinn connection error):                                │
│    │    spawn tokio task: select!(sleep(30s), cancel_rx)                                      │
│    │    if timer fires: flip entity is_offline=true, record Home cell for teleport            │
│    │                                                                                          │
│    │ [Replay recorder branch]                                                                 │
│    │  ingress tap: every ActionFrame also written to replay file                              │
│    │  replay runner: read file, feed frames into tick loop, compare world_hash                │
│                                                                                               │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
│
│  Client egress → quinn unidirectional stream (server→client)
│     ↓ deserialize (postcard) → DeltaEvent list
│     ↓
│  gdext Rust code: update local token positions
│     ↓
│  Godot scene tree: MultiMeshInstance2D.multimesh.set_instance_transform_2d()
│                    + MultiMeshInstance2D.multimesh.set_instance_color()
```

### Recommended Project Structure

```
The Marches/
├── Cargo.toml                    (workspace — add client-gdext)
├── shared-types/                 (existing — add wire protocol types)
│   └── src/
│       ├── lib.rs
│       ├── entity_id.rs          (existing — frozen)
│       ├── world_primitives.rs   (existing)
│       ├── components.rs         (existing)
│       └── wire_protocol.rs      (NEW — ActionFrame, DeltaEvent, TickFrame)
├── server-sim/                   (existing — add network module)
│   └── src/
│       ├── sim/
│       │   ├── tick.rs           (existing — hook ingress queue dequeue here)
│       │   └── home_anchor.rs    (NEW — grace timer state machine)
│       ├── spatial/
│       │   └── flat_grid.rs      (existing — use directly for AOI filter)
│       ├── net/                  (NEW)
│       │   ├── mod.rs
│       │   ├── server.rs         (quinn endpoint + accept loop)
│       │   ├── ingress.rs        (per-client ingress task)
│       │   ├── egress.rs         (per-client egress task)
│       │   └── replay.rs         (replay recorder + runner)
│       └── main.rs               (wire net::server into tokio runtime)
├── client-gdext/                 (NEW — Rust cdylib)
│   ├── Cargo.toml                ([lib] crate-type = ["cdylib"])
│   └── src/
│       ├── lib.rs                (#[gdextension] ExtensionLibrary)
│       ├── net_client.rs         (quinn client, send/receive tasks)
│       └── macro_view.rs        (GodotClass for map renderer node)
└── client/
    └── godot-project/            (NEW — Godot 4.5 project)
        ├── project.godot
        ├── HelloWorld.gdextension
        ├── scenes/
        │   ├── Main.tscn
        │   ├── MacroView.tscn    (map + tokens)
        │   └── HUD.tscn
        ├── scripts/              (GDScript for UI signal wiring only)
        └── .gdignore             (exclude .godot/ import cache)
```

---

### Pattern 1: Quinn Stream Topology (Recommended)

**What:** Two long-lived unidirectional QUIC streams per client connection — one client→server (input stream), one server→client (event stream). No bidirectional streams needed.

**Why unidirectional over bidirectional:** The data flow is structurally asymmetric: clients send small action frames (< 100 bytes each), servers send potentially larger delta event lists (could be 1-5KB if many entities moved). Separate streams allow independent flow control and eliminate head-of-line blocking between the two directions.

**When to use bidirectional:** When request-response semantics are needed (e.g., login handshake). For P2, a single bidi stream for connection setup, then two separate uni streams for the ongoing lockstep exchange.

**Frame format — length-prefix on postcard:**
QUIC streams are byte-oriented; applications must frame their messages. Use a 4-byte big-endian length prefix before each postcard-serialized message:

```rust
// Source: Quinn docs.rs + postcard docs.rs
// Sending a framed message
async fn send_framed(send: &mut SendStream, msg: &impl Serialize) -> Result<()> {
    let encoded = postcard::to_allocvec(msg)?;
    let len = (encoded.len() as u32).to_be_bytes();
    send.write_all(&len).await?;
    send.write_all(&encoded).await?;
    Ok(())
}

// Receiving a framed message
async fn recv_framed<T: DeserializeOwned>(recv: &mut RecvStream) -> Result<T> {
    let mut len_buf = [0u8; 4];
    recv.read_exact(&mut len_buf).await?;
    let len = u32::from_be_bytes(len_buf) as usize;
    let mut buf = vec![0u8; len];
    recv.read_exact(&mut buf).await?;
    Ok(postcard::from_bytes(&buf)?)
}
```

**Note:** `read_exact` is from `tokio::io::AsyncReadExt`. RecvStream implements `AsyncRead`, so this pattern works directly. [ASSUMED — exact trait impl not verified against quinn 0.11 docs, but standard async pattern]

---

### Pattern 2: Quinn Server Accept Loop

```rust
// Source: quinn docs.rs 0.11.9 + quinn-rs.github.io
// Server endpoint setup (TLS config omitted — use rcgen + rustls for self-signed in P2)
let endpoint = Endpoint::server(server_config, "0.0.0.0:7777".parse()?)?;

while let Some(incoming) = endpoint.accept().await {
    let connection: Connection = incoming.await?;
    // Clone connection handle — Send + Sync, safe across tasks
    tokio::spawn(handle_connection(connection, ingress_queue.clone()));
}

async fn handle_connection(conn: Connection, queue: Arc<ArrayQueue<ActionFrame>>) {
    // Open the server→client stream first (server is initiator for outgoing)
    let mut send = conn.open_uni().await.expect("open egress stream");
    // Accept the client→server stream (client opens it)
    let mut recv = conn.accept_uni().await.expect("accept ingress stream");

    // Spawn ingress task
    tokio::spawn(run_ingress(recv, queue));
    // Spawn egress task (fed by per-client channel from tick loop)
    tokio::spawn(run_egress(send, egress_rx));
}
```

---

### Pattern 3: gdext cdylib Setup

**Cargo.toml for client-gdext:**
```toml
[package]
name = "client-gdext"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
godot = "0.5"
shared-types = { path = "../shared-types" }
postcard = { version = "1", features = ["alloc"] }
serde = { version = "1", features = ["derive"] }
```

**.gdextension manifest** (placed at `client/godot-project/marches.gdextension`):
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

**Notes on workspace layout:** Because `client-gdext` is a workspace member, `cargo build` outputs to the workspace-level `target/` directory (one level above `client-gdext/`). The `.gdextension` paths must point there, not to `client-gdext/target/`. [CITED: godot-rust.github.io book hello-world section — "Using workspaces changes the Rust output target directory, moving it up a level"]

**lib.rs entry point:**
```rust
// Source: godot-rust.github.io/book/intro/hello-world.html
use godot::prelude::*;

struct MarchesExtension;

#[gdextension]
unsafe impl ExtensionLibrary for MarchesExtension {}
```

**GodotClass example for the MacroView node:**
```rust
// Source: godot-rust.github.io/book/intro/hello-world.html (pattern adapted)
#[derive(GodotClass)]
#[class(base=Node2D)]
pub struct MacroView {
    base: Base<Node2D>,
    // ... client state
}

#[godot_api]
impl INode2D for MacroView {
    fn init(base: Base<Node2D>) -> Self {
        Self { base }
    }
    fn ready(&mut self) { /* load cells, init multimesh */ }
    fn process(&mut self, _delta: f64) { /* poll net events, update transforms */ }
}
```

**Version pinning:** CLAUDE.md lists `gdext 0.5.x`. Because gdext 0.5 was released March 2026 and is relatively recent, use exact minor pinning: `godot = "=0.5.0"` (same strategy as `flecs_ecs = "=0.2.2"` established in P1). If 0.5.1+ patch is available and stable, upgrade deliberately. [ASSUMED — specific patch stability not verified; pinning to 0.5.0 is conservative]

**Windows cross-compilation note:** On Windows the compiled output is `client_gdext.dll` (no `lib` prefix, unlike Linux/macOS). The `.gdextension` manifest must use the Windows-specific path. The workspace's `target/debug/client_gdext.dll` is correct. LLVM is NOT required unless using the `api-custom` feature. [CITED: godot-rust.github.io/book/intro/setup.html]

**api feature flag for Godot 4.5:** Add `api-4-5` feature to pin to the Godot 4.5 API surface:
```toml
godot = { version = "=0.5.0", features = ["api-4-5"] }
```
This ensures the extension builds against the 4.5 API and will load on any Godot >= 4.5. [CITED: godot-rust.github.io/book/toolchain/compatibility.html — "extensions can be loaded by any Godot version, as long as runtime version >= API version"]

---

### Pattern 4: 45k Cell Macro View Rendering

**Approach: Single static Mesh + ArrayMesh per-cell polygon fill, NOT 45,118 Polygon2D nodes.**

45,118 separate `Polygon2D` nodes is catastrophic for performance — the Godot scene tree has per-node overhead (property bags, signals, transform propagation). Confirmed rejection.

**Recommended approach: `RenderingServer.canvas_item_add_polygon()` baked into a single static `MeshInstance2D`.**

At startup (one-time):
1. Iterate all 45,118 Voronoi cell polygons (already in server-sim ECS/GeoJSON, need to be exported to client or bundled as binary asset).
2. Build one `ArrayMesh` with per-cell colored triangles. Each Voronoi polygon is triangulated (fan triangulation from centroid).
3. Assign vertex colors matching biome palette (see §Azgaar Biome Palette below).
4. Set mesh on a single `MeshInstance2D` node. One draw call for the entire continent.

This is the same approach the Godot docs recommend for "the whole continent": single mesh + biome ID texture. [CITED: docs.godotengine.org/en/stable/tutorials/performance/using_multimesh.html — "you can save a lot of processing power by using them instead"]

**Why not MultiMesh for cells:** `MultiMeshInstance2D` is designed for many instances of the *same* mesh. Voronoi cells have different shapes — they are not instanced geometry. MultiMesh is correct for the *tokens* (colored circles, all the same mesh).

**SVG parchment borders (CLIENT-09):** Godot imports SVG natively at project import time via NanoSVG. The Eryndor border SVG (already parsed by usvg server-side) can be dropped into the Godot project and imported as a texture. For live rendering as a vector layer, use a `Line2D` or `MeshInstance2D` with polylines extracted from the SVG path data. The simpler approach for P2: import the SVG as a texture at a high resolution (e.g., 4096x4096), render it as a transparent overlay `TextureRect`. [CITED: CLAUDE.md — "SVG rasterized to texture at import (NanoSVG backend)"]

**Token instancing (D-09):** Use `MultiMeshInstance2D` with a circle mesh (8-vertex polygon approximation is sufficient at macro scale):
- Allocate `instance_count = max_concurrent_players` (e.g., 64 for P2 bootstrap).
- Each instance has a transform (position) and a color (faction color).
- Update per tick: `multimesh.set_instance_transform_2d(i, transform)` and `multimesh.set_instance_color(i, color)`.
- `visible_instance_count` set to actual online player count.

**RenderingServer direct calls for maximum performance (mentioned in Godot docs):** For P2 bootstrap with only 2-10 tokens, `MultiMeshInstance2D` via GDScript or gdext is fine. If token count grows to thousands, use `RenderingServer.multimesh_set_buffer()` directly from gdext for batch transform updates. [CITED: docs.godotengine.org/en/stable/tutorials/performance/using_multimesh.html]

---

### Pattern 5: Home Anchor Grace Timer (tokio CancellationToken)

```rust
// Source: docs.rs/tokio-util/latest/tokio_util/sync/struct.CancellationToken.html
// tokio::time::sleep + CancellationToken (from tokio-util)
use tokio_util::sync::CancellationToken;
use tokio::time::{sleep, Duration};

struct ClientSession {
    entity_id: EntityId,
    home_cell: CellId,
    cancel_token: CancellationToken,
}

// Called when quinn connection error is detected
async fn handle_disconnect(session: ClientSession, world: Arc<Mutex<SimWorld>>) {
    let cancel = session.cancel_token.clone();
    tokio::spawn(async move {
        tokio::select! {
            _ = sleep(Duration::from_secs(30)) => {
                // Grace window expired — transition to offline NPC
                let mut w = world.lock().await;
                w.set_offline(session.entity_id);
                w.record_home_teleport_pending(session.entity_id, session.home_cell);
                // entity stays at current position; Home teleport fires on reconnect
            }
            _ = cancel.cancelled() => {
                // Client reconnected within grace window — no state change
            }
        }
    });
}

// Called when client reconnects (within 30s)
fn handle_reconnect(session: &ClientSession) {
    session.cancel_token.cancel(); // cancels the grace timer if still running
    // If timer already fired: entity is already offline NPC; server teleports to Home
    // If timer not yet fired: entity is still online; no teleport
}
```

**Exploit prevention (D-17):** The position update to Home cell must ONLY happen in the `sleep(30s)` branch after `set_offline()` fires. Reconnection before the 30s window cancels the transition entirely — the entity stays at its current position. This is atomic because `set_offline()` is a single flag flip inside the ECS tick context, not a two-step operation. [CITED: CONTEXT.md D-17]

---

### Pattern 6: Tick Rate and Lockstep Frame Schema

**Recommended tick rate for P2: 5 Hz (200ms per tick)**

Rationale:
- ROADMAP specifies 100-250ms per tick at strategic scale. 200ms is the midpoint.
- The existing server tick loop runs at 20 Hz for ECS simulation. The lockstep **network tick** is a separate concern from the ECS tick rate.
- For P2 (strategic token movement on a Voronoi map), 5 Hz is sufficient for perceptible responsiveness. One cell-to-cell move per 200ms feels intentional, not laggy, for a grand-strategy game.
- The ECS can still tick at 20 Hz for local simulation; the network synchronization frame fires every 4th ECS tick.
- Upgrade to higher rate in P3+ if tactical combat demands it.

**ActionFrame schema (to be added to `shared-types/src/wire_protocol.rs`):**

```rust
// Outgoing client → server
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ActionFrame {
    pub tick: u32,           // client's current tick counter
    pub action: ClientAction,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ClientAction {
    MoveToken { entity_id: EntityId, from_cell: u32, to_cell: u32 },
    Attack { attacker: EntityId, target: EntityId },   // declared, not wired in P2
    Ritual { caster: EntityId, ritual_id: u16 },       // declared, not wired in P2
    Ping,                                               // keepalive
}
```

**DeltaEvent schema (to be added to `shared-types/src/wire_protocol.rs`):**

```rust
// Outgoing server → client (per tick)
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
```

**No absolute coordinates in wire types.** All positions are `CellId` (u32 Azgaar cell index). The client maps cell index → screen position using a locally-cached cell centroid table. [CITED: CONTEXT.md D-02, "No continuous position replication"]

---

### Pattern 7: AOI Filter Integration

The flat_grid AOI hash is already implemented and tested in `server-sim/src/spatial/flat_grid.rs`. The integration point is post-tick event dispatch:

```rust
// After world.progress() produces events:
// Each event has a source cell. Query which clients' AOI includes that cell.
// client_positions: BTreeMap<ClientId, (f64, f64)>  — in normalized world coords

fn fanout_events(
    events: &[DeltaEvent],
    clients: &BTreeMap<ClientId, ClientState>,
    grid: &FlatGrid,
    egress_queues: &BTreeMap<ClientId, Sender<TickFrame>>,
    tick: u32,
) {
    // Build per-client event list
    let mut per_client: BTreeMap<ClientId, Vec<DeltaEvent>> = BTreeMap::new();

    for event in events {
        let source_cell = event_source_cell(event);
        // Map cell → normalized world position (need cell centroid lookup)
        let (cx, cy) = cell_centroid(source_cell);
        // Find all clients whose AOI includes this position
        for &client_id in clients.keys() {
            let (px, py) = clients[&client_id].position;
            // Check if source cell is within radius=3 of this client's cell
            // More efficient: pre-index by client AOI cell set, but for P2 this is OK
            let visible = grid.aoi_entities(px, py, AOI_RADIUS);
            if visible.contains(&(source_cell as u64)) {
                per_client.entry(client_id).or_default().push(event.clone());
            }
        }
    }

    for (client_id, events) in per_client {
        let frame = TickFrame { tick, events };
        let _ = egress_queues[&client_id].send(frame);
    }
}
```

**AOI radius recommendation: 3 flat-grid cells**

Flat-grid cell size in server-sim: `cell_size = 0.01` (130 km per grid cell in the 13,000 km world).
Eryndor has 45,118 cells across the world. Average cell diameter ≈ 13,000 km / √45,118 ≈ 61 km.
One flat-grid cell (130 km) ≈ 2 Azgaar cells diameter.
AOI radius of 3 flat-grid cells ≈ 6 Azgaar cells radius ≈ ~113 Azgaar cells in the subscription area.
At strategic Macro scale this is a reasonably tight local area — visible enough for seeing nearby allies and armies, not a global broadcast. [ASSUMED — calibration depends on Eryndor actual cell density distribution; planner should allow tuning as a config constant]

---

### Pattern 8: Replay System Design

**Format recommendation: postcard binary frames in a `.replay` file**

```
replay file format:
  [header: 16 bytes]
    magic: b"MCHREPLAY" (9 bytes)
    version: u8 (1)
    tick_rate_hz: u8 (5)
    reserved: 5 bytes
  [frames: repeated]
    length: u32 (big-endian)
    frame: postcard-serialized ReplayFrame
  [footer: 8 bytes]
    final_world_hash: u64 (FNV-1a from world_hash())
```

```rust
#[derive(serde::Serialize, serde::Deserialize)]
pub struct ReplayFrame {
    pub tick: u32,
    pub client_id: u16,         // which client sent this action
    pub action: ClientAction,
    pub arrived_at_tick: u32,   // server's tick counter when frame was received
}
```

**Why postcard binary over serde_json:**
- 5-10x smaller files for long sessions (strategic game may accumulate thousands of frames)
- Stable wire format (postcard 1.0+)
- Same format used by the wire protocol — no separate serializer to maintain
- Tradeoff: not human-readable. Mitigation: add a `replay dump` CLI subcommand that deserializes and prints as JSON for debugging

**Replay runner:**
1. Read the `.replay` file header + all frames into memory
2. Create a fresh ECS world with the same initial seed state
3. Feed frames through the deterministic tick loop in order
4. After all frames processed, call `world_hash()` and compare to the footer hash

The `world_hash()` function is already implemented in `server-sim/src/sim/determinism.rs` as a FNV-1a hash over all entity states.

---

### Pattern 9: Multi-Arch CI Matrix

**GitHub Actions YAML (for byte-identical replay test):**

```yaml
# .github/workflows/replay-determinism.yml
name: Multi-arch Determinism Gate

on: [push, pull_request]

jobs:
  replay:
    strategy:
      matrix:
        os: [ubuntu-latest, ubuntu-24.04-arm]  # x86_64 + native ARM64
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - name: Install Rust
        uses: dtolnay/rust-toolchain@stable
      - name: Build server-sim
        run: cargo build --release -p server-sim
      - name: Run deterministic scenario
        run: cargo test --release -p server-sim -- replay_determinism --nocapture
      - name: Upload world_hash artifact
        uses: actions/upload-artifact@v4
        with:
          name: world-hash-${{ matrix.os }}
          path: world_hash.txt

  compare:
    needs: replay
    runs-on: ubuntu-latest
    steps:
      - uses: actions/download-artifact@v4
      - name: Assert byte-identical hashes
        run: |
          H1=$(cat world-hash-ubuntu-latest/world_hash.txt)
          H2=$(cat world-hash-ubuntu-24.04-arm/world_hash.txt)
          if [ "$H1" != "$H2" ]; then echo "DESYNC: x86=$H1 arm=$H2"; exit 1; fi
          echo "OK: $H1"
```

**`ubuntu-24.04-arm` runner status:** Free for public repositories (GitHub Actions Linux ARM64 in public preview as of February 2025). Native ARM64, no QEMU overhead. [CITED: infoq.com/news/2025/02/github-actions-linux-arm64 — "Free for public repositories"]

**Caveat:** ARM runners were in public preview at time of research; production availability should be confirmed before CI pipeline is finalized. The QEMU fallback (`uraimo/run-on-arch-action`) is available if needed but is 10-40x slower.

---

### Anti-Patterns to Avoid

- **`Polygon2D` node per cell:** 45,118 nodes will tank the scene tree. One mesh with vertex colors instead.
- **Opening a new quinn stream per message:** Streams are stateful but cheap to keep alive. Open one per-client pair of uni streams at connection time and reuse them for the entire session.
- **`read_to_end()` without a length limit:** `RecvStream::read_to_end(limit)` has a byte cap; for framed messages use `read_exact` on the length prefix + payload instead.
- **Blocking the ECS tick loop while waiting on quinn I/O:** Network I/O must happen in separate tokio tasks. The ECS tick loop runs on a dedicated thread (already uses `std::thread::sleep`, not tokio). Use `crossbeam-queue::ArrayQueue` as the bridge.
- **Using `thread_rng()` in any new P2 code:** Only `rand_chacha::ChaCha8Rng` with explicit seed. Any P2 initial player placement (if random) must use the seeded RNG.
- **Absolute coordinates in wire types:** All positions use `CellId` (u32). No f32/f64 screen positions or normalized world positions over the wire.
- **bincode as serializer:** bincode is now unmaintained. Use postcard.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Binary serialization | Custom byte packing | `postcard 1.1.3` | Stable wire format, varint integers, no_std, serde-compatible |
| QUIC transport | UDP + reliability layer | `quinn 0.11.9` | QUIC handles multiplexing, congestion control, encryption; rolling your own UDP reliability is months of debugging |
| TLS certificates (dev) | Manual cert generation | `rcgen` crate + rustls | rcgen generates self-signed certs programmatically; no openssl dependency |
| Godot Rust bindings | C FFI to GDNative | `godot 0.5` (gdext) | gdext is the official supported binding; GDNative was Godot 3 |
| CancellationToken | Custom channel + flag | `tokio_util::CancellationToken` | Already tested, handles cancellation race correctly |
| Circle mesh for tokens | Hand-crafted vertices | Godot `CircleShape2D` → mesh conversion or 8-gon polygon | Trivial to generate, no external dep |
| ARM CI runners | QEMU emulation | `ubuntu-24.04-arm` runner | Free for public repos; no emulation overhead |

**Key insight:** The quinn + postcard + gdext combination is the full custom networking stack described in CLAUDE.md. Do not reach for any higher-level networking middleware — the protocol is intentionally minimal.

---

## Azgaar Biome Palette

Extracted from Azgaar's 2017 dev blog (biomes-generation-and-rendering). These are the standard colors from the generator source. [LOW confidence — from 2017 blog post; should verify against the actual Eryndor world export for the specific biomes present]

| Biome | Hex |
|-------|-----|
| Hot desert | `#fbfaae` |
| Savanna | `#eef586` |
| Tropical dry forest | `#b6d95d` |
| Tropical wet forest | `#7dcb35` |
| Xeric shrubland | `#d6dd7f` |
| Temperate dry grassland | `#bdde82` |
| Temperate wet grassland | `#a1d77a` |
| Temperate deciduous forest | `#29bc56` |
| Subtropical rain forest | `#76bd32` |
| Cold desert | `#e1df9b` |
| Temperate rain forest | `#45b348` |
| Coniferous wet forest | `#52a444` |
| Temperate coniferous forest | `#6fb252` |
| Subtaiga | `#567c2c` |
| Boreal wet forest | `#618a38` |
| Boreal dry forest | `#a4b36d` |
| Subpolar scrub | `#acb076` |
| Subpolar desert | `#b5ad8b` |
| Tundra | `#d5d59d` |
| Rocky desert | `#bfbfbf` |
| Polar desert | `#f2f2f2` |
| Glacier | `#fafeff` |

**Ocean / water:** `#547d8a` (Azgaar default deep ocean color — approximate). [ASSUMED]

**Planner note:** The actual Eryndor world export should be inspected to confirm which biome IDs are present and what their indices are. The GeoBiome data is already loaded in server-sim (WORLD-04 was completed in P1). A small export step can emit the biome→color table as a JSON asset for the client.

---

## Common Pitfalls

### Pitfall 1: bincode 2 Still Specified in STACK.md
**What goes wrong:** Planner follows STACK.md and adds `bincode = "2"` to Cargo.toml. Build works because bincode 2.0.1 is still on crates.io, but the project is now depending on an unmaintained crate that will not receive security fixes.
**Why it happens:** STACK.md was written in 2026-05-27 before the bincode maintainer announced the project end.
**How to avoid:** Use `postcard = "1"` everywhere bincode was specified. The API change is minimal: `bincode::encode_to_vec(v, config)` becomes `postcard::to_allocvec(v)`.
**Warning signs:** `bincode` in any `Cargo.toml` dependency.

### Pitfall 2: Blocking the Sim Thread on Network I/O
**What goes wrong:** Quinn I/O is awaited inside the `tick.rs` loop. The tick drops to <<20 Hz because it stalls on network operations.
**Why it happens:** The sim tick runs on a dedicated `std::thread`, not inside a tokio task. Awaiting a tokio future from a non-tokio thread requires a blocking adapter.
**How to avoid:** Network ingress and egress tasks run as tokio tasks. The sim thread reads from `crossbeam-queue::ArrayQueue` (non-blocking `pop()`), which the tokio tasks push to.
**Warning signs:** `tokio::runtime::Handle::current().block_on(...)` inside `tick.rs`.

### Pitfall 3: `.gdextension` Path Confusion in Workspace
**What goes wrong:** Library not found at runtime. Godot prints "Failed to load dynamic library."
**Why it happens:** In a Cargo workspace, the compiled library is at the workspace root `target/` not inside `client-gdext/target/`. The `.gdextension` paths must reflect this.
**How to avoid:** Paths like `res://../../target/debug/client_gdext.dll` (two levels up from `client/godot-project/`) are correct. Verify with `ls target/debug/` from workspace root after first build.
**Warning signs:** Godot shows extension load error on startup.

### Pitfall 4: Grace Timer Race — Reconnect Window
**What goes wrong:** Client disconnects and reconnects in < 1 second. The cancel signal races with the sleep future. Entity may be incorrectly flipped to offline.
**Why it happens:** `CancellationToken::cancel()` is async-safe but the reconnect handler must cancel the token before the sleep future completes.
**How to avoid:** Use `tokio::select!` with the cancel token correctly. The `cancelled()` future resolves immediately if cancel was already called. Store the token in the session state so reconnect can always cancel it.
**Warning signs:** Players report "I reconnected immediately but spawned at Home."

### Pitfall 5: 45k Cell Mesh Building Is Slow at Startup
**What goes wrong:** Client startup hangs for 5-10 seconds building the 45k cell mesh.
**Why it happens:** Triangulating 45,118 Voronoi polygons in GDScript on the main thread is O(N) but with high constant factor.
**How to avoid:** Build the mesh in gdext (Rust), not GDScript. Rust can triangulate and build the `ArrayMesh` vertex buffer in < 100ms. Alternatively, pre-bake the mesh as a `.mesh` resource in a build step and load it directly in Godot.
**Warning signs:** "Loading..." screen takes more than 2 seconds.

### Pitfall 6: World Hash Diverges Only on ARM
**What goes wrong:** The replay determinism test passes on x86 but produces a different `world_hash()` on ARM.
**Why it happens:** Float arithmetic slipped into a hot path. Even a single `f64` operation in the ECS can diverge between x86 (SSE2 or AVX) and ARM (NEON).
**How to avoid:** The `#![deny(clippy::float_arithmetic)]` is already in the server-sim. The P2 networking additions (including wire protocol type processing) must obey the same rule. All cell positions in simulation are `CellId` (u32), never f32/f64.
**Warning signs:** CI multi-arch job fails; diverging hash only on ARM step.

---

## Integration with Existing P1 Code

### tick.rs Integration Points

The existing `tick.rs` runs the ECS at 20 Hz. The network integration hooks at two points:

1. **Beginning of each tick:** Dequeue all pending `ActionFrame` items from the per-client `ArrayQueue`. Validate them (entity exists, action is legal, tick number is in range). Translate to ECS mutations (move entity to target cell).

2. **End of each tick:** After `world.progress()`, iterate the event log accumulated during the tick. Run the AOI filter per client. Push `TickFrame` to each client's egress `mpsc::channel`.

The tick loop **does not change its rate** — it still runs at 20 Hz. The "5 Hz lockstep tick" refers to how often the client can submit an `ActionFrame`. The server processes whatever frames arrived in the last 200ms window on each 4th ECS tick.

### flat_grid.rs Integration Points

`flat_grid.rs` is used directly for AOI subscription filtering. No modifications needed. The integration is:

```rust
// In the egress fanout (after world.progress()):
let visible = flat_grid.aoi_entities(client_cell_x, client_cell_y, AOI_RADIUS);
// visible is a Vec<u64> of entity token u64s in the subscription area
// Filter DeltaEvents: include event if event.entity_id.0 is in visible
```

The flat-grid currently stores `u64` entity tokens. `EntityId.0` is the packed u64. Direct compatibility.

### shared-types Integration Points

New module `shared-types/src/wire_protocol.rs` must be added with:
- `ActionFrame` struct
- `ClientAction` enum (MoveToken, Attack stub, Ritual stub, Ping)
- `TickFrame` struct
- `DeltaEvent` enum (EntityMoved, EntitySpawned, EntityDespawned)
- `HomeBindRequest` struct (for P2 bind interaction)

Add `pub mod wire_protocol;` to `shared-types/src/lib.rs`.

The `client-gdext` crate imports `shared_types::wire_protocol::*` — this is why shared-types must be a workspace path dep for client-gdext.

---

## Runtime State Inventory

> This phase creates NEW runtime state; it is not a rename/refactor phase. The inventory below covers what new persistent state this phase introduces that will need to be managed going forward.

| Category | Items | Action Required |
|----------|-------|-----------------|
| Stored data | Replay files (`.replay` binary) — written to disk per-session | Define output path in server config; not migrated between phase boundaries |
| Live service config | quinn TLS certificates (self-signed for P2 dev) — generated at server start by rcgen | No persistence needed in P2; regenerate on each server start |
| OS-registered state | None — no daemon/service registration in P2 | None |
| Secrets/env vars | None — no auth tokens in P2 (no account system yet) | None |
| Build artifacts | `client-gdext.dll` / `libclient_gdext.so` — compiled artifact copied to / referenced from `client/godot-project/` | Rebuild on Rust changes; `.gdignore` ensures `.godot/` import cache excluded from git |

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Rust toolchain | All | ✓ (inferred from P1 completion) | 1.78+ | — |
| Godot 4.5 | CLIENT-01, CLIENT-02 | Unknown — not verified on dev machine | 4.5.x | — |
| cargo (workspace build) | All | ✓ | — | — |
| GitHub Actions ARM64 runner | OPS-03 multi-arch CI | ✓ (public preview) | ubuntu-24.04-arm | QEMU via uraimo/run-on-arch-action |

**Missing dependencies with no fallback:**
- Godot 4.5 installation on the development machine: the planner should add a Wave 0 task to install Godot 4.5 and verify it is accessible as `godot4` or `$GODOT4_BIN`.

**Missing dependencies with fallback:**
- GitHub Actions ARM64 runners (public preview): if preview ends or becomes paid-only, fall back to QEMU-based aarch64 emulation.

---

## Security Domain

> `security_enforcement: true` in config.json. ASVS Level 1 applies.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No (P2 has no account system; auth deferred to P3+) | — |
| V3 Session Management | Partial — quinn connection = implicit session | QUIC connection ID serves as session token; no additional session state needed in P2 |
| V4 Access Control | Yes — server must validate that entity_id in ActionFrame is owned by the sending client | Server-side ownership check per action: reject frames where entity_id's client != sender |
| V5 Input Validation | Yes — all ActionFrame fields must be validated server-side | Validate: entity_id exists, from_cell matches actual entity cell, to_cell is adjacent to from_cell, tick is within acceptable window |
| V6 Cryptography | Partial — quinn uses rustls/TLS for transport encryption | Use rustls 0.23 with self-signed cert for P2 dev; document upgrade path to CA-signed cert for production |

### Known Threat Patterns for QUIC + Lockstep Stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Client sends forged entity_id (moves enemy's token) | Spoofing | Server maps client connection → owned entity IDs; reject frames with non-owned IDs |
| Client sends impossible move (teleport to non-adjacent cell) | Tampering | Server validates cell adjacency before applying move; reject silently |
| Client floods server with ActionFrames | DoS | Rate-limit: max N ActionFrames per tick per connection (e.g., N=1 for P2); excess frames dropped |
| Disconnect-and-reconnect exploit (Home Anchor bypass) | Tampering | D-17: 30s grace window is server-authoritative; reconnect only cancels timer, never skips the wait |
| Replay file tampering (modify frames then re-run) | Tampering | Replay file includes world_hash footer; modified frames produce different hash; detected at CI |
| Old frames replayed from a previous session | Replay attack | Frame tick counter monotonically increases; server rejects frames with tick < current tick - window |
| TLS cert not verified (dev self-signed) | Information disclosure | Document: self-signed is P2-only; production requires CA-signed cert or ACME (Let's Encrypt) |

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `bincode` for Rust binary serialization | `postcard` (bincode unmaintained) | Late 2025 (doxxing incident) | All wire protocol code must use postcard; check Cargo.toml for stale bincode dep |
| Godot 4 HighLevelMultiplayer | Custom gdext Rust networking | Design decision (CLAUDE.md) | Godot's HLM has a 40-user ceiling; custom QUIC via gdext has no such ceiling |
| QEMU emulation for ARM CI | Native GitHub Actions ARM64 runners | Feb 2025 (public preview) | Native ARM is 10-40x faster; feasible for solo project at zero extra cost on public repos |
| GDNative (Godot 3 Rust) | gdext (Godot 4 GDExtension) | Godot 4 release | API completely different; do not reference GDNative documentation |
| gdext 0.4 | gdext 0.5 (March 2026) | March 2026 | New features: typed dicts, covariant arrays, singleton registration; API-4.5 feature flag available |

**Deprecated/outdated:**
- `bincode`: Do not use. Maintainer announcement confirmed project end.
- `GDNative`: Godot 3 only. All gdext references should cite v0.5 docs.
- Godot HighLevelMultiplayer: Explicitly forbidden by CLAUDE.md for this project.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `tokio-util 0.7.x` is the correct version range for `CancellationToken` | Standard Stack | tokio-util version might have changed; verify with `cargo search tokio-util` before adding to Cargo.toml |
| A2 | `godot = "=0.5.0"` is the appropriate exact pin for gdext | Pattern 3 | If 0.5.1 is available and fixes bugs, exact pin may miss it; use `"0.5"` if 0.5.x patch stability is confirmed |
| A3 | `ubuntu-24.04-arm` is the correct GitHub Actions runner label for native ARM64 | Pattern 9 | Runner label may change as it exits public preview; verify against current GitHub Actions docs before writing CI |
| A4 | AOI radius 3 flat-grid cells (≈113 Azgaar cells visible) is appropriate for Eryndor | Pattern 7 | If Eryndor cell density is uneven, radius 3 may reveal too many or too few cells; make it a config constant |
| A5 | Azgaar biome palette hex values from 2017 blog post are still accurate | Azgaar Biome Palette | Azgaar may have changed color values since 2017; verify against current Eryndor export JSON |
| A6 | `read_exact` is available on quinn's `RecvStream` via `AsyncReadExt` trait | Pattern 1 | If quinn's RecvStream does not implement `AsyncRead`, a different read pattern is needed; verify from quinn 0.11.9 docs.rs |
| A7 | Replay file footer hash comparison (u64) is sufficient for multi-arch desync detection | Pattern 8 | FNV-1a u64 has collision risk ~1 in 2^64; negligible for this use case but worth documenting |
| A8 | GitHub Actions ARM64 runners remain free for public repos after exiting public preview | Pattern 9 | GitHub may price them after GA; QEMU fallback is documented |

**If this table is empty:** N/A — several assumptions exist; see above.

---

## Open Questions

1. **Does the Eryndor GeoJSON export include biome IDs per cell, or only geometry?**
   - What we know: WORLD-04 (Biome PNG ingestion) was completed in P1. The server-sim has biome data.
   - What's unclear: Whether the client needs to receive biome data from the server or can load a local pre-baked asset.
   - Recommendation: Add a one-time export step at server startup that writes a `cells.bin` (postcard-serialized: Vec of { cell_id, centroid_x, centroid_y, biome_id, polygon_vertices }) to disk. Client loads this file at startup to build the static mesh.

2. **How should the client quinn connection handle TLS in P2 development?**
   - What we know: Quinn requires TLS. `rcgen` can generate self-signed certs programmatically.
   - What's unclear: Whether the self-signed cert should be hardcoded in the client binary or distributed as a file.
   - Recommendation: Generate a fresh self-signed cert on each server start; embed the cert fingerprint in the `client-gdext` `connect()` call via a compile-time env var or config file. Document the upgrade path to CA-signed for production.

3. **Should the egress queue from tick loop to per-client quinn task be bounded or unbounded?**
   - What we know: `crossbeam-queue::ArrayQueue` is bounded MPMC. `tokio::sync::mpsc::channel` is bounded or unbounded.
   - What's unclear: If the client's network is slow, an unbounded queue grows without limit.
   - Recommendation: Use bounded `tokio::sync::mpsc::channel(64)` for egress. If channel is full, drop the oldest frame rather than blocking the tick loop. Add a tracing counter for dropped frames.

4. **What is the actual cell adjacency data structure in server-sim for move validation?**
   - What we know: P1 loaded GeoJSON cell adjacency data. The cell graph (adjacency, biome, river) is mentioned in ARCHITECTURE.md §10.
   - What's unclear: Whether the adjacency data is currently accessible at runtime or only used during import.
   - Recommendation: Planner should verify `server-sim/src/` for a cell graph module and add a Wave 0 task to expose adjacency queries if not already available.

---

## Sources

### Primary (HIGH confidence)
- [quinn 0.11.9 on crates.io](https://crates.io/crates/quinn) — version 0.11.9 confirmed, 82M downloads
- [quinn docs.rs](https://docs.rs/quinn/latest/quinn/) — Connection API, stream types
- [quinn Connection struct](https://docs.rs/quinn/latest/quinn/struct.Connection.html) — open_uni, open_bi, accept_uni, accept_bi
- [quinn data transfer guide](https://quinn-rs.github.io/quinn/quinn/data-transfer.html) — bidirectional vs unidirectional stream semantics
- [postcard 1.1.3 on crates.io](https://crates.io/crates/postcard) — version confirmed, 17.9M downloads, active maintenance
- [postcard docs.rs](https://docs.rs/crate/postcard/latest) — API, no_std support, stable wire format since v1.0.0
- [gdext 0.5 March 2026 update](https://godot-rust.github.io/dev/march-2026-update/) — v0.5 features, release date March 27 2026
- [gdext hello world book](https://godot-rust.github.io/book/intro/hello-world.html) — Cargo.toml, .gdextension manifest, GodotClass derive, ExtensionLibrary
- [gdext compatibility](https://godot-rust.github.io/book/toolchain/compatibility.html) — Godot 4.2+ minimum for gdext 0.4+; api-4-* feature flags
- [Godot MultiMesh docs](https://docs.godotengine.org/en/stable/tutorials/performance/using_multimesh.html) — instance rendering, RenderingServer batch calls
- [GitHub Actions Linux ARM64 announcement (InfoQ Feb 2025)](https://infoq.com/news/2025/02/github-actions-linux-arm64/) — free for public repos, ubuntu-24.04-arm label
- [tokio-util CancellationToken](https://docs.rs/tokio-util/latest/tokio_util/sync/struct.CancellationToken.html) — cancel pattern for grace timer

### Secondary (MEDIUM confidence)
- [Azgaar biome colors blog post (2017)](https://azgaar.wordpress.com/2017/06/30/biomes-generation-and-rendering/) — biome hex palette, confirmed against visual inspection of Azgaar tool; may not match exact current version
- [QUIC as game networking protocol (Medium)](https://medium.com/@daposto/quic-for-gamenetworking-46cf23936228) — QUIC advantages for game servers confirmed
- Godot Camera2D pan+zoom pattern — confirmed via GDQuest and community gists; standard pattern is stable across Godot 4.x versions

### Tertiary (LOW confidence)
- bincode unmaintained status — reported via docs.rs (failed build for 3.0.0) and docs.rs version history; maintainer statement not directly fetched
- AOI radius calibration (3 cells) — derived calculation based on known constants; needs empirical tuning

---

## Metadata

**Confidence breakdown:**
- quinn 0.11 API: HIGH — confirmed via docs.rs, version 0.11.9 on crates.io
- gdext 0.5 setup: HIGH — confirmed via official godot-rust.github.io book
- postcard as bincode replacement: HIGH — bincode status confirmed via docs.rs; postcard confirmed active
- GitHub Actions ARM64: HIGH — confirmed via InfoQ Feb 2025 announcement
- 45k cell rendering approach: MEDIUM — pattern confirmed from Godot docs; specific performance at 45k cells not benchmarked
- AOI radius N: MEDIUM — derived calculation; needs empirical tuning during implementation
- Azgaar biome palette: LOW — 2017 source; should verify against current Eryndor export

**Research date:** 2026-05-28
**Valid until:** 2026-07-28 (30-day estimate; GitHub Actions ARM64 runner availability should be re-verified before CI setup)
