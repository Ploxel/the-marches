# Phase 2: Network + Lockstep + Client Bootstrap - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-28
**Phase:** 02-network-lockstep-client-bootstrap
**Areas discussed:** Lockstep Frame Design, Client Workspace Structure, Macro View Visual Style, Home Cell Bind Mechanics

---

## Lockstep Frame Design

### Q: What logical actions does a P2 tick frame carry (client → server)?

| Option | Description | Selected |
|--------|-------------|----------|
| Move only | P2 bootstrap proves the protocol with a single 'move token to cell X' action. Attack, ritual, etc. are typed but not wired to game logic yet. | ✓ |
| Move + 2-player interaction | Add a basic 'interact with token at cell X' action (handshake / salute placeholder). | |
| Full P2 action set now | Wire all actions the lockstep will ever carry in P2 — move, attack declaration, Home Anchor bind, chat ping. | |

**User's choice:** Move only (Recommended)

---

### Q: How should the server broadcast authoritative state back to clients?

| Option | Description | Selected |
|--------|-------------|----------|
| Entity-event delta stream | Server emits discrete events: EntityMoved, EntitySpawned, EntityDespawned. Client reconstructs view from events. | ✓ |
| Full ECS component snapshot per tick | Server serializes relevant ECS components every tick and diffs against previous snapshot. | |
| Raw tick replay frame | Server re-broadcasts exact input frame; each client runs the same deterministic simulation. | |

**User's choice:** Entity-event delta stream (Recommended)

---

### Q: AOI subscription radius for P2?

| Option | Description | Selected |
|--------|-------------|----------|
| Fixed radius per player | Each client subscribes to events in a fixed N-cell radius. Simple, deterministic, predictable bandwidth. | ✓ |
| Player-configurable viewport | Client subscribes to whatever cells are currently visible in camera viewport. | |
| Global broadcast for P2 | Skip AoI filtering — broadcast all events to all clients. Defer filtering to P3. | |

**User's choice:** Fixed radius per player (Recommended)

---

## Client Workspace Structure

### Q: Where does the Godot client project live?

| Option | Description | Selected |
|--------|-------------|----------|
| Monorepo subdirectory | client/ lives alongside server-sim/ in the Cargo workspace. client-gdext/ Rust crate + client/godot-project/. | ✓ |
| Separate git repo | Godot client is its own repository. Pulls shared-types as a published crate or git submodule. | |
| Godot project at root with Rust inside | Project root is a Godot project; Rust gdext extension sits in a rust/ subdirectory. | |

**User's choice:** Monorepo subdirectory (Recommended)

---

### Q: How do shared types cross from server Rust to the Godot client?

| Option | Description | Selected |
|--------|-------------|----------|
| shared-types crate imported by client-gdext | client-gdext/ adds shared-types as a workspace dependency. Types defined once, used on both server and client. | ✓ |
| Duplicate type definitions in GDScript | Re-declare wire protocol types in GDScript. | |
| Auto-generate GDScript bindings from Rust types | Use build.rs or macro to emit GDScript type stubs. | |

**User's choice:** shared-types crate imported by client-gdext (Recommended)

---

### Q: Should client-gdext be added to the existing Cargo workspace?

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — add client-gdext to the workspace | Third workspace member. cargo build from root compiles everything. | ✓ |
| No — separate Cargo workspace for the client | client/ has its own Cargo.toml workspace. Path dependency bridges them. | |

**User's choice:** Yes — add client-gdext to the workspace (Recommended)

---

### Q: Should the Godot project directory be tracked in git?

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — all in one repo | client/godot-project/ committed to monorepo. One git clone gets everything. | ✓ |
| Yes, but with .gdignore for generated files | Same as above but add .gdignore for the .godot/ import cache. | |

**User's choice:** Yes — all in one repo (Recommended)
**Notes:** .gdignore for the .godot/ import cache is best practice regardless — planner should include it.

---

## Macro View Visual Style

### Q: What do player tokens look like in the Macro view?

| Option | Description | Selected |
|--------|-------------|----------|
| Colored circles with faction color | Simple filled circle, color = faction. GPU-instanced via MultiMeshInstance2D. | ✓ |
| Small colored squares (wargame chit style) | Rectangular counter like a physical wargame. Can hold unit type abbreviation. | |
| You decide | Leave visual token design to Claude's discretion. | |

**User's choice:** Colored circles with faction color (Recommended)

---

### Q: What does the Voronoi cell map background look like?

| Option | Description | Selected |
|--------|-------------|----------|
| Flat fill per cell (biome color) + SVG borders | Each cell filled with biome color; SVG parchment-style faction borders on top. | ✓ |
| Parchment texture + SVG borders only | Single parchment texture covers the whole map; only SVG faction lines drawn. Biome data not shown in P2. | |
| Heightmap gradient as background | Heightmap PNG displayed as grayscale elevation gradient behind SVG borders. | |

**User's choice:** Flat fill per cell (biome color) + SVG borders (Recommended)

---

### Q: How many Voronoi cells rendered in P2?

| Option | Description | Selected |
|--------|-------------|----------|
| All 45,118 Eryndor cells, full map | Render the complete Eryndor Voronoi map from the start. Camera can pan and zoom across the whole thing. | ✓ |
| Subset region (e.g. 1,000 cells) | Render only a bounded region for P2 bootstrap. Full world deferred to P3. | |
| You decide | Leave rendering scope to Claude. | |

**User's choice:** All 45,118 Eryndor cells, full map (Recommended)

---

### Q: Camera controls?

| Option | Description | Selected |
|--------|-------------|----------|
| Pan + zoom, no follow | Mouse drag to pan, scroll wheel to zoom. Camera free-floating. | ✓ |
| Pan + zoom + 'center on my token' button | Same plus a button that snaps camera to player's token. | |
| You decide | Leave camera UX to Claude's discretion. | |

**User's choice:** Pan + zoom, no follow (Recommended)

---

### Q: HUD / UI chrome?

| Option | Description | Selected |
|--------|-------------|----------|
| Minimal — connection status + player list only | Just enough to see who's connected and that the server link is live. | |
| Basic info panel — cell name + owner on hover | Hovering a cell shows tooltip with Azgaar cell name, owner faction, biome. | ✓ |
| You decide | Leave HUD scope to Claude's discretion. | |

**User's choice:** Basic info panel — cell name + owner on hover

---

## Home Cell Bind Mechanics

### Q: Which cells can a character bind their Home to?

| Option | Description | Selected |
|--------|-------------|----------|
| Any burg cell with a population entity | Bind to any of the 668 Eryndor burg entities. No cost, no ownership check in P2. | ✓ |
| Starting burg only — one per character, permanent | Each new character is assigned a random home burg at creation. Cannot be changed. | |
| Open cell — any Voronoi cell, not just burgs | Character can plant their Home anywhere on the map (including wilderness). | |

**User's choice:** Any burg cell with a population entity (Recommended)

---

### Q: Slow-disconnect bound design?

| Option | Description | Selected |
|--------|-------------|----------|
| 30-second grace window, then NPC state | Character stays player-controlled for 30s, then transitions to inert NPC at current position. | ✓ |
| Immediate transition to Home cell on disconnect | Character instantly teleported to Home cell as inert NPC. No grace window. | |
| You decide — design to prevent PITFALLS #10 | Leave exact window and mechanic to Claude, constrained to prevent disconnect-to-escape exploit. | |

**User's choice:** 30-second grace window, then NPC state (Recommended)

---

### Q: Where does the character spawn on reconnect?

| Option | Description | Selected |
|--------|-------------|----------|
| At the Home cell | Reconnecting character spawns at their Home burg cell regardless of where they disconnected. | ✓ |
| At the last known position before disconnect | Character spawns exactly where they were when they disconnected. | |
| You decide | Leave spawn-on-reconnect logic to Claude's discretion. | |

**User's choice:** At the Home cell (Recommended)

---

## Claude's Discretion

- **Serialization format** — `bincode` recommended by ROADMAP stack; researcher to confirm API
- **Exact tick rate for lockstep protocol** — 20 Hz (existing server rate) vs lower frequency; researcher/planner to propose
- **quinn QUIC stream topology** — unidirectional vs bidirectional streams
- **gdext version pinning strategy** — exact patch pin vs minor range
- **AOI radius N** — start conservative; planner to propose based on Eryndor cell density
- **Godot polygon rendering approach for 45k cells** — Polygon2D nodes vs mesh vs shader
- **Replay file format** — bincode frames vs serde_json for debuggability
- **Multi-arch CI runner setup** — GitHub Actions matrix options for x86 + ARM

## Deferred Ideas

- **"Center on my token" camera button** — Mentioned; not selected for P2. Trivially added if planner finds it natural.
- **Cell hover: population count** — Useful for debugging import data; not required in P2.
- **Prometheus metrics exporter** — Deferred from P1; still deferred in P2.
- **Replay OPS-03 details** — Discussed briefly; format and CI approach left to researcher/planner (D-18, D-19 in CONTEXT.md).
