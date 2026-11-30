# The Marches

## What This Is

The Marches is a massively-multiplayer interactive world simulator — a low-fantasy feudal medieval strategy/sim hybrid that fuses Crusader Kings 3 (dynastic politics, vassalage, feudal contracts), Age of Empires (grid-based fief construction, micro-villager management), Foxhole (persistent war front, real streaming logistics economy), and Mount & Blade (organic recruitment, veteran progression). The world is a single ~13,000 km open landmass built on an adaptive irregular-polygon (Voronoi) grid, with a hierarchical zoom that transitions from a top-down Macro management view (minimalist 2D token/chit aesthetic, shader-driven heraldry) into a 1:1 Micro physical simulation when the camera focuses on a tactical cell — at which point physical colliders, terrain meshes, and (optionally) lightweight 3D structures stream in by RegionManifest request, with floating origin keeping precision intact. The server hosts millions of active entities across a distributed ECW cluster that groups cells by information density rather than geometric shape. Offline characters remain present in the world as AI-driven NPCs (shopkeepers, garrison commanders, quest-givers, mercenaries) protected by a "Home Anchoring" invulnerability mechanic — sustaining a 24/7 living world for an adult audience without the demand of always-on presence.

## Core Value

**A persistent feudal world that simulates millions of entities believably, where every fief, contract, and battle has weight because it persists — and where being offline doesn't mean being absent.**

If everything else fails, this must work: the simulation must scale, persistence must hold, and a player who logs off must find their world still meaningful when they return.

## Current Milestone: v2.0 Browser Sandbox (Grid Pivot)

**Goal:** Validate The Marches' gameplay pillars fast and cheaply in a 100%-browser, client-side TS/JS prototype on a square/hex tile grid, before committing further to the heavyweight Rust/ECW/Godot production architecture.

**Why:** Studying Crownage (crownage.io) — a browser strategy game on real-geography tile maps — showed that a lightweight single-page prototype makes rapid design iteration possible in a way the current Rust+Godot+Voronoi stack does not (months per vertical slice, per STATE.md velocity). The v1.0 architecture (Phases 1–3.3, Rust `server-sim` + Godot/gdext client + Voronoi topology) is **paused, not discarded** — it stays on disk and may be resumed if/when the design validated here warrants the production rebuild.

**Target features (first slice):**
- Grid-based world (square/hex tiles) replacing Voronoi for this milestone only
- One playable realm + AI realms: population growth, basic gold economy, territory expansion
- Aggregate front-based combat (no unit micro) — Crownage-equivalent baseline
- Architecture skeleton that can take on later layers: vassalage/contracts, Foxhole-style logistics, M&B recruitment/veterancy, RimWorld priority matrix, asymmetric roles, Home Anchoring, heraldry, PK/CK mortality, low-fantasy magic, influence-map borders — added incrementally, each validated by play-testing before the next layer lands.

**Scope note:** millions-of-entities scale, ECW clustering, and lockstep determinism are explicitly deferred — this milestone is about design validation at small scale (single browser tab, one human player vs AI), not production scale.

## Requirements

### Validated

<!-- Shipped and confirmed valuable. -->

**Phase 1 — ECS Core + Determinism Discipline:**

- ✓ Rust ECS server core (`flecs_ecs` 0.2.2) — Phase 1. Headless world boots, 35 component types registered, 20 Hz tick loop confirmed stable.
- ✓ Azgaar import pipeline (JSON + GeoJSON + heightmap PNG) — Phase 1. Parses 53 MB JSON + 58 MB PNG (15360×7656), seeds 45,118 cells + 668 burgs + 21 states + 866 rivers.
- ✓ R-Tree + flat-grid AoI hash + k-d tree spatial stack — Phase 1. All three layers ship as complementary indices; all spatial tests pass against brute-force reference.
- ✓ D&D stat sheets (STR/DEX/CON/INT/WIS/CHA) + ADD→MUL→EXP modifier pipeline — Phase 1. Fixed-point (`I16F16`) throughout; no f32/f64 in stat math.
- ✓ Markovian per-culture name generator — Phase 1. 13 corpora, 14 cultures, bigram chain, ChaCha8Rng, UUID-decoupled identity. 10k unique names achievable within 50k-attempt budget.
- ✓ Deterministic simulation kernel — Phase 1. FNV-1a `world_hash()` over BTreeMap-sorted state; SC-3 confirmed: `0x5c05bc9f37185198` after 10,000 ticks (two independent runs).
- ✓ Observability (tracing + tokio-console behind `TOKIO_CONSOLE` env var) — Phase 1. `archetype_count` emitted every tick; migration-storm guard active.

### Active

<!-- Current scope (v2.0 Browser Sandbox). Building toward these. Detailed REQ-IDs live in REQUIREMENTS.md. -->

See "Current Milestone: v2.0 Browser Sandbox (Grid Pivot)" above for the target-features summary; `.planning/REQUIREMENTS.md` holds the scoped, REQ-ID-tagged breakdown for this milestone.

### Paused (v1.0 architecture — Rust/Godot/Voronoi)

<!-- Not invalidated, not currently being built. Resume candidate if v2.0 prototype validates the design and warrants the production rebuild. -->

**Foundational technical capability:**

- [ ] Rust ECS server core with SoA memory layout and archetype-based storage (no GC) — `flecs_ecs` recommended over `bevy_ecs` for headless cluster sim and first-class relationships
- [ ] Azgaar Fantasy Map Generator import pipeline: JSON (entities/factions) + heightmap PNG (terrain) + GeoJSON (cells/rivers) + SVG (borders) — using existing "Eryndor" exports as test data
- [ ] Adaptive irregular-polygon (Voronoi) world topology — NOT a rigid hex/square grid. Each cell carries dual state: Macro metadata (ID, owner, resource, value) + Micro 1:1 geometry/colliders/active entities
- [ ] Dynamic Voronoi mutability — borders can be redrawn by player action (conquest, settlement) without breaking the spatial index
- [ ] R-Tree spatial indexing layer for fast geospatial queries over irregular cells, layered alongside flecs archetype queries and flat-grid AoI hash where appropriate
- [ ] PostgreSQL (cold state) + Redis (hot state) persistence with distributed locks (`sqlx` 0.8 + `fred` 10.x recommended by stack research)
- [ ] Deterministic lockstep network protocol with lockless SPMC queues — `quinn` QUIC + custom framing; fixed-point math (`fixed` crate) on hot paths to avoid f32/f64 drift across CPUs
- [ ] ECW (Entity-Component-Worker) distributed cluster topology — workers group cells by information-density and centroid spatial-hash, not by geometric shape. Custom on `tokio` + `ractor` (no off-the-shelf framework matches the topology)
- [ ] Cross-region pub/sub state handover so units and players cross worker/region boundaries without visible stitching
- [ ] 13,000 km world-scale precision: floating-origin implementation to eliminate f32 jitter in the 1:1 micro view

**Client & rendering:**

- [ ] Godot 4.5 with `gdext` Rust bindings recommended (native 2D pipeline, native normal maps, native SVG rasterization)
- [ ] Top-down 2D minimalist token/chit aesthetic at Macro zoom — RimWorld-meets-wargame
- [ ] Shader-stamped dynamic heraldry on NPC tokens (grayscale mask + RGB enamels)
- [ ] 2D normal maps for dynamic torch/fire/lighting on flat sprites
- [ ] Postprocess VFX shaders (Perlin-noise weather, magic distortion, bloom)
- [ ] Hierarchical zoom system: Macro view (2D tokens/chits on Voronoi cell map) ↔ Micro 1:1 view (physical sim with terrain mesh, colliders, optional lightweight 3D structures instantiated only on camera-frustum intersect)
- [ ] Zoom-triggered Legion desfragmentation: macro-scale "Legion" sprite dissolves into individual soldier entities on the Micro tactical sub-map
- [ ] Async region streaming via `RegionManifest` request — no full-world load on zoom; physical assets instantiate on-demand
- [ ] Camera-vector pre-fetching — predict next visible regions from camera motion to eliminate pop-in on zoom transitions

**Gameplay systems:**

- [ ] Fief construction layer (Age of Empires-style grid placement of buildings)
- [ ] Streaming logistics economy (Foxhole-style — no instant resource conversion; physical carts)
- [ ] RimWorld-style priority matrix for NPC peasant task automation (Agriculture/Construction/Transport/etc.)
- [ ] Mount & Blade-style organic troop recruitment + veteran progression
- [ ] Hybrid combat system: macro abstract numeric resolution → micro tactical sub-map with tick-based initiative and blind tactical resource allocation
- [ ] Influence-map territorial sovereignty (radial decay from castles/towers/armies, net allied-vs-enemy at each cell)
- [ ] D&D/Pathfinder-style character stat sheets (STR/DEX/CON/INT/WIS/CHA) as SoA components
- [ ] Data-driven modifier system (ADD/MUL/EXP) for stat alterations
- [ ] 3-trait personality system → 7-axis behavioral matrix (CK3-inspired)
- [ ] Markovian per-culture name generator (Nordic/Celtic/Germanic phonetic dictionaries)
- [ ] UUID-decoupled identity (visible name vs network ID — no name collisions)
- [ ] Heraldry-as-nobility-privilege: commoners gray, knight-rank unlocks dynastic surname + heraldry designer
- [ ] Asymmetric mortality: PK (tactical incapacitation + Home Anchor respawn + NLR amnesia) vs CK (permanent death, dynastic reincarnation via heir)
- [ ] Status-multiplier life-pool decay to force noble dynastic rotation
- [ ] Vassalage feudal contracts: troop levies, taxes, council rights, religion protection, mint rights, tyranny meter
- [ ] Low-fantasy ritual magic system: Soul Corruption cost, real sacrifices, Backlash on interruption (no combat fireballs — utility/weather/structural only)
- [ ] Home Anchoring async offline play: invulnerability + AI-driven offline roles (shopkeeper, garrison commander, quest-giver, mercenary)
- [ ] Asymmetric non-lord roles: Adventurers/Mercenaries (renown), Artisans/Traders (workshop rentals), Soldiers of the Line (sworn service)
- [ ] DM/GM mode: resource-gated "Destiny Points" for elected community moderators — quest injection, environmental events, NPC horde coordination

### Out of Scope

<!-- Explicit boundaries. Includes reasoning to prevent re-adding. -->

- **Hyperrealistic 3D rendering** — Macro view is always 2D minimalist tokens. The Micro 1:1 view MAY use lightweight 3D structures (player-built castles, units close-up) but only when the camera frustum intersects a specific cell, never world-wide. No hyperrealistic polygon counts.
- **Rigid hex/square world grid** — World topology is irregular adaptive Voronoi polygons. Hexagons rejected: they don't follow biome/river/coastline geometry and create unnatural borders.
- **Real-time chat / voice** — Out of phase 1-6 scope. Chat bubbles + regional text only.
- **Mobile clients** — Desktop-first. Mobile may revisit post-launch.
- **OOP class hierarchies on the server** — Explicitly forbidden. ECS + SoA + Rust borrow checker is the only viable path for millions-of-entities scale.
- **Continuous position replication** — Forbidden. Deterministic lockstep only — transmits logical actions, not absolute coordinates.
- **High-fantasy combat magic (fireballs, lightning bolts)** — Magic is ritualistic, slow, costly. No mages on the battlefield.
- **Instant resource conversion** — Foxhole-style streaming economy mandatory. No magic instant unit production.
- **Free-form heraldry for commoners** — Heraldry is a knighthood privilege.
- **Unconstrained PvP for offline players** — Home Anchoring + invulnerability is non-negotiable. Anti-griefing is core to retention.
- **Single-server scaling without ECW workers** — Cannot host millions of entities on a single node. Distributed worker cluster mandatory.
- **Static zone-boundary servers** — Seamless dynamic Voronoi partitioning required to prevent edge-overload at faction borders.

## Context

**Project provenance:** Conceptual design document authored in Spanish ("Diseño de MMO Estratégico Masivo.docx"), translated/extracted to English at `.planning/reference/design.md`. All future artifacts in English for token efficiency.

**Existing assets:**

- `Logo/LOGOTEXT.png`, `Logo/LOGONOTEXT.png` — branding ready
- `Mapa/Eryndor 2026-05-27-16-30.map` — Azgaar source file (editable in-tool)
- `Mapa/Eryndor 2026-05-27-16-31.png` — heightmap PNG export
- `Mapa/Eryndor Cells 2026-05-27-16-31.geojson` — cells geojson
- `Mapa/Eryndor Full 2026-05-28-07-06.json` — full world JSON (re-exported 2026-05-28; this is the canonical import source)
- `Mapa/Eryndor Rivers 2026-05-27-16-31.geojson` — rivers geojson
- `.planning/reference/design.md` — full design doc (13 sections, 372 lines)
- `.planning/reference/Diseño de MMO Estratégico Masivo.docx` — original Spanish source

**Map pipeline math:** Azgaar burg coordinates normalize to deterministic [0,1] space via `x_rel = x_burg / graphWidth`, `y_rel = y_burg / graphHeight` — letting the server ingest the JSON on first boot and instantiate ECS entities (castles, NPC garrisons, exploitable resources, political borders). The normalized [0,1] space then maps onto the 13,000 km world for the Micro 1:1 view via floating-origin transforms.

**Scalar 1:1 World architecture (executive summary):**

- **Scale:** 13,000 km open landmass — single seamless world.
- **Topology:** Adaptive irregular polygons (Voronoi) inherited directly from Azgaar cells. R-Tree indexing over cell centroids for fast geospatial queries.
- **Dual cell state:** Macro (metadata: ID, owner, resource, value) | Micro (1:1 physical: geometry, colliders, active entities, optional 3D structures).
- **Server clustering:** Workers group cells by information-density and centroid spatial-hashing — load follows where activity lives, not where the grid drew boundaries. Cross-cluster handover via pub/sub.
- **Zoom logic:** Macro view loads from cell metadata only. Zoom-in fires a `RegionManifest` request → server streams the manifest of physical assets needed → client instantiates on frustum intersect. Floating origin keeps f32 precision intact at 1:1. Camera-vector pre-fetching prevents pop-in.
- **Open design questions for the team** (flagged in research/SUMMARY.md for the roadmapper):
  - How are mutable Voronoi borders (player conquest, settlement) reconciled with the spatial index without rebuilding it every tick? (Answer hypothesis: differential updates + R-Tree re-balance threshold.)
  - What's the macro↔micro transition latency budget before tactical combat desyncs? (Hypothesis: <100 ms physical asset bake target.)
  - Pre-fetching strategy: camera velocity vector + lookahead window, or pattern-based prediction?

**Audience:** Adult strategy/simulation players who appreciate async play — Foxhole, EVE Online, Crusader Kings 3, Mount & Blade veterans. Low APM tolerance; depth over reflexes.

**Inspirations:** Crusader Kings 3, Age of Empires, Foxhole, Mount & Blade, RimWorld, Godherja (low-fantasy magic tone), Dwarf Fortress (entity simulation density), EVE Online (persistent geopolitics).

## Constraints

> **v2.0 Browser Sandbox override:** the constraints below describe the paused v1.0 production architecture. For the current milestone, they are superseded as follows: tech stack is browser-only TS/JS (PixiJS/Canvas, no Rust server, no Godot client), world topology is a square/hex tile grid (not Voronoi), and the millions-of-entities scale target is deferred. These overrides apply to v2.0 only; they do not retroactively invalidate the v1.0 decisions, which remain the plan for the production rebuild if this milestone validates the design.

- **Tech stack — server**: Rust with reactive microservices, thread-isolated network + physics simulation — chosen for memory safety without GC, borrow-checker-enforced parallelism, zero runtime sync overhead.
- **Tech stack — client**: Godot 4.5 or Unity URP — native shader support and GPU instancing, SVG parser (Godot native curves / Unity Vector Graphics package).
- **Tech stack — persistence**: PostgreSQL (cold accounts/inventories) + Redis (hot live simulation state) + distributed blob storage with locks (transactional world consistency).
- **Tech stack — networking**: Lockstep deterministic protocol with lockless SPMC queues — minimum bandwidth, maximum scale.
- **Map authoring**: Azgaar Fantasy Map Generator is the single source of truth for world geometry, biomes, politics, and culture.
- **Scale target**: Millions of active entities simultaneously simulated server-side. Non-negotiable.
- **World scale**: ~13,000 km single seamless landmass. Floating-origin mandatory to keep f32 precision intact at 1:1 micro view.
- **World topology**: Adaptive Voronoi polygons (mutable by player action). Hex/square grids rejected.
- **Spatial indexing**: R-Tree over cell centroids + flecs archetype queries + flat-grid AoI hash where appropriate (resolve hybrid design in early phases).
- **Style**: All planning and code artifacts in English (token efficiency, broad collaborator pool).
- **Team size**: Solo/small (inferred). Roadmap phases must be sliceable as vertical MVPs where possible; Phase 1 is technical proof-of-concept only — no gameplay promised until ECS + import pipeline + scale benchmark validate the foundation.
- **Performance**: Minimum 50v50 micro-tactical sub-map at fluid framerate on average hardware; 500v500 stress-test target; zero perceptible cache miss penalty at macro scale.
- **Determinism**: Network simulation must be deterministic — lockstep, no float drift in critical paths.
- **Anti-griefing**: Home Anchoring invulnerability is a hard constraint. Adult-audience retention depends on it.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Rust + SoA ECS on the server | Only viable path for millions-of-entities scale; borrow checker enables parallelism without locks | — Pending |
| ECW distributed worker topology | Single-server cannot host scale target; dynamic Voronoi load balancing handles density spikes at faction borders | — Pending |
| Azgaar FMG as world source of truth | Three-layer export (JSON/heightmap PNG/SVG) cleanly separates semantic, physical, aesthetic concerns | — Pending |
| Top-down 2D minimalist token aesthetic | Reduces GPU draw calls, frees CPU for simulation; shader-stamped heraldry adds depth without geometry cost | — Pending |
| Deterministic lockstep networking | Required to sustain millions of entities at acceptable bandwidth; no continuous position replication | — Pending |
| Home Anchoring invulnerability | Non-negotiable for adult-audience retention; offline characters as AI NPCs sustains living world | — Pending |
| Asymmetric mortality (PK ≠ CK) | Tactical defeat is recoverable; permanent death triggers dynastic transition, not account loss | — Pending |
| Heraldry as knighthood privilege | Visual progression signal; prevents commoner-tier visual clutter at macro zoom | — Pending |
| Markovian culture-based name generator | Avoids "XxX_destroyer" anachronisms; UUID decoupling avoids the "name taken" friction | — Pending |
| Coarse-granularity 6-phase roadmap | Matches the design doc's natural progression: ECS core → network → tactics → territory → contracts → massification | — Pending |
| Quality model profile (Opus) | Ambitious distributed-systems architecture warrants deeper research per phase | — Pending |
| All artifacts in English | Token efficiency, broader collaborator/contributor pool | ✓ Good |
| Adaptive Voronoi world topology over hex/square | World inherits Azgaar cells directly; biome/river/coast boundaries respected; politics maps 1:1 to cells | — Pending |
| Dual-state cells (Macro metadata + Micro 1:1 physical) | Allows single server world to render both as a strategic chit map and as a 1:1 physical battlefield without duplicating world geometry | — Pending |
| R-Tree spatial index + flecs queries + flat-grid AoI (hybrid) | Irregular Voronoi cells need fast geospatial lookup; flecs alone is not a spatial index; R-Tree handles centroid queries + range queries efficiently | — Pending |
| RegionManifest async streaming + camera-vector pre-fetching | 13,000 km world cannot be fully loaded; manifest-based on-demand streaming with motion-vector prefetch eliminates pop-in | — Pending |
| Floating origin in client | f32 precision collapses at 13,000 km scale; floating origin is the standard fix used by Star Citizen, Outerra, KSP2 | — Pending |
| Pub/sub cell handover between ECW workers | Information-density-based clustering means cells migrate between workers; pub/sub avoids tearing on player border-crossing | — Pending |
| Optional 3D micro layer (frustum-instanced only) | Macro stays 2D minimalist; Micro view MAY use lightweight 3D for player-built structures and close-up units when the camera frustum intersects | — Pending |
| flecs_ecs over bevy_ecs (server-side) | Battle-tested at scale; relationships native; bevy is renderer-coupled and not headless-cluster-ready | ✓ Confirmed Phase 1 — 0.2.2 boots headlessly, all 50 tests pass, 345 ns/tick baseline |
| Godot 4.5 + gdext (client) | Native 2D + normal maps + SVG; Unity's 2D is 3D-faked and Vector Graphics is a preview package | — Pending Phase 2 |
| EntityId token [shard:u16][gen:u16][seq:u32] packed into u64 | Embeds worker shard, generation counter, and sequence in one register-width value; enables two-phase handoff validation in P7 | ✓ Frozen Phase 1 — D-09; bit-packing tests pass |
| Bigram (2-gram) Markov chain for name gen | Better generativity than trigram on small corpora (109–265 names per base); 13 Azgaar namebases fit well | ✓ Confirmed Phase 1 — 9800+ unique names per 50k-attempt budget |
| BTreeMap over HashMap in determinism-critical code | DefaultHasher has random seed per process; BTreeMap guarantees stable iteration order across runs | ✓ Enforced Phase 1 — `world_hash()` reproducible; HashMap absent from determinism.rs |
| Azgaar heightmap is 15360×7656 (4× upscaled) | Export resolution differs from base resolution; dimension assertion must use actual PNG dimensions | ✓ Corrected Phase 1 — import pipeline asserts correct dimensions |
| flecs_ecs `=0.2.2` exact pin | Alpha crate; exact pin prevents silent API breakage on patch upgrade | ✓ Active Phase 1 — fallback criteria documented in README.md |
| v2.0 pivot: browser TS/JS prototype on tile grid, Rust/Godot/Voronoi paused | Crownage study showed a lightweight client-side SPA validates design orders of magnitude faster than the full Rust+ECW+Godot stack; de-risk game design before paying the production-architecture cost again | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-11-29 — milestone v2.0 Browser Sandbox (Grid Pivot) started*
