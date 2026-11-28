# Requirements: The Marches

**Defined:** 2026-05-27
**Core Value:** A persistent feudal world that simulates millions of entities believably, where every fief, contract, and battle has weight because it persists — and where being offline doesn't mean being absent.

## v1 Requirements

Requirements for the initial playable/persistent milestone. Each maps to roadmap phases via the Traceability table.

### Infrastructure (INFRA)

Server core, ECS, networking, persistence.

- [x] **INFRA-01**: Rust server with `flecs_ecs` archetype ECS, SoA component layout, no garbage collector
- [x] **INFRA-02**: `tokio` async runtime as the standard for I/O, network, and persistence calls
- [x] **INFRA-03**: PostgreSQL 17 + `sqlx` 0.8 for cold persistence (accounts, inventories, character archive, dynastic history)
- [x] **INFRA-04**: Redis 7.x via `fred` 10.x for hot persistence (live simulation state, AoI caches)
- [x] **INFRA-05**: Distributed-lock layer (Redis-based) for transactional consistency across worker handovers
- [x] **INFRA-06**: Deterministic lockstep network protocol on `quinn` QUIC with custom tick framing
- [x] **INFRA-07**: Fixed-point math (`fixed` crate) on all hot determinism paths to eliminate f32/f64 cross-CPU drift
- [x] **INFRA-08**: Lockless SPMC queues (`crossbeam-queue` / `crossfire`) for the per-worker tick scheduler
- [ ] **INFRA-09**: ECW (Entity-Component-Worker) cluster: custom on `tokio` + `ractor` actors, no off-the-shelf framework
- [ ] **INFRA-10**: Worker grouping by information-density and centroid spatial-hashing (not by geometric shape)
- [x] **INFRA-11**: Cross-worker pub/sub state handover so units cross region boundaries without visible stitching
- [ ] **INFRA-12**: Adaptive Voronoi load balancing — under congestion, cell ownership migrates between workers based on density

### World & Map (WORLD)

Map ingestion, topology, spatial indexing, streaming.

- [x] **WORLD-01**: Azgaar JSON parser — burgs/cities/factions/provinces/Voronoi cells → ECS entities
- [x] **WORLD-02**: Coordinate normalization `x_rel = x_burg / graphWidth`, `y_rel = y_burg / graphHeight` mapped to a 13,000 km world
- [x] **WORLD-03**: Heightmap PNG ingestion → terrain mesh classification (impassable mountain / hill / plain)
- [x] **WORLD-04**: Biome PNG ingestion → tactical-cell tile-type assignment
- [x] **WORLD-05**: GeoJSON ingestion for cells and rivers (collision meshes for navigation)
- [x] **WORLD-06**: SVG ingestion via `usvg` → vector borders for parchment-style Macro zoom
- [x] **WORLD-07**: Adaptive irregular-polygon (Voronoi) world topology — cells inherited from Azgaar
- [x] **WORLD-08**: Dual-state cells — Macro metadata (id, owner, resource, value) + Micro 1:1 (geometry, colliders, active entities)
- [x] **WORLD-09**: R-Tree spatial index over cell centroids for fast geospatial queries
- [x] **WORLD-10**: Hybrid spatial system — R-Tree + flecs archetype queries + flat-grid AoI hash documented and benchmarked
- [x] **WORLD-11**: Dynamic Voronoi mutability — player conquest/settlement can redraw borders without rebuilding the index
- [x] **WORLD-12**: `RegionManifest` async streaming protocol — zoom triggers manifest request, not full-world load
- [x] **WORLD-13**: Floating-origin client implementation — eliminate f32 jitter at 1:1 scale
- [x] **WORLD-14**: Camera-vector pre-fetching — predict next-visible regions to avoid pop-in
- [x] **WORLD-15**: Macro↔Micro transition latency budget defined and benchmarked (target: <100 ms physical bake)

### Client & Rendering (CLIENT)

- [x] **CLIENT-01**: Godot 4.5 + `gdext` Rust bindings as the client engine
- [x] **CLIENT-02**: Macro view — top-down 2D minimalist token/chit aesthetic on the Voronoi cell map
- [ ] **CLIENT-03**: Shader-stamped dynamic heraldry on NPC tokens (grayscale mask + RGB enamels)
- [ ] **CLIENT-04**: 2D normal-map dynamic lighting (torches, fires, catapult flames) on flat sprites
- [ ] **CLIENT-05**: Postprocess VFX shaders — Perlin-noise weather, magic distortion, bloom on rituals
- [x] **CLIENT-06**: Hierarchical zoom — Macro chit map ↔ Micro 1:1 physical view
- [ ] **CLIENT-07**: Legion desfragmentation — macro Legion sprite dissolves into individual soldier entities on micro zoom
- [ ] **CLIENT-08**: Optional lightweight 3D micro layer — player-built structures and close-up units instantiated only on camera-frustum intersect
- [x] **CLIENT-09**: SVG parchment-style border rendering via Godot native SVG
- [ ] **CLIENT-10**: Heraldry designer UI — enamels, metals, partitions, charges (unlocked at knight-rank)

### Combat (COMBAT)

- [ ] **COMBAT-01**: Macro combat — Legion-as-single-sprite, abstract numeric resolution by composition + modifiers
- [ ] **COMBAT-02**: Micro tactical sub-map with tick-based initiative timeline
- [ ] **COMBAT-03**: Blind tactical resource allocation — ofensive/defensive postures committed simultaneously by both sides
- [ ] **COMBAT-04**: Manual maneuvers — shieldwalls, fire traps on chokepoints, forest ambushes
- [ ] **COMBAT-05**: Auto-micro AI for tropas (archers retreat when assaulted, etc.) so the player commands at squad/army level
- [ ] **COMBAT-06**: AI hierarchical planner — squad-level objectives → coordinated movement under unified camera framing
- [ ] **COMBAT-07**: Flow-field + boids tactical movement for hundreds of units

### Logistics & Economy (LOGI)

- [ ] **LOGI-01**: Fief grid construction layer (Age of Empires-style cell-by-cell building placement)
- [ ] **LOGI-02**: RimWorld-style priority matrix — N×M priorities × skills per fief, numerical (1=urgent ... 4=low) + left-to-right tiebreak
- [ ] **LOGI-03**: NPC peasant entities with skill components (Agriculture, Masonry, Forge, Carpentry, Transport, Militia) and passion levels
- [ ] **LOGI-04**: Streaming economy — no instant resource conversion. Iron in carts physically moves from mine → forge → depot
- [ ] **LOGI-05**: Mount & Blade-style organic troop recruitment — travel to villages, recruit peasants, train through battles
- [ ] **LOGI-06**: Veteran progression tree — peasant → elite knight or heavy crossbow over many surviving battles

### Politics & Geopolitics (POL)

- [ ] **POL-01**: Influence-map territorial sovereignty — radial decay from castles/towers/armies, net allied-vs-enemy at each cell
- [ ] **POL-02**: Faction borders rendered visually where net sovereignty changes polarity
- [ ] **POL-03**: Feudal contract system — troop levies, taxes, council rights, religion protection, mint rights
- [ ] **POL-04**: Tyranny meter on lieges; over-leonine contracts increase tyranny
- [ ] **POL-05**: Hook (intriga) system — gather information/favors to modify contracts unilaterally without spiking tyranny
- [ ] **POL-06**: Rebellion factions for vassals — secret coordination, sabotage, coups during succession crises
- [ ] **POL-07**: Hybrid warfare — disinformation, sabotage, magical signal-jamming as non-military destabilization vectors

### Characters & Stats (CHAR)

- [x] **CHAR-01**: D&D/Pathfinder-style stat sheet (STR, DEX, CON, INT, WIS, CHA) as SoA ECS components
- [x] **CHAR-02**: Data-driven modifier system — `(target, operator, value)` triples with ADD → MUL → EXP application order
- [x] **CHAR-03**: Derived attributes (HP max, carry capacity, initiative ticks, supply limit) computed from primary stats — no circular derivations
- [ ] **CHAR-04**: Skill progression by use (Sword, Bow, Smithing, Trade, Logistics) — primary stats modulate XP multiplier
- [ ] **CHAR-05**: Class as initial archetype template, not rigid container — switchable via veterancy
- [ ] **CHAR-06**: 3-trait personality system (Ambitious, Honest, Vengeful, Reckless, etc.) → 7-axis behavioral matrix
- [ ] **CHAR-07**: Stress system — acting against your traits accrues Stress → reduces combat efficiency, can trigger Mental Crises
- [x] **CHAR-08**: Markovian per-culture name generator (Nordic/Celtic/Germanic phonetic dictionaries)
- [x] **CHAR-09**: UUID-decoupled identity — visible name vs network ID, no "name taken" friction
- [x] **CHAR-10**: Restricted-syntax naming (alphabetic only, auto-capitalization, no repetition)

### Heraldry & Nobility (HER)

- [ ] **HER-01**: Commoners — first name only, gray neutral tokens, no surname, no arms
- [ ] **HER-02**: Knight-rank threshold unlocks dynastic surname + heraldry designer
- [ ] **HER-03**: Dynastic surname inherited through CK (Character Kill) succession
- [ ] **HER-04**: Heraldry composer — enamels × metals × partitions × charges
- [ ] **HER-05**: Real-time shader propagation of liege's enamels to NPC garrison tokens (instant color-change on vassalage shifts)

### Life Cycle (LIFE)

- [ ] **LIFE-01**: PK (Player Kill) — tactical incapacitation, respawn at Home Anchor with NLR (New Life Rule) amnesia
- [ ] **LIFE-02**: CK (Character Kill) — permanent death, character archived, heir takes over
- [ ] **LIFE-03**: Life-pool reserve (~10–14 months real time) — each PK consumes a fraction
- [ ] **LIFE-04**: Status-multiplier life-pool decay — kings/emperors lose life-pool faster, forces dynastic rotation
- [ ] **LIFE-05**: Sudden-death rule — initiating an extermination assault exposes the agressor to immediate CK on defeat
- [ ] **LIFE-06**: Backdown-breach rule — violating surrender terms voids PK protection, next defeat is CK
- [ ] **LIFE-07**: Dynastic reincarnation — heir inherits lands, surname, arms, dynastic chest, % of skill memory
- [x] **LIFE-08**: Home Anchoring — character bound to a Home cell (rented room, owned house, or fortress chamber)
- [ ] **LIFE-09**: Home Anchor invulnerability — offline characters at home cannot be harmed, robbed, or destroyed

### Asynchronous Roles (ASYNC)

- [ ] **ASYNC-01**: Offline shopkeeper mode — automated buy/sell loop within user-defined price bands
- [ ] **ASYNC-02**: Offline garrison commander — patrol routines, attack-move, retreat-on-superiority
- [ ] **ASYNC-03**: Offline mercenary-for-hire — listed in the local tavern at hourly rates, follows contracting party
- [ ] **ASYNC-04**: Offline quest generator — lord-defined contract templates, server validates completion and pays from offline inventory
- [ ] **ASYNC-05**: Personality-trait-driven offline behavior — high Greed shopkeepers price to max; high Audacity knights take dangerous patrols

### Non-Lord Roles (ROLE)

- [ ] **ROLE-01**: Adventurer/Mercenary — renown progression, escort contracts, bandit-nest clearing, dungeon delving
- [ ] **ROLE-02**: Artisan/Trader — workshop rentals, raw → finished goods, caravan trade between supply/demand cells
- [ ] **ROLE-03**: Soldier of the Line — sworn military service, stable salary, safe veterancy, share of plunder

### Magic (MAG)

- [ ] **MAG-01**: Soul Corruption stat — each cast adds permanent corruption, penalizes CON and CHA
- [ ] **MAG-02**: Life-pool acceleration — mages age faster from corruption
- [ ] **MAG-03**: Ritual sacrifice cost — silver, noble grain, sacred relics, or NPC peasant sacrifice for major rituals
- [ ] **MAG-04**: Interruption backlash — ritual interruption applies devastating effects to the caster and adjacent allies
- [ ] **MAG-05**: Info/fog spells — pierce fog of war in adjacent chunk, regional chat silence
- [ ] **MAG-06**: Logistical/weather spells — fog to slow enemy march, drought to spoil silos
- [ ] **MAG-07**: Structural blessings — palisade durability, sawmill/farm production boost
- [ ] **MAG-08**: Magic transactions are server-deterministic — no per-tick client-side casting effects

### DM/GM Mode (DM)

- [ ] **DM-01**: Restrictive API — no raw console; all actions are resource-gated calls
- [ ] **DM-02**: "Destiny Points" economy — accumulated by elected community DMs / Emperor / Great Archdruid
- [ ] **DM-03**: Quest injection — DM defines a region quest, server propagates to nearby taverns, manages neutral-tax escrow rewards
- [ ] **DM-04**: Localized environmental events — locust plague (-50% harvest), regional brutal winter (frost attrition, blocked passes)
- [ ] **DM-05**: NPC horde coordination — DM picks a strategic target, server computes flow-field march for the horde

### Operations (OPS)

- [ ] **OPS-01**: Worker autoscaling — workers spin up/down based on cell-density load
- [x] **OPS-02**: Observability — per-worker tick budget, AoI cache hit rate, handover latency
- [x] **OPS-03**: Deterministic replay — record-and-replay of tactical battles for bug repro and adjudication
- [ ] **OPS-04**: Async campaign queues — players schedule build orders / marches days in advance for adult-audience compatibility

## v2 Requirements

Deferred to future milestones — important but not blocking the first persistent shipped world.

### Cooperation (COOP)

- **COOP-01**: Weekly server-wide cooperation events (rebuild the great lighthouse, etc.)
- **COOP-02**: Cross-faction objectives that override territorial wars

### User-Generated Content (UGC)

- **UGC-01**: Community heraldry submissions
- **UGC-02**: Player-written knight-order charters and oaths
- **UGC-03**: DM-tool extensibility for community moderators

### Chat & Communication (CHAT)

- **CHAT-01**: Local chat bubbles over characters
- **CHAT-02**: Regional/faction chat channels
- **CHAT-03**: Cross-region courier message system

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Hyperrealistic 3D rendering | Minimalist 2D Macro + optional lightweight 3D Micro is the scaling strategy |
| Rigid hex/square world grid | Adaptive Voronoi inherited from Azgaar respects biome/river/coastline geometry |
| Real-time voice chat | Out of v1 scope; not core to community value |
| Mobile clients | Desktop-first; the simulation density assumes a desktop GPU |
| OOP class hierarchies on the server | Forbidden — pointer-chasing breaks cache performance at million-entity scale |
| Continuous position replication | Forbidden — bandwidth blows up; lockstep transmits logical actions only |
| High-fantasy combat magic (fireballs, lightning bolts) | Magic is ritualistic, slow, costly; no mages on the battlefield |
| Instant resource conversion | Foxhole-style streaming economy is core; no magic instant unit production |
| Free-form heraldry for commoners | Heraldry is a knighthood privilege — visual progression signal |
| Unconstrained offline-player PvP | Home Anchoring invulnerability is non-negotiable; anti-griefing is core to retention |
| Single-node scaling | Cannot host millions of entities on one box — ECW worker cluster mandatory |
| Static zone-boundary servers | Seamless dynamic Voronoi load balancing required to prevent edge-overload at faction borders |

## Traceability

Every v1 requirement maps to exactly one phase. Populated by the roadmapper on 2026-05-27.

| Requirement | Phase | Status |
|-------------|-------|--------|
| INFRA-01 | Phase 1 | Complete |
| INFRA-02 | Phase 1 | Complete |
| INFRA-03 | Phase 1 | Complete |
| INFRA-04 | Phase 1 | Complete |
| INFRA-05 | Phase 3 | Complete |
| INFRA-06 | Phase 2 | Complete |
| INFRA-07 | Phase 1 | Complete |
| INFRA-08 | Phase 1 | Complete |
| INFRA-09 | Phase 7 | Pending |
| INFRA-10 | Phase 7 | Pending |
| INFRA-11 | Phase 3 | Complete |
| INFRA-12 | Phase 7 | Pending |
| WORLD-01 | Phase 1 | Complete |
| WORLD-02 | Phase 1 | Complete |
| WORLD-03 | Phase 1 | Complete |
| WORLD-04 | Phase 1 | Complete |
| WORLD-05 | Phase 1 | Complete |
| WORLD-06 | Phase 1 | Complete |
| WORLD-07 | Phase 1 | Complete |
| WORLD-08 | Phase 1 | Complete |
| WORLD-09 | Phase 1 | Complete |
| WORLD-10 | Phase 3 | Complete |
| WORLD-11 | Phase 3 | Complete |
| WORLD-12 | Phase 3 | Complete |
| WORLD-13 | Phase 3 | Complete |
| WORLD-14 | Phase 3 | Complete |
| WORLD-15 | Phase 3 | Complete |
| CLIENT-01 | Phase 2 | Complete |
| CLIENT-02 | Phase 2 | Complete |
| CLIENT-03 | Phase 4 | Pending |
| CLIENT-04 | Phase 4 | Pending |
| CLIENT-05 | Phase 4 | Pending |
| CLIENT-06 | Phase 3 | Complete |
| CLIENT-07 | Phase 4 | Pending |
| CLIENT-08 | Phase 4 | Pending |
| CLIENT-09 | Phase 2 | Complete |
| CLIENT-10 | Phase 6 | Pending |
| COMBAT-01 | Phase 4 | Pending |
| COMBAT-02 | Phase 4 | Pending |
| COMBAT-03 | Phase 4 | Pending |
| COMBAT-04 | Phase 4 | Pending |
| COMBAT-05 | Phase 4 | Pending |
| COMBAT-06 | Phase 4 | Pending |
| COMBAT-07 | Phase 4 | Pending |
| LOGI-01 | Phase 5 | Pending |
| LOGI-02 | Phase 5 | Pending |
| LOGI-03 | Phase 5 | Pending |
| LOGI-04 | Phase 5 | Pending |
| LOGI-05 | Phase 5 | Pending |
| LOGI-06 | Phase 5 | Pending |
| POL-01 | Phase 5 | Pending |
| POL-02 | Phase 5 | Pending |
| POL-03 | Phase 6 | Pending |
| POL-04 | Phase 6 | Pending |
| POL-05 | Phase 6 | Pending |
| POL-06 | Phase 6 | Pending |
| POL-07 | Phase 6 | Pending |
| CHAR-01 | Phase 1 | Complete |
| CHAR-02 | Phase 1 | Complete |
| CHAR-03 | Phase 1 | Complete |
| CHAR-04 | Phase 4 | Pending |
| CHAR-05 | Phase 4 | Pending |
| CHAR-06 | Phase 6 | Pending |
| CHAR-07 | Phase 6 | Pending |
| CHAR-08 | Phase 1 | Shipped (01-06) |
| CHAR-09 | Phase 1 | Shipped (01-06) |
| CHAR-10 | Phase 1 | Shipped (01-06) |
| HER-01 | Phase 5 | Pending |
| HER-02 | Phase 6 | Pending |
| HER-03 | Phase 6 | Pending |
| HER-04 | Phase 6 | Pending |
| HER-05 | Phase 6 | Pending |
| LIFE-01 | Phase 6 | Pending |
| LIFE-02 | Phase 6 | Pending |
| LIFE-03 | Phase 6 | Pending |
| LIFE-04 | Phase 6 | Pending |
| LIFE-05 | Phase 6 | Pending |
| LIFE-06 | Phase 6 | Pending |
| LIFE-07 | Phase 6 | Pending |
| LIFE-08 | Phase 2 | Complete |
| LIFE-09 | Phase 6 | Pending |
| ASYNC-01 | Phase 6 | Pending |
| ASYNC-02 | Phase 6 | Pending |
| ASYNC-03 | Phase 6 | Pending |
| ASYNC-04 | Phase 6 | Pending |
| ASYNC-05 | Phase 6 | Pending |
| ROLE-01 | Phase 6 | Pending |
| ROLE-02 | Phase 6 | Pending |
| ROLE-03 | Phase 6 | Pending |
| MAG-01 | Phase 6 | Pending |
| MAG-02 | Phase 6 | Pending |
| MAG-03 | Phase 6 | Pending |
| MAG-04 | Phase 6 | Pending |
| MAG-05 | Phase 6 | Pending |
| MAG-06 | Phase 6 | Pending |
| MAG-07 | Phase 6 | Pending |
| MAG-08 | Phase 6 | Pending |
| DM-01 | Phase 6 | Pending |
| DM-02 | Phase 6 | Pending |
| DM-03 | Phase 6 | Pending |
| DM-04 | Phase 6 | Pending |
| DM-05 | Phase 6 | Pending |
| OPS-01 | Phase 7 | Pending |
| OPS-02 | Phase 1 | Complete |
| OPS-03 | Phase 2 | Complete |
| OPS-04 | Phase 6 | Pending |

**Coverage:**
- v1 requirements: 106 total
- Mapped to phases: 106
- Unmapped: 0 ✓

**Per-phase requirement counts:**

| Phase | Count |
|-------|-------|
| Phase 1: ECS Core + Determinism Discipline | 22 |
| Phase 2: Network + Lockstep + Client Bootstrap | 6 |
| Phase 3: Open-World Streaming Infrastructure | 9 |
| Phase 4: Tactical Scale (Macro↔Micro Combat Wedge) | 14 |
| Phase 5: Territorial Sovereignty + Fief Economy | 9 |
| Phase 6: Geopolitical Contracts + Async + Magic + DM | 42 |
| Phase 7: Massification + Launch Polish | 4 |
| **Total** | **106** |

---
*Requirements defined: 2026-05-27*
*Last updated: 2026-05-27 after roadmap traceability mapping*
