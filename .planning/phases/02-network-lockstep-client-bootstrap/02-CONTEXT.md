# Phase 2: Network + Lockstep + Client Bootstrap - Context

**Gathered:** 2026-05-28
**Status:** Ready for planning

<domain>
## Phase Boundary

Lock the deterministic lockstep wire protocol on `quinn` QUIC and ship a Godot 4.5 + gdext client that renders the full Eryndor Voronoi Macro view — two players see each other's tokens move in real time; multi-arch (x86 + ARM) byte-identical replay CI passes.

**What this phase delivers:**
- QUIC lockstep protocol (`quinn`): clients send logical move actions; server broadcasts entity-event delta streams back via AOI-filtered subscription
- Godot 4.5 + gdext workspace layout: `client-gdext/` Rust crate + `client/godot-project/` in the monorepo; `shared-types` shared across server and client
- Macro view: all 45,118 Eryndor cells rendered as biome-colored polygons with SVG parchment borders; player tokens as faction-colored circles; pan + zoom camera; cell hover info panel
- Home cell binding (LIFE-08): bind to any burg, 30-second grace window on disconnect, spawn at Home on reconnect
- Multi-arch CI: byte-identical replay verified on x86 and ARM runners

**Hard stops (not this phase):**
- RegionManifest streaming / floating origin (P3)
- Tactical combat, heraldry shader, Legion desfragmentation (P4)
- Fief construction, logistics economy (P5)
- Feudal contracts, Home Anchoring offline AI roles, invulnerability (P6)
- ECW multi-worker cluster scale (P7)

</domain>

<decisions>
## Implementation Decisions

### Lockstep Wire Protocol (INFRA-06)

- **D-01: Move-only action set for P2.** Clients send a single logical action type: `MoveToken(entity_id, from_cell_id, to_cell_id)`. Attack and ritual action types are declared in the frame schema (typed enum) but not wired to game logic in P2. This validates the quinn framing and AOI filtering without implementing combat.

- **D-02: Server → client: entity-event delta stream.** Server emits discrete events per tick: `EntityMoved { id, from_cell, to_cell }`, `EntitySpawned { id, cell, owner_faction }`, `EntityDespawned { id }`. Clients reconstruct their view from the stream. No continuous position broadcast, no full ECS snapshot. Aligns with "no continuous position replication" constraint.

- **D-03: AOI subscription: fixed radius per player, N determined by planner.** Each connected client subscribes to events from cells within a fixed N-cell radius of their token's current cell. The flat-grid AOI hash from P1 provides O(1) subscription updates when the token moves. Exact N is Claude's discretion — researcher/planner to tune based on Eryndor cell density; start conservative (e.g. 5 cells). Global broadcast explicitly rejected.

- **D-04: Serialization format: Claude's discretion.** `bincode` is the ROADMAP stack recommendation (zero-copy where possible). Researcher/planner confirms current stable API for `quinn` + `bincode` integration.

### Client Workspace Structure (CLIENT-01)

- **D-05: Monorepo subdirectory layout.** Godot client lives inside the existing Cargo workspace alongside `server-sim/` and `shared-types/`. Layout:
  ```
  Cargo.toml              (workspace root — add client-gdext as member)
  shared-types/           (existing — EntityId, wire protocol types)
  server-sim/             (existing — ECS server)
  client-gdext/           (NEW — gdext Rust crate, compiled as .dll/.so)
  client/godot-project/   (NEW — Godot 4.5 project files: scenes, scripts, project.godot)
  ```

- **D-06: `client-gdext/` added to the Cargo workspace.** `client-gdext` depends on `shared-types` as a workspace path dependency. `EntityId`, `ActionFrame`, and tick framing structs are defined once in `shared-types` and imported on both server and client. No type duplication in GDScript.

- **D-07: Godot project tracked in git.** `client/godot-project/` committed to the monorepo. The `.godot/` import cache directory excluded via `.gdignore`. One `git clone` gets everything.

- **D-08: gdext crate is a `cdylib`.** `client-gdext/Cargo.toml` declares `[lib] crate-type = ["cdylib"]`. The compiled library is placed in `client/godot-project/` so Godot's `.gdextension` config can find it. Researcher to confirm gdext 0.5 build setup and `.gdextension` manifest format.

### Macro View Visual Style (CLIENT-02, CLIENT-09)

- **D-09: Player tokens are GPU-instanced colored circles, color = faction.** Rendered via Godot's `MultiMeshInstance2D` for efficient batch rendering. No icon, no texture, no unit-type graphic in P2. This is the "minimalist chit" aesthetic — enforces anti-scope-creep and keeps GPU load predictable.

- **D-10: Map background: flat biome-colored polygon fill + SVG parchment borders.** Each Voronoi cell polygon is filled with its biome color (plains = #d4c08a tan, forest = #4a6741 dark green, mountain = #8a8a8a gray, etc. — researcher to extract the Azgaar biome palette). SVG faction borders rendered on top as the "parchment-style" layer. No heightmap gradient for P2.

- **D-11: Full Eryndor map (45,118 cells) rendered from start.** No subset region. The full map loads on client connect. P3 will add RegionManifest streaming; P2 establishes the baseline rendering with a static full-world load. Researcher to confirm the Godot approach for rendering 45k polygons efficiently (polygon2D batch vs shader mesh).

- **D-12: Camera: pan + zoom, free-floating.** Mouse drag pans, scroll wheel zooms. No "follow my token" mode. This is a strategy Macro view — player navigates manually. Camera min/max zoom bounds: Claude's discretion (fit full world at min zoom; individual cell legible at max zoom).

- **D-13: HUD: connection status + player list + cell hover tooltip.** Three elements:
  1. Connection status indicator (top corner — connected/reconnecting/disconnected)
  2. Player list (small panel — who's online, their faction color)
  3. Cell hover tooltip: cell Azgaar name, current owner faction name, biome type
  No game action UI in P2. This is an infrastructure bootstrap.

### Home Anchoring Transit Design (LIFE-08)

- **D-14: Bind to any of the 668 Eryndor burg entities.** In P2, a character binds their Home to any burg they are currently located in. No rental cost, no ownership check, no restriction on which burg. Full rental/ownership/cost model defers to P5 fief economy. Rebind is allowed (player can move Home freely in P2 to test the mechanic).

- **D-15: 30-second grace window on disconnect, then inert NPC state.** On client disconnect: character remains player-controlled for 30 seconds (grace window for accidental disconnect). After 30 seconds, the character entity transitions to an inert NPC state (`is_offline: bool` component flip) at its current position. It does NOT move during the offline period in P2. Full offline AI roles (shopkeeper, garrison, etc.) are P6.

- **D-16: On reconnect, character spawns at their bound Home cell.** The server teleports the character entity to their Home burg cell on reconnect. This implements the core LIFE-08 semantic: Home is the canonical safe return point. NLR amnesia and the invulnerability window are P6.

- **D-17: Exploit prevention for the disconnect bound (PITFALLS #10).** The 30-second grace window is NOT cancelable by the player — they cannot force an immediate teleport-to-Home by reconnecting. The bind transition must be atomic server-side: position is only updated to Home AFTER the full 30-second window expires and the character is already in offline NPC state. This prevents the "disconnect to escape combat" exploit.

### Replay (OPS-03)

- **D-18: Replay format: input frames only (client actions log).** The server records a timestamped log of every client action frame received, in arrival order. Replay runs the deterministic server simulation forward from initial world state using the recorded frames. The final tick hash (FNV-1a `world_hash()` from P1) is the byte-identical verification artifact. Researcher to propose replay file format (bincode frames in a binary file vs serde_json for debuggability).

- **D-19: Multi-arch CI: Claude's discretion on runner setup.** The byte-identical constraint requires x86 and ARM runners to produce the same `world_hash()` after replaying the same frame log. Researcher to propose the CI matrix (GitHub Actions `runs-on: ubuntu-latest` vs `runs-on: ubuntu-latest` with `--target aarch64-unknown-linux-gnu` cross-compile, or actual ARM hardware runners). This is a significant infra decision — researcher to confirm what's feasible for a solo project.

### Claude's Discretion

- **Exact tick rate for the lockstep protocol** — ROADMAP says "100-250ms per tick at strategic scale." Researcher/planner to propose for P2 (1 tick/second for bootstrap simplicity? 20 Hz from the existing server tick? Something in between?).
- **quinn QUIC stream topology** — How many QUIC streams per connection (1 bidirectional? unidirectional send + receive?). Researcher to check `quinn` 0.11 API.
- **gdext version pinning strategy** — gdext 0.5 is recent. Researcher to determine whether to pin exact patch version (like `flecs_ecs = "=0.2.2"`) or use minor range `"0.5"`.
- **Godot cell polygon rendering approach** — 45k polygons is non-trivial. Researcher to choose between: `Polygon2D` nodes (per-cell), a single mesh with per-face materials, or a shader-driven approach. GPU budget matters here.
- **AOI radius N** — Start conservative; planner to propose based on Eryndor average cell diameter.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Stack + Architecture (from Phase 1)
- `.planning/research/STACK.md` — Full crate selection rationale. For P2: `quinn 0.11+`, `bincode 2`, `gdext 0.5`, `crossbeam-queue`, `crossfire`. QUIC transport vs alternatives section is critical.
- `.planning/research/ARCHITECTURE.md` — ECW topology design, persistence tiers, spatial partitioning. For P2: Section on lockstep networking and Section on client architecture.

### Pitfalls relevant to P2
- `.planning/research/PITFALLS.md` — P2-critical pitfalls:
  - **#3** (determinism drift on multi-arch) — the byte-identical replay CI gate
  - **#10** (Home Anchor exploit surface — disconnect/reconnect abuse) — D-17 explicitly addresses this
  - **#27** (Godot 4 MMO maturity gaps — 10k+ animated 2D tokens ceiling) — P2 should stress-test token count early

### Research synthesis
- `.planning/research/SUMMARY.md`
  - §5.1 — Determinism as whole-stack constraint (P1→forever; multi-arch gate lands in P2)
  - §5.2 — Two-phase entity handoff prerequisites (EntityId tokens designed in P1, used by gateway routing in P2)
  - §5.4 — Home Anchoring as retention moat and exploit surface
  - §6.2 — P1–P2 vertical slice target (solo-feasibility framing)
  - §6.3 — P2 research flag: "Custom Rust networking via gdext — do NOT rely on Godot HighLevelMultiplayer"

### Project-level
- `.planning/PROJECT.md` — Core Value, Active Requirements (client + networking section), Key Decisions table (Godot 4.5 + gdext decision row)
- `.planning/REQUIREMENTS.md` — P2 requirements: INFRA-06, CLIENT-01, CLIENT-02, CLIENT-09, LIFE-08, OPS-03
- `.planning/ROADMAP.md` — Phase 2 goal, success criteria 1–5, Notes section (networking, Home Anchoring exploit design, pitfall focus)

### Phase 1 context (locked decisions that P2 must respect)
- `.planning/phases/01-ecs-core-determinism-discipline/01-CONTEXT.md`
  - D-04: SVG is client-only — server never parses SVG
  - D-07: Determinism discipline (`#![deny(clippy::float_arithmetic)]`, BTreeMap, rand_chacha)
  - D-08: Spatial stack roles (R-Tree / flat-grid AoI / k-d tree)
  - D-09: EntityId token `[shard:u16][gen:u16][seq:u32]` — frozen, used by gateway routing in P2

### Existing codebase
- `server-sim/Cargo.toml` — Current dependency list (no `quinn` or `gdext` yet; must be added)
- `server-sim/src/sim/tick.rs` — Existing 20 Hz tick loop; P2 networking layer hooks in here
- `server-sim/src/spatial/flat_grid.rs` — Flat-grid AoI hash; P2 AOI subscription uses this directly
- `shared-types/` — EntityId, world primitives; P2 wire types (`ActionFrame`, event enums) are added here

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `server-sim/src/spatial/flat_grid.rs` — Flat-grid AoI hash is already implemented and tested in P1. P2 AOI subscription builds directly on this without modification.
- `server-sim/src/sim/tick.rs` — 20 Hz tick loop with deterministic scheduling. The quinn network ingress queue feeds into this loop. The `world_hash()` FNV-1a function from this file is the replay verification artifact.
- `shared-types/` — EntityId token schema and world primitives are defined here. `ActionFrame`, event enums, and wire protocol types must be added to this crate so client-gdext can import them.
- `server-sim/src/sim/determinism.rs` — Determinism utilities (BTreeMap discipline, FNV-1a hasher). Replay must use these.

### Established Patterns
- **`crossbeam-queue::ArrayQueue` for per-worker ingress queue** — Already in server-sim's Cargo.toml. P2 network ingress feeds a bounded MPSC queue per the established pattern.
- **`rand_chacha` seeded RNG** — All randomness in P2 (if any, e.g. initial player placement) must use this, not `thread_rng`.
- **`#![deny(clippy::float_arithmetic)]` crate-wide** — No f32/f64 in any hot path. Wire protocol types that carry positions must use `CellId` (integer), not coordinates.
- **Exact crate pinning for unstable dependencies** — `flecs_ecs = "=0.2.2"` pattern. Apply same strategy to `gdext` if gdext 0.5 is alpha/unstable.
- **`tokio` runtime already running** — The server already has a full tokio runtime. quinn is a tokio-native async library; no new runtime needed.

### Integration Points
- **quinn → tick loop**: QUIC connection handler (tokio task) receives frames → validates → enqueues to `crossbeam-queue::ArrayQueue` → tick loop dequeues at the start of each tick
- **tick loop → AOI filter → quinn egress**: After each tick, server computes which events occurred, runs each connected client's AOI subscription through the flat-grid hash, and sends only the relevant events via the client's QUIC stream
- **`shared-types` → `client-gdext`**: `client-gdext` is a workspace member that imports `shared-types` as a path dependency; `#[derive(GodotClass)]` wraps the Rust types for GDScript use where needed
- **Replay recorder**: A lightweight struct wraps the quinn ingress path and writes frames to a binary file; the player runs the same frames through the deterministic tick loop to verify world_hash

</code_context>

<specifics>
## Specific Ideas

- **"No continuous position replication"** — explicit architectural constraint. The wire protocol MUST NOT carry absolute coordinates for entity positions. Entities move by cell-to-cell events only. The server is authoritative on which cell an entity occupies.
- **Minimalist token aesthetic means colored circles for P2** — not sprites, not icons. This is a deliberate scope guardrail. Visual progression (heraldry, normal maps, unit type icons) is P4/P6.
- **45k cells from the start** — the user explicitly wants the full Eryndor map visible in P2, not a subset region. The planner should design the cell rendering to handle this load without the P3 streaming infrastructure.
- **Cell hover tooltip validates data quality** — the hover panel (D-13) showing Azgaar cell name + owner + biome is a pragmatic debugging tool: it verifies the import pipeline data is correctly threaded from server-sim through to the client at the UI level.
- **Home Anchor exploit prevention is a first-class design constraint** (D-17) — the 30-second window cannot be user-cancelable. The server must enforce atomic transition: offline NPC state first, then Home teleport on reconnect. Not: reconnect-before-window-expires → still at current position → exploit.

</specifics>

<deferred>
## Deferred Ideas

- **Replay file format choice (bincode vs serde_json)** — Mentioned in D-18. Claude's discretion. Researcher to propose based on debuggability vs size tradeoff.
- **Cell hover: population count display** — Showing burg population in the tooltip would be useful for testing the Azgaar import data, but it's an extra UI detail. Planner can include it if trivial; not required.
- **"Center on my token" camera button** — Not selected for P2. Can be added trivially if the planner finds it natural, but not required.
- **Prometheus metrics exporter** — Deferred in P1 (D-11); still deferred in P2. `tracing` + `tokio-console` sufficient for solo development.
- **gdext auto-generated GDScript bindings** — Rejected in favor of shared-types import. Not worth the tooling overhead for P2.
- **Async campaign queues (OPS-04)** — P6 per roadmap. Mentioned in STATE.md todos; confirmed not P2 scope.

</deferred>

---

*Phase: 02-network-lockstep-client-bootstrap*
*Context gathered: 2026-05-28*
