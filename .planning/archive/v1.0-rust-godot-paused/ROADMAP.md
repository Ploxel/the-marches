# Roadmap: The Marches

**Created:** 2026-05-27
**Granularity:** coarse (research overrides toward 7 phases — see preamble)
**Project mode:** mvp (Vertical MVP — each initial phase carries `**Mode:** mvp`)
**Coverage:** 106/106 original v1 requirements mapped ✓ — NOTE (2026-06-03): scope expansions (Phase 03.2 micro-view 1:1 depth; Phase 4 inventory + health/wounds + advanced movement) introduce NEW requirements not in the original v1 set; to be formalized in REQUIREMENTS.md during spec/discuss of those phases.

## Overview

The Marches is built as a hierarchical Macro↔Micro simulator on a 13,000 km Voronoi landmass. The roadmap follows the natural dependency order that research synthesis (`.planning/research/SUMMARY.md` §6.2) identified: ECS+determinism first as a hard gate, then network+lockstep+client, then open-world streaming infrastructure (the new Scalar 1:1 design layer), then the tactical combat wedge that is the project's primary differentiator, then territorial economy, then the geopolitical+magic+offline-AI political simulator, and finally massification for launch.

**Phase count justification (7 over 6).** The research synthesis recommends 7 phases. Collapsing the open-world streaming infrastructure into the network phase would muddle two distinct exit criteria — byte-identical multi-arch replay (network/determinism) versus floating-origin + RegionManifest + camera-vector prefetch (streaming). Each gate needs its own kill-switch evaluation. Keeping them separate preserves cleaner go/no-go decisions and matches the natural dependency ordering: lockstep determinism is verified *before* streaming infrastructure is layered on top.

**Solo-feasibility framing (from SUMMARY.md §6.4 — adopted explicitly):**

- **P1–P2 vertical slice** (6–12 months solo): single-node Rust + Godot + lockstep + 10k entities + 2-player coop + Azgaar import. Proves the technical core.
- **P1–P6 small-server feudal sandbox** (18–36 months solo): 50–200 concurrent players, single-node ECS, internal Voronoi-as-topology only (no multi-worker cluster), full politics + construction + simplified combat. Shippable as Early Access "feudal RimWorld MMO-lite."
- **P7 full massification** (3–5+ years, team of 3–15): conditional on P1–6 success **and** team scaling. Architectural choices through P1–P6 preserve the *option* to scale to ECW multi-worker; the shipped game targets the small-server tier.

**Cross-cutting risks that span phases (SUMMARY.md §5):** determinism is a whole-stack constraint (P1→forever); two-phase entity handoff is a hidden P1 dependency for P7 (must be designed in, not retrofitted); Home Anchoring is differentiator+exploit+offline-AI worker dependency (planted P2, full in P6); tactical sub-map gates magic Backlash and sieges (P4 is make-or-break); colorblind/heraldry-legibility constraint dictates the P4 shader interface before P6 heraldry ships.

**Scalar 1:1 design tensions resolved in this roadmap (SUMMARY.md §5.7):**

- **R-Tree vs flat-grid layering** — resolved in P1 (both ship; R-Tree for bounding-box / camera-frustum / region-manifest queries, flat-grid hash for O(1) point-update AOI). Hybrid spec written in P1; benchmarked and finalized in P3 (WORLD-10).
- **Voronoi-as-load-balancing vs world-topology** — resolved in P1 as **two systems**: Azgaar cells define world geometry; centroid spatial-hashing into worker clusters defines load balancing. Confirmed in P3 when worker handover lands and in P7 when ECW scale lands.
- **3D micro layer vs minimalist 2D pillar** — resolved in P4 as **conditional client-only lazy-load**, instantiated only on camera-frustum intersect with player-built structures and close-up units. Server simulation stays geometry-agnostic.
- **Macro↔micro transition latency budget** — defined in P3 (<100 ms physical bake target per PROJECT.md) before tactical combat in P4 depends on it.

## Phases

- [x] **Phase 1: ECS Core + Determinism Discipline** - 1M inert entities tick deterministically with Azgaar map loaded, archetype hygiene + fixed-point + observability in place (completed 2026-05-28)
- [x] **Phase 2: Network + Lockstep + Client Bootstrap** - QUIC lockstep protocol + Godot 4.5 client + byte-identical replay across x86 and ARM (completed 2026-05-29)
- [x] **Phase 3: Open-World Streaming Infrastructure** - RegionManifest streaming + floating origin + camera-vector prefetch + hybrid R-Tree/flat-grid spatial layering benchmarked (completed 2026-05-30)
- [ ] **Phase 4: Tactical Scale (Macro↔Micro Combat Wedge)** - Macro Legion sprite desfrags into 500v500 tactical sub-map at fluid framerate; heraldry shader with reserved colorblind channel; PLUS the character-systems layer combat needs — advanced movement, inventory, and health/wounds
- [ ] **Phase 5: Territorial Sovereignty + Fief Economy** - Influence-map borders, fief construction grid, RimWorld priority matrix, streaming logistics with caravans
- [ ] **Phase 6: Geopolitical Contracts + Async + Magic + DM** - Feudal contracts, Home Anchoring offline AI roles, ritual magic, DM Destiny Points, asymmetric mortality with CK heirs
- [ ] **Phase 7: Massification + Launch Polish** - ECW two-phase handoff at multi-worker scale, autoscaling, TIDI fallback; explicitly conditional on team scaling

## Phase Details

### Phase 1: ECS Core + Determinism Discipline

**Goal**: Establish a deterministic, archetype-clean ECS simulation kernel that loads the Azgaar map and ticks 1M inert entities reproducibly on a single node, with observability and entity-ID generation tokens designed in from day one.
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: INFRA-01, INFRA-02, INFRA-03, INFRA-04, INFRA-07, INFRA-08, WORLD-01, WORLD-02, WORLD-03, WORLD-04, WORLD-05, WORLD-06, WORLD-07, WORLD-08, WORLD-09, CHAR-01, CHAR-02, CHAR-03, CHAR-08, CHAR-09, CHAR-10, OPS-02
**Success Criteria** (what must be TRUE):

  1. The Eryndor Azgaar JSON + heightmap PNG + GeoJSON + SVG load on first boot and instantiate ECS entities (burgs, factions, provinces, Voronoi cells) with deterministic IDs.
  2. 1,000,000 inert entities tick at the macro tick rate (20 Hz target) on a single node for ≥ 60 seconds with no archetype migration storms and a flat `archetype_count` dashboard.
  3. Running the same seed + same map twice produces a byte-identical world hash after 10,000 ticks (single-arch determinism gate; multi-arch CI lands in P2).
  4. Spatial queries — R-Tree by bounding box, flat-grid hash by AOI radius, k-d tree by static-point neighbor — all return identical results to a brute-force reference on the loaded Eryndor map.
  5. Character stat sheets (STR/DEX/CON/INT/WIS/CHA) compute derived attributes (HP, carry, initiative, supply) via the ADD→MUL→EXP modifier pipeline with no circular dependencies, and the Markovian name generator produces 10k unique culture-appropriate names with UUID decoupling.

**Plans:** 7/7 plans complete
**Wave 1**

- [x] 01-01-PLAN.md — Cargo workspace scaffold + shared-types crate + package legitimacy checkpoint (2026-05-28)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 01-02-PLAN.md — ECS world bootstrap + component definitions + tick loop + observability (2026-05-28)
- [x] 01-06-PLAN.md — Markovian name generator + UUID-decoupled identity (CHAR-08/09/10) (2026-05-28)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 01-03-PLAN.md — Azgaar import parsers (JSON + GeoJSON + heightmap PNG) (2026-05-28)

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 01-04-PLAN.md — ECS world seeder + spatial stack (R-Tree + flat-grid + kiddo k-d tree) (2026-05-28)
- [x] 01-05-PLAN.md — Character stat sheets + ADD→MUL→EXP modifier pipeline + derived attributes (2026-05-28)

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 01-07-PLAN.md — 1M entity benchmark + world hash (10k ticks) + full boot sequence + hardware baseline

**Notes:**

  - **Cross-cutting risk anchors:** two-phase entity handoff prerequisites must be designed in here (entity-ID generation tokens, single-writer-per-entity discipline, handoff-aware persistence flush) per SUMMARY.md §5.2 — retrofitting in P7 is months of rework.
  - **Determinism whole-stack constraint (§5.1):** `#![deny(clippy::float_arithmetic)]` on sim crate; ban `HashMap` iteration (use `BTreeMap` / `IndexMap` / seeded-hasher); `rand_chacha` + `fixed` everywhere.
  - **Scalar 1:1 tension resolutions land here:** (a) R-Tree + flat-grid + k-d tree ship as complementary layers (R-Tree for bounding-box / camera-frustum; flat-grid for AOI; k-d tree for static castles/resources); (b) Voronoi is **two systems** — Azgaar cells as world geometry vs centroid spatial-hashing as worker clustering (clustering implementation defers to P7 but the *schema* lands here).
  - **Hot/warm/cold stratification (SUMMARY.md §7 gap #5):** target spec written into PROJECT.md before P1 closes — proposal ~50k hot, ~500k warm, millions cold.
  - **Pitfall focus:** #1 scope creep gate; #2 "millions" defined as spec; #3 #4 determinism; #5 archetype migration; #6 handoff token design.

### Phase 2: Network + Lockstep + Client Bootstrap

**Goal**: Lock the deterministic lockstep wire protocol and ship a Godot 4.5 client that mirrors server state via logical-event delta streams, with multi-arch (x86 + ARM) replay CI passing byte-identical.
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: INFRA-06, CLIENT-01, CLIENT-02, CLIENT-09, LIFE-08, OPS-03
**Success Criteria** (what must be TRUE):

  1. QUIC lockstep protocol on `quinn` with custom tick framing transports logical inputs (march, attack, future ritual) from N clients to 1 server with no continuous position replication.
  2. A Godot 4.5 + gdext client renders the Macro view (top-down 2D minimalist token/chit aesthetic on the loaded Eryndor Voronoi cell map) with SVG parchment-style borders, and two players see each other's tokens move in real time.
  3. A recorded tactical scenario replays byte-identical when ingested on both an x86 CI runner and an ARM CI runner (the multi-arch determinism gate from SUMMARY.md §5.1).
  4. A character has a Home cell assigned (basic Home Anchoring transit — bind, disconnect, reconnect to home position); full invulnerability + offline AI defers to P6.
  5. AOI subscription via flat-grid hash filters delta-stream events so a client receives only events from cells within its subscription radius, verified by event-count delta between in-radius and out-of-radius scenarios.

**Plans:** 4/4 plans complete
**UI hint**: yes

**Wave 1**

- [x] 02-01-PLAN.md — Wire protocol types (shared-types) + quinn server scaffold + gdext cdylib skeleton + package legitimacy checkpoint (2026-05-29)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 02-02-PLAN.md — Tick loop network integration (ActionFrame dequeue + DeltaEvent fanout + AOI filter) + Home Anchor grace timer (LIFE-08) (2026-05-29)
- [x] 02-03-PLAN.md — Godot 4.5 Macro view: 45k cell mesh + GPU-instanced tokens + camera + HUD + NetClient quinn connection (2026-05-29)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 02-04-PLAN.md — Replay recorder + runner + multi-arch CI matrix (OPS-03) (2026-05-29)

**Notes:**

  - **Custom Rust networking via gdext** — do NOT rely on Godot HighLevelMultiplayer (SUMMARY.md §6.3 P2 research flag).
  - **Pitfall focus:** #3 determinism drift, #27 Godot 4 MMO maturity gaps (validate 10k+ animated tokens ceiling here), #10 Home Anchor exploit surface (initial design), #6 handoff tokens used by gateway routing.
  - **Cross-cutting risk anchor:** Home Anchoring is planted in P2 as transit + cell binding; full offline AI + invulnerability is P6. Designing the transit slow-disconnect bound here (per PITFALLS #10 prevention) prevents exploit retrofitting.

### Phase 3: Open-World Streaming Infrastructure

**Goal**: Ship the open-world streaming layer that lets the camera zoom from Macro chit map to Micro 1:1 physical view across a 13,000 km landmass without pop-in, without f32 jitter, and without rebuilding the spatial index when player conquest redraws Voronoi borders.
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: INFRA-05, INFRA-11, WORLD-10, WORLD-11, WORLD-12, WORLD-13, WORLD-14, WORLD-15, CLIENT-06
**Success Criteria** (what must be TRUE):

  1. A camera move from the world-scale Macro view to a 1:1 Micro view in a single cell completes inside the macro↔micro transition latency budget (<100 ms physical asset bake, per PROJECT.md and SUMMARY.md §5.7.4) with no visible pop-in.
  2. Floating origin in the client keeps f32 precision intact: a unit walking 1 meter in a cell ~13,000 km from world origin moves visually by exactly 1 meter with no jitter, verified by automated screen-space diff.
  3. The hybrid spatial system (R-Tree over centroids + flecs archetype queries + flat-grid AOI hash, WORLD-10) is benchmarked head-to-head against a brute-force reference for camera-frustum, range, AOI, and k-NN queries; the doc lands committed with the benchmark numbers.
  4. A player conquest event mutates the Voronoi border between two cells; the R-Tree updates differentially (no full rebuild) and a follow-up bounding-box query returns the new owner within one tick.
  5. The camera-vector prefetcher anticipates the next visible region based on camera velocity and triggers a `RegionManifest` request such that the manifest arrives before the camera frustum enters the new region in 95% of test traversals.

**Plans:** 4/4 plans complete
**UI hint**: yes

**Wave 1**

- [x] 03-01-PLAN.md — RegionManifest wire types (shared-types) + R-Tree differential update (WORLD-11) + geo crate legitimacy checkpoint + rivers/routes export + spatial benchmark scaffold (WORLD-10/11/12)

**Wave 2** *(blocked on Wave 1 completion — parallel plans)*

- [x] 03-02-PLAN.md — StreamingCoordinator + terrain bake spawn_blocking + INFRA-05 advisory lock + INFRA-11 handover broadcast channel (INFRA-05/11, WORLD-12/15)
- [x] 03-03-PLAN.md — Client FloatingOrigin + MacroView LOD tier FSM + rivers/routes overlay + LOD label layers (WORLD-10/13, CLIENT-06)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 03-04-PLAN.md — MicroView scene (terrain mesh + HUD) + CameraPrefetcher + spatial benchmark results committed + end-to-end human checkpoint (WORLD-10/14/15, CLIENT-06)

**Notes:**

  - **Scalar 1:1 tension finalized here:** (a) hybrid spatial benchmark publishes the final layered roles; (b) Voronoi-as-load-balancing vs world-topology — the cross-worker pub/sub handover (INFRA-11) lands here as design + single-node simulation, with multi-node scale deferred to P7. This proves the protocol works without requiring multi-worker infra.
  - **Macro↔micro transition latency budget (§5.7.4)** is the headline exit gate — without it, P4 tactical combat will desync on zoom-defrag.
  - **Distributed locks (INFRA-05)** land here because streaming handover discipline (region migration, manifest delivery atomicity) needs them before P4 piles tactical state on top.
  - **Pitfall focus:** SUMMARY.md §5.7.1 R-Tree+flat-grid layering, §5.7.2 Voronoi dual-role, §5.7.4 latency budget, plus PITFALLS #8 (hot/cold persistence write discipline through the streaming protocol).

### Phase 03.1: Player-Dot Foundation

**Goal**: Ship a THIN playable-character foundation so every later phase is experienced as *your* character — character creation (name via the culture name-gen system, lineage, culture, inherited genetic traits) that determines starting cell + starting resources + faction alignment; a base D&D-style attribute sheet (the player character uses the full system, NPCs use base attributes only); and persistent character identity with a presence on the macro map. Deep life-sim loops (socioeconomic role, economy/land, marriage/succession, adventuring, survival) are explicitly DEFERRED to P5/P6.
**Mode:** mvp
**Depends on**: Phase 3
**Requirements**: TBD — derived during discuss/plan (character-creation + identity scope).
**Canonical refs**: `.planning/VISION-player-dot.md`

**Plans**: 4 plans
**UI hint**: yes

**Wave 1** *(parallel - no shared files)*

- [x] 03.1-01-PLAN.md - shared-types wire contracts: CharacterCreationRequest/Response, SkillKind (39 skills), CongenitalTraitEntry, EntityKind::PlayerCharacter, ClientAction/DeltaEvent variants
- [x] 03.1-02-PLAN.md - server ECS foundation: PlayerSheet/SkillSet/CongenitalTraits/NpcPersonality/IsPlayerCharacter + CLASS_TEMPLATES[25] + TRAIT_POOL[14] + roll_traits()

**Wave 2** *(blocked on Wave 1 - parallel)*

- [x] 03.1-03-PLAN.md - server creation handler: CharacterCreationHandler validate-roll-spawn + ingress.rs dispatch arms
- [~] 03.1-04-PLAN.md - client creation screen: CharacterCreationScreen GodotClass + 5-step Godot UI + macro_view.rs center_camera_on_cell + Player-Dot token *(code complete + merged; blocking human-verify checkpoint DEFERRED until 03.1-05 wires the server end-to-end)*

**Wave 3** *(gap closure - blocked on Wave 2)*

- [x] 03.1-05-PLAN.md - tick-loop draining of char_creation_rx/name_suggestion_rx + handler invocation with deterministic RNG + CharacterCreated/NameSuggestions/CharacterCreationFailed emission (closes the 03.1-03 `TODO P4` deferral; see `03.1-GAP-channel-wiring.md`)

**Wave 4** *(gap closure - UAT fixes from 03.1-04 checkpoint)*

- [x] 03.1-06-PLAN.md - UAT fixes: real Eryndor culture names in client + fix culture selection; "creation IS your entity" model (drop connect auto-spawn, creation emits EntitySpawned/EntityAssigned); small round player dot (see `03.1-GAP-uat-fixes.md`)

**Notes:**

  - Inserted 2026-05-31 via decimal insert (combat wedge stays Phase 4 - no renumber). Reframes the project toward the experience-first Player-Dot loop while keeping the tech-risk-first order for the make-or-break combat wedge.
  - **SCOPE GUARD:** foundation only. The full Player-Dot life-sim spans P4 (combat-as-character, CHAR-04/05), P5 (economy/land/logistics), P6 (dynasty/marriage/succession/offline-AI). Do not pull those loops forward.
  - **GAP (2026-06-02):** Plan 03.1-03 hit `flecs::World: !Sync` and routed character-creation requests over an mpsc channel, but deferred the receiver-end draining to a `TODO P4` (`server-sim/src/main.rs` ~L496-504). The end-to-end slice (token appears on map after creation) does NOT yet function. Gap-closure plan 03.1-05 added to wire it; the 03.1-04 human-verify checkpoint runs only after 03.1-05 completes. Full context: `03.1-GAP-channel-wiring.md`.
  - **UAT GAP (2026-06-02):** 03.1-05 wired the end-to-end and tests pass, but the 03.1-04 human-verify checkpoint FAILED in Godot on three findings: (1) client culture list uses invented names + selection broken; (2) player dot is too big/hexagonal and is actually the connect-time token, not the created character; (3) main menu entries missing (deferred). User decision: "character creation IS your entity" — drop connect auto-spawn, creation emits EntitySpawned/EntityAssigned. Gap-closure plan 03.1-06 added. Full context: `03.1-GAP-uat-fixes.md`.

### Phase 03.2: Micro-View Depth (1:1 Cell Fidelity) (INSERTED)

**Goal**: Turn the Micro-view into a faithful **1:1 physical recreation of the specific Voronoi cell** the camera focuses on — not the generic placeholder terrain patch that Phase 3 (plan 03-04) stubbed. When the player zooms into a cell, the micro-view reproduces that cell's REAL dimensions and terrain, dresses it with biome detail and streamed structures, and the player's Dot is present and walkable (basic locomotion) inside the 1:1 space. Phase 3 delivered the streaming/transition/floating-origin INFRASTRUCTURE; this phase makes the micro layer actually real.
**Mode:** mvp
**Depends on**: Phase 3 (streaming infra: floating origin, RegionManifest bake, <100ms transition budget) + Phase 03.1 (player-dot entity must exist to be walkable)
**Requirements**: TBD — derived during spec/discuss (micro rendering fidelity, RegionManifest terrain/structure detail, basic locomotion). Likely WORLD-14/15, CLIENT-06 + new micro-fidelity/locomotion requirements.
**Success Criteria** (what must be TRUE):

  1. Zooming into any cell renders that cell's TRUE Voronoi polygon extent at 1:1 scale with its real heightmap/elevation (not a generic patch), within Phase 3's <100 ms transition budget and with floating-origin precision intact.
  2. The terrain reads as its actual biome: per-biome materials/textures, relief, and intra-cell rivers/coastlines are visible — not a flat grey plane.
  3. Static structures/props (buildings, resources, lightweight 3D) stream into the cell on demand via RegionManifest, client-only lazy-load on camera-frustum intersect, with no pop-in inside the budget.
  4. The player's created Dot appears in the micro-view at its cell position and can walk around with basic movement; zooming back out returns to the macro view cleanly with the dot still tracked.
  5. A unit walking N meters in-cell moves visually exactly N meters (floating-origin honored), consistent with the Phase 3 precision gate.

**Plans:** 3/4 plans executed

**Wave 1**

- [x] 03.2-01-PLAN.md — Polygon terrain mesh (Geometry2D::triangulate_polygon + fan fallback) + build_camera() gap fix + 2.5D relief height_color_with_water() + WORLD_SPAN_M + per-axis cell extent (cell_extent_x_m/y_m) + scale-bar wiring + MacroView polygon lookup

**Wave 2** *(blocked on Wave 1)*

- [x] 03.2-02-PLAN.md — StructurePin wire extension (append-only) + server coordinator supply + MicroView placeholder shape rendering + per-axis pin placement (structure + burg pins)

**Wave 3** *(blocked on Wave 2 — serialized: 02 & 03 both edit micro_view.rs)*

- [x] 03.2-03-PLAN.md — Player locomotion WASD + click-to-move + camera-follow + player_world field + MacroView keyboard_pan guard + P4 design anchor

**Wave 4** *(blocked on Wave 3)*

- [~] 03.2-04-PLAN.md — River rendering within cell + last_manifest re-render on rebase + floating-origin rebase full invalidation + human-verify checkpoint *(code complete + merged; human-verify FAILED — micro reads empty, see 03.2-GAP-uat.md)*

**Wave 5** *(gap closure — UAT: micro reads empty)*

- [ ] 03.2-05-PLAN.md — Visual richness: client-local relief (no server dependency) + per-biome ground texture + deterministic vegetation/prop scatter placeholders (closes "relief not showing / no texture to scroll / no props"; see `03.2-GAP-uat.md`)

**UI hint**: yes

**Notes:**

  - **Giga-expansion** of the micro layer that Phase 3's plan 03-04 only stubbed (generic terrain MicroView). Origin: 2026-06-03 UAT — user wants each cell to be a true 1:1 recreation in micro. Backlog context: `.planning/todos/pending/micro-view-1to1-and-player-control.md`.
  - **SCOPE GUARD:** basic walkable presence + locomotion ONLY. Advanced movement, tactical combat, inventory, and the health system are **Phase 4**. Do not pull those forward into 03.2.
  - **P4 design anchor (determinism):** Player micro position is client-local-only in 03.2. Phase 4 MUST introduce `ClientAction::MicroMove { x_cell_rel: i32, y_cell_rel: i32 }` (fixed-point) when server-authoritative micro positions are required for tactical combat.
  - **Key finding:** No server simulation changes required. The single server change is appending `structures: Vec<StructurePin>` to RegionManifest (append-only, safe). All geometry is client-side.

### Phase 03.3: Micro-View Art Direction — Pure 2D + Shadows (Carthage-inspired) (INSERTED)

**Goal**: Redesign the micro-view RENDERING as a faithful **pure-2D** depiction of the focused cell with **shadow-based depth** — inspired by *Carthage: Bellum Punicum*. ABANDONS the 2.5D height-relief direction (supersedes 03.2 D-01): the cell is detailed flat-2D biome terrain art (reads as its real biome, not a flat fill) with drop shadows for depth, a chit / military-symbol aesthetic consistent with the macro pillar. Does NOT touch character creation (03.1) or the 03.2 geometry/locomotion foundation — purely the visual render layer of the micro-view.
**Mode:** mvp
**Depends on**: Phase 03.2 (exact-cell geometry, camera, locomotion, RegionManifest path all stay)
**Requirements**: TBD — derived during discuss/spec (micro 2D art, shadows, biome terrain art).
**Canonical refs**: `.planning/phases/03.2-.../03.2-NOTE-server-blocker-and-2d-pivot.md` (pivot rationale + Carthage cues), `03.2-GAP-uat.md`.

**Plans:** 3 plans
**UI hint**: yes

**Wave 1**

- [ ] 03.3-01-PLAN.md — Flat biome fill (no height tinting) + per-triangle wang_hash stipple + PolygonEdge Line2D hull outline

**Wave 2** *(blocked on Wave 1)*

- [ ] 03.3-02-PLAN.md — Baked drop-shadow layer (ShadowGroup z=1) for props/structures/player + restyle all as flat 2D chits; player capsule warm parchment color; shadow rebuilds on rebase

**Wave 3** *(blocked on Wave 2)*

- [ ] 03.3-03-PLAN.md — cargo build --release verification + human-verify visual checkpoint (flat 2D + shadows + edge + chit props + WASD motion)

**Notes:**

  - Visual pivot decided 2026-06-04: pure 2D + shadows, Carthage: Bellum Punicum-inspired. Replaces 03.2-05's procedural 2.5D relief approach.
  - SCOPE GUARD: render/art layer only. No physics/combat/inventory/health (P4). Keep 03.2 geometry + locomotion intact.
  - All plans modify only client-gdext/src/micro_view.rs. No server changes, no shared-types changes.

### Phase 4: Tactical Scale (Macro↔Micro Combat Wedge)

**Goal**: Deliver the headline differentiator — a macro army-as-Legion-token that desfragments into per-soldier entities on a 500v500 tactical sub-map at fluid framerate, with tick-based initiative, blind tactical resource allocation, and competent auto-micro AI so the player commands at squad/army level. **This phase also delivers the fuller character-systems layer that combat depends on: advanced character movement, the inventory system, and the character health system** — not combat alone.
**Mode:** mvp
**Depends on**: Phase 03.2 (micro 1:1 layer + walkable character entity)
**Requirements**: COMBAT-01, COMBAT-02, COMBAT-03, COMBAT-04, COMBAT-05, COMBAT-06, COMBAT-07, CLIENT-03, CLIENT-04, CLIENT-05, CLIENT-07, CLIENT-08, CHAR-04, CHAR-05 — **PLUS new requirements to be formalized in REQUIREMENTS.md during spec/discuss for the expanded scope: advanced character movement, inventory system, and character health/wounds system (no existing v1 requirement covers inventory or a damage/heal health loop — CHAR-03 only defines the derived HP-max stat).**
**Success Criteria** (what must be TRUE):

  1. A 500v500 tactical battle on a single tactical sub-map runs at fluid framerate (≥30 fps client-side, ≥60 Hz tactical tick server-side) on average hardware; a 50v50 baseline never drops a frame.
  2. A macro Legion sprite on the Macro view dissolves into individual soldier entities when the camera zooms into its cell, and the inverse (units coalesce back into the Legion sprite on zoom-out) is symmetric and tick-aligned, with the micro view as authoritative single-source-of-truth (per PITFALLS #11).
  3. Tick-based initiative timeline + blind tactical resource allocation (offensive/defensive postures committed simultaneously by both sides) reveal-then-resolve with a pre-battle deployment grid and a probabilistic forecast preview shown to both players.
  4. Heraldry shader (CLIENT-03) renders dynamic grayscale-mask + RGB-enamel heraldry on NPC tokens AND reserves a pattern channel (stripes/quarters/charges) for colorblind accessibility per SUMMARY.md §5.5 — the channel is wired even though the heraldry designer UI itself ships in P6.
  5. Auto-micro AI (archers retreat when assaulted, shieldwalls hold, forest ambushes trigger from chokepoint flags) executes flow-field + boids movement for hundreds of units under a hierarchical planner taking squad-level objectives, verified by a scripted scenario suite.
  6. **Advanced character movement**: the player character moves in the micro/tactical space with full locomotion (pathing, terrain-aware speed, formation/tactical positioning) beyond 03.2's basic walk — driving and driven by the tactical layer.
  7. **Inventory system**: characters have an inventory (equip/carry/drop, capacity gated by CHAR-03 carry capacity) persisted via PostgreSQL (INFRA-03); equipped items feed into combat resolution.
  8. **Character health system**: a damage → wound → recovery loop (HP from CHAR-03, injury states, healing/first-aid) drives combat lethality and ties into FirstAid skill; death routes toward the asymmetric-mortality/CK-heir path (full version P6).

**Plans**: TBD
**UI hint**: yes
**Notes:**

  - **Cross-cutting risk anchor:** tactical sub-map gates magic Backlash (P6 magic interrupt detection needs it) and sieges (P7 wall topology) — P4 is make-or-break per SUMMARY.md §5.6.
  - **Scalar 1:1 tension resolved here:** 3D micro layer (CLIENT-08) ships as **conditional client-only lazy-load** — instantiated only on camera-frustum intersect with player-built structures and close-up units. Server stays geometry-agnostic. If the 50v50 stress fails after best-effort, kill-switch to 50v50 cap (SUMMARY.md §6.5).
  - **Trailer-quality screenshots target by phase end** (research synthesis P3 deliverable).
  - **Veteran progression begins as CHAR-04 skill-by-use lands**; full veterancy tree (LOGI-06) is in P5 economy.
  - **Pitfall focus:** #11 macro↔micro handoff (single-source-of-truth = micro), #15 M&B veteran-loss quit (mitigated by CK heir inheriting % skill memory in P6), #24 minimalism-reads-cheap (heraldry + normal maps + VFX shaders ship together to avoid cheap appearance), #5 archetype fragmentation under tactical load.

### Phase 5: Territorial Sovereignty + Fief Economy

**Goal**: Ship the closed-alpha gameplay-complete sandbox — players claim land via influence-map sovereignty, build fiefs on a grid, and run a Foxhole-style streaming logistics economy where NPC peasants automate default labor via a RimWorld priority matrix and carts physically move iron from mine to forge.
**Mode:** mvp
**Depends on**: Phase 4
**Requirements**: POL-01, POL-02, LOGI-01, LOGI-02, LOGI-03, LOGI-04, LOGI-05, LOGI-06, HER-01
**Success Criteria** (what must be TRUE):

  1. Influence-map diffusion runs at the Azgaar-cell resolution at a 5–10 s cadence; placing a castle in an empty province causes faction borders (POL-02) to expand radially within seconds, and the net allied-vs-enemy polarity at each cell renders correctly when an enemy army moves into range.
  2. A player places a fief on a grid (AoE-style cell-by-cell building placement) with construction times that are activity-gated (not pure elapsed, per PITFALLS #28 mitigation), and NPC peasant entities with skill components (Agriculture, Masonry, Forge, Carpentry, Transport, Militia) and passion levels follow a numerical priority matrix (1=urgent…4=low) with left-to-right tiebreak to automate labor.
  3. A streaming logistics chain — iron ore extracted at a mine, loaded onto a physical cart, moved to a forge along a road, processed into ingots, moved to a depot — works end-to-end with NO instant resource conversion (LOGI-04), and carts are visibly intercepted/escorted on the map.
  4. A player recruits peasants from a village (Mount & Blade organic recruitment, LOGI-05) and trains them through battles such that they advance along a veteran progression tree (LOGI-06) from peasant to elite knight or heavy crossbow over many survived engagements.
  5. Commoners (HER-01) display first name only with gray neutral tokens and no surname/arms; the knight-rank threshold unlock condition is wired but the heraldry designer + dynastic surname grant ship in P6.

**Plans**: TBD
**UI hint**: yes
**Notes:**

  - **Pitfall focus:** #9 Foxhole logistics burnout — mitigated up-front by NPC peasants doing default logistics + Artisan/Trader as protagonist role (which lands in P6) + caravan escort mechanic + anti-hoarding caps; #16 CK3 contracts UI deferred to P6 with templates+preview+hooks-visible; #17 tyranny meter calibration also P6; #21 influence-map tower-spam solved here with cost scaling + supply + capital-connection rule; #28 build-time activity-gated formula lands here.
  - **Closed-alpha milestone candidate** — the small-server feudal sandbox is feature-shaped by end of P5 even though contracts/magic/async land in P6.

### Phase 6: Geopolitical Contracts + Async + Magic + DM

**Goal**: Complete the political simulator — feudal contracts as live multiplayer negotiation, asymmetric mortality with CK heirs taking over dynasties, full Home Anchoring with offline AI roles (the #1 moat), ritual magic as geopolitical weapon, DM/GM mode with Destiny Points, asymmetric non-lord roles, and async campaign queues for adult-audience compatibility.
**Mode:** mvp
**Depends on**: Phase 5
**Requirements**: POL-03, POL-04, POL-05, POL-06, POL-07, CHAR-06, CHAR-07, HER-02, HER-03, HER-04, HER-05, CLIENT-10, LIFE-01, LIFE-02, LIFE-03, LIFE-04, LIFE-05, LIFE-06, LIFE-07, LIFE-09, ASYNC-01, ASYNC-02, ASYNC-03, ASYNC-04, ASYNC-05, ROLE-01, ROLE-02, ROLE-03, MAG-01, MAG-02, MAG-03, MAG-04, MAG-05, MAG-06, MAG-07, MAG-08, DM-01, DM-02, DM-03, DM-04, DM-05, OPS-04
**Success Criteria** (what must be TRUE):

  1. Feudal vassalage contracts (POL-03) — troop levies, taxes, council rights, religion protection, mint rights — can be authored from templates, previewed for consequences, and signed; the tyranny meter (POL-04) increases on over-leonine terms; Hooks (POL-05) modify contracts unilaterally without spiking tyranny; vassals can secretly join rebellion factions (POL-06) during succession crises.
  2. Asymmetric mortality is complete: a tactical defeat triggers PK (LIFE-01) with respawn at Home Anchor under NLR amnesia and consumes a fraction of the ~10–14 month life-pool reserve (LIFE-03); status-multiplier decay (LIFE-04) makes kings/emperors lose life-pool faster; a CK (LIFE-02) archives the character and the heir takes over (LIFE-07) inheriting lands, surname, arms, dynastic chest, and % of skill memory; Home Anchor invulnerability (LIFE-09) holds for offline characters.
  3. Home Anchoring offline AI roles ship (ASYNC-01..05): an offline shopkeeper runs a buy/sell loop within user-defined price bands; an offline garrison commander runs patrol routines; an offline mercenary is listed in the local tavern at hourly rates; an offline quest generator validates lord-defined contract templates server-side and pays from offline inventory; personality-trait-driven behavior (high Greed shopkeepers price to max; high Audacity knights take dangerous patrols) is observable in logs.
  4. Ritual magic (MAG-01..08) is server-deterministic with no per-tick client-side casting effects: a cast adds permanent Soul Corruption (penalizes CON and CHA), accelerates life-pool aging, demands silver/grain/relic/peasant sacrifice for major rituals; ritual interruption triggers Backlash damage to caster and adjacent allies (using P4 tactical interrupt detection); info/fog/weather/structural spells take effect at the appropriate scope (adjacent chunk, regional, palisade durability, production boost).
  5. DM/GM mode (DM-01..05) ships with a restrictive resource-gated API (no raw console), Destiny Points accumulated by elected community DMs / Emperor / Great Archdruid, region-quest injection with neutral-tax escrow rewards, localized environmental events (locust plague, brutal winter), and NPC horde flow-field coordination — all under public audit + dynasty-isolation + recall per PITFALLS #19 prevention.

**Plans**: TBD
**UI hint**: yes
**Notes:**

  - **Cross-cutting risk anchor:** Home Anchoring is the #1 retention moat AND the biggest unsolved design problem AND a complete exploit surface AND the reason for the Offline-AI Worker tier (SUMMARY.md §5.4). Kill-switch criterion (§6.5): if offline AI demonstrates research-grade un-shippability, revert to "offline = invulnerable static token, no AI roleplay" — the rest of the political sim ships independently.
  - **CK ships with a working heir-as-protagonist narrative** to address PITFALLS #22 permadeath account abandonment; the heir inherits % skill memory (CHAR-04 from P4) and dynastic chest to lower the re-onboarding cliff.
  - **Heraldry designer (CLIENT-10) lands here**, using the colorblind pattern channel that was reserved in P4's CLIENT-03 shader; heraldry vocabulary is constrained (enamels × metals × partitions × charges) per PITFALLS #23 prevention; commoners stay gray from P5's HER-01.
  - **Async campaign queues (OPS-04)** — adult audience can schedule build orders and marches days in advance.
  - **Heaviest phase by requirement count (42 REQs)** — by design per SUMMARY.md §6.3 "P5 the broadest." Plan sub-decomposition will be intricate.
  - **Pitfall focus:** #14 alpha-clan dominance (tyranny + hooks + rebellion provide counterweights), #16 contracts UI (templates+preview+hooks-visible), #17 tyranny calibration, #18 time-zone raid imbalance (async scheduling), #19 DM abuse prevention, #20 magic Soul Corruption calibration, #22 CK heir narrative, #23 heraldry moderation, #25 colorblind pass.

### Phase 7: Massification + Launch Polish

**Goal**: Production-ready scaling — ECW two-phase entity handoff at multi-worker stress, worker autoscaling driven by cell-density load, adaptive Voronoi load balancing that migrates cell ownership between workers under congestion without ghost or black-hole entities. Explicitly conditional on P1–P6 success AND team scaling per SUMMARY.md §6.4 tier 3.
**Mode:** mvp
**Depends on**: Phase 6
**Requirements**: INFRA-09, INFRA-10, INFRA-12, OPS-01
**Success Criteria** (what must be TRUE):

  1. The ECW cluster (custom on tokio + ractor, INFRA-09) runs across ≥4 worker nodes with workers grouped by information-density and centroid spatial-hashing (INFRA-10) — not by geometric shape — and entity-locator queries (UUID→worker) resolve in <5 ms P99.
  2. A two-phase entity handoff under faction-war hot-zone stress moves 10,000 entities across worker boundaries in a sliding 60-second window with ZERO ghost entities (entity exists on neither worker) and ZERO black-hole entities (entity exists on both workers), verified by a continuous chaos-test runner against the generation-token discipline laid in P1.
  3. Adaptive Voronoi load balancing (INFRA-12) migrates cell ownership between workers when one worker's tick budget exceeds the P95 SLO; hysteresis prevents thrash; pre-allocated siege workers absorb planned mass events per PITFALLS #7 prevention.
  4. Worker autoscaling (OPS-01) spins workers up under cell-density load and down when sustained idle, with the cluster sustaining the target hot/warm/cold entity stratification (~50k hot, ~500k warm, millions cold per the P1 spec) over a 24-hour soak test.
  5. The launch playbook is complete: weekly cooperation events scheduled, full sieges with wall topology breach detection (using P4 tactical and P3 streaming) shipped, deterministic replay (OPS-03 from P2) at distributed scale verified, observability dashboards (OPS-02 from P1) hardened, monetization design executing.

**Plans**: TBD
**Notes:**

  - **Kill-switch criterion (§6.5):** if solo/small-team cannot reach ECW multi-worker correctness, ship as single-node small-server and market accordingly — P1–P6 architectural choices preserved this option deliberately.
  - **The entire phase is a stress test of P1's two-phase handoff token design** — if the tokens were not designed in P1, retrofitting here is months of rework (SUMMARY.md §5.2).
  - **Pitfall focus:** #6 ECW ghost/black-hole entities, #7 Voronoi edge-overload (TIDI in the playbook), #8 hot/cold persistence at distributed scale with snapshot/restore, #10 Home Anchor exploit surface catalog, #12 live-service operating cost projection, #13 lock starvation/deadlock, #26 Godot 4 launch-polish gaps.

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7. Decimal phases (e.g., 3.1) may be inserted via `/gsd-phase --insert` for urgent work between intervals.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. ECS Core + Determinism Discipline | 4/7 | Complete    | 2026-05-28 |
| 2. Network + Lockstep + Client Bootstrap | 4/4 | Complete    | 2026-05-29 |
| 3. Open-World Streaming Infrastructure | 4/4 | Complete    | 2026-05-30 |
| 3.1. Player-Dot Foundation | 6/6 | Complete   | 2026-06-02 |
| 3.2. Micro-View Depth (1:1 Cell Fidelity) | 3/4 | In Progress|  |
| 3.3. Micro-View Art Direction — Pure 2D + Shadows | 0/3 | Planned | - |
| 4. Tactical Scale (Macro↔Micro Combat Wedge) | 0/TBD | Not started | - |
| 5. Territorial Sovereignty + Fief Economy | 0/TBD | Not started | - |
| 6. Geopolitical Contracts + Async + Magic + DM | 0/TBD | Not started | - |
| 7. Massification + Launch Polish | 0/TBD | Not started | - |

---
*Created: 2026-05-27*
*Updated: 2026-06-05 - Phase 03.3 planned (3 plans, 3 waves)*
*Coverage: 106/106 v1 requirements mapped to exactly one phase each.*
