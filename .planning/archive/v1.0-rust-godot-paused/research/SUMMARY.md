# Research Synthesis — The Marches

**Synthesized:** 2026-05-27
**Inputs:** PROJECT.md · STACK.md · FEATURES.md · ARCHITECTURE.md · PITFALLS.md
**Net confidence:** MEDIUM-HIGH on foundational stack & patterns; MEDIUM on novel differentiators; LOW on solo-dev feasibility of the literal full-scope vision.

---

## 1. Stack TL;DR

| Concern | Choice | One-line rationale |
|---|---|---|
| Server ECS | **flecs_ecs** (Rust binding to Flecs v4); fallback **bevy_ecs 0.17** crate-only | Archetype + SoA at millions-of-entities scale; native relationships. Flecs alpha is the risk — Bevy is the parachute. |
| Async runtime | **tokio 1.x** | De facto standard; all chosen crates target it. |
| Cluster topology | **Custom ECW on tokio + mpsc (optional ractor)** | No off-the-shelf actor framework matches ECW + Voronoi; workers are *processes*, not in-process actors. |
| Cold persistence | **PostgreSQL 17 + sqlx 0.8** (raw SQL macros) | Async-first; compile-time SQL checks without ORM pain; readable EXPLAIN plans. |
| Hot persistence | **Redis 7.x via fred 10.x** | First-class cluster + live rebalancing — critical because ECW will provoke topology changes. |
| Blob + distributed locks | **MinIO (S3) + Redlock via rslock** | Sufficient for entity-handoff leases; etcd/Consul are overkill. |
| Spatial (mobile AoI) | **flecs queries + custom flat-grid hash** + **loose quadtree** | O(1) update; trivially parallelizable; complements Voronoi cell ownership. |
| Spatial (static) | **kiddo 5.x ImmutableKdTree** | Castles/resources don't move; fastest k-NN in ecosystem. |
| Voronoi (load balancing) | **voronoice 0.3+** (pure Rust Fortune sweep) | Deterministic; no C++ FFI; recompute is rare. |
| Tactical collision | **parry2d 0.17+** | Only mature 2D collision crate in pure Rust. |
| Networking | **quinn 0.11+ (QUIC) + custom lockstep framing** | Lightyear/Naia/GGRS all wrong shape; build lockstep directly. |
| Determinism | **`fixed` 1.x + `ordered-float` + `rand_chacha`** | Float drift across CPUs will destroy lockstep — fixed-point in sim crate is non-negotiable. |
| Concurrency primitives | **crossbeam-channel** (+ crossfire for SPSC hot paths) | Battle-tested defaults. |
| Client engine | **Godot 4.5 + gdext (Rust v0.5)** | Native 2D pipeline, native NORMAL_MAP, native SVG, MIT licensed; shared Rust types client↔server. |
| SVG / Heraldry parsing | **usvg 0.47 / resvg 0.47** | Resolved SVG tree without renderer coupling. |
| Map ingestion | **serde_json + geojson 0.24 + image 0.25 + usvg 0.47** | georust + image-rs standards. |
| Observability | **OpenTelemetry + tokio-tracing + Prometheus + Grafana + Loki** | Day-one dashboards on tick latency P50/P95/P99, archetype count, handoff rate, lock contention, AOI cardinality. |

**Rejected:** Lightyear (Bevy-coupled), Bastion/Lunatic/Actix (wrong topology), Diesel/SeaORM (sync core / hides SQL), redis-rs+deadpool (cluster bolted on), voro_rs (C++ FFI), rstar (rectangle-biased), specs/Legion (abandoned), Unity URP (fake-2D, no first-class Rust, licensing), C# in Godot, SpacetimeDB (vendor lock-in), continuous position replication, any ORM, `HashMap` in sim crate, `rand::thread_rng()`, f32/f64 in lockstep paths.

---

## 2. Features TL;DR

Complexity: **LOW** (<2 dev-weeks) · **MEDIUM** (custom integration) · **HIGH** (multi-month) · **EXTREME** (research-grade).

### Table stakes (missing = audience walks)

| Bucket | Items | Complexity |
|---|---|---|
| World & map | Hand-curated geometry (Azgaar), biomes, day/night, weather, named regions | LOW–MEDIUM |
| Combat | Macro army-as-token, tactical resolution, RPS unit types, sieges, visible casualties | MEDIUM–HIGH |
| Economy | Persistent inventories, extraction→processing chains, P2P trade, caravans, town markets | LOW–MEDIUM |
| Politics | Alliance/hostility, claims, inheritance/succession, tax/levy | LOW–MEDIUM |
| Characters | Creation + cosmetics + stats, skill progression, persistent identity, equipment, encumbrance | LOW |
| Mortality | Death-has-meaning, recoverable default, permadeath ceiling | MEDIUM |
| Identity | Faction colors, nameplates/titles | LOW |
| Magic | *Some* supernatural layer (ritual-only satisfies this) | MEDIUM |
| Async | Logoff doesn't permanently disadvantage; world progresses while offline | MEDIUM–HIGH |
| UI/Access | Keybinds, DPI scaling, **colorblind palettes (heraldry-critical)**, tutorial, text chat, spectator-friendly battles | LOW–MEDIUM |
| Server health | Anti-cheat / server authority, reports/moderation, persistence resilience, status transparency | HIGH (anti-cheat) |

### Differentiators (the wedge)

| Feature | Complexity | Notes |
|---|---|---|
| **Home Anchoring + offline AI roles** | **EXTREME** | The single biggest moat; no competitor has solved offline-griefing AND kept the absent character economically useful. |
| **Zoom-defrag macro↔micro combat** | **EXTREME** | Highest-risk technical differentiator; CK3+TotalWar fusion at MMO scale has no shipped precedent. |
| **Asymmetric mortality (PK ≠ CK, life-pool status multiplier)** | HIGH | Middle path between MO2 (too punishing) and CK3 (single-player). |
| **Asymmetric roles** (Lord / Adventurer / Artisan / Soldier of the Line) | HIGH | Designed asymmetry; reduces "everyone must be a lord" gravity. |
| **Knighthood as visual privilege threshold** | MEDIUM | Heraldry/surname gated; macro-zoom stays legible. |
| **Ritual-only magic with Soul Corruption** | HIGH | Utility/weather/structural only — geopolitical weapon, not DPS. |
| **DM/GM mode w/ Destiny Points API** | HIGH | Resource-gated community moderators inject quests/hordes/events. |
| **Streaming logistics + AoE-style fief building** | HIGH | Foxhole logistics + AoE construction + Voronoi territory. |
| **CK3-style feudal contracts in real-time MP** | HIGH | Vassalage as live multiplayer negotiation (CK3 is turn-based SP). |
| **RimWorld priority matrix at fief level** | MEDIUM | NPC peasant labor automation — solves CK3 delegation fatigue. |
| **Tick-based initiative + blind allocation** | HIGH–MEDIUM | Low-APM tactical depth; commit-then-reveal melee drama. |
| **D&D stat sheets as SoA + modifier system (ADD/MUL/EXP)** | MEDIUM | Depth-of-fiction without runtime cost. |
| **3-trait personality → 7-axis behavior matrix** | MEDIUM | Drives deterministic offline AI (Home Anchoring dependency). |
| **Heraldry shader propagation to NPC livery** | MEDIUM | Liege swap repaints garrison with zero asset cost. |
| **Status-multiplier life-pool decay** | MEDIUM | Forces dynastic rotation among rulers, not commoners. |
| **Async battle scheduling** | HIGH | Adult-audience: schedule Saturday's siege; ticks toward it. |
| **Markovian per-culture name generator + UUID decoupling** | LOW | Solves "Xx_destroyer_xX" AND "name taken" in one mechanic. |

### Anti-features (deliberately NOT building)

3D/hyperrealistic graphics · real-time combat magic · instant resource conversion · free-form heraldry for commoners · open-PvP for offline players · always-online presence required · voice chat (P1-6) · mobile at launch · class-locked progression · continuous position replication · OOP class hierarchies on server · single-server architecture · static zone-boundary servers · PvP kill-on-sight · loot drops from killed players · pay-to-win · twitch-aimed combat · RMT acceptance · combat pets / mount gacha · "kill 10 wolves" quests · auto-resolve-only combat · instanced battles · NPC kingdoms as gameplay equals · daily-login FOMO · hard-reset wipes / seasonal servers · first-person camera · player skybox modding · achievement meta-game.

### P1 launch-critical features
Home Anchoring + offline AI · Zoom-defrag combat · Streaming logistics · Feudal contracts · Influence-map sovereignty · RimWorld priority matrix · Heraldry shader+designer+knighthood gate · Asymmetric mortality · Asymmetric roles · Ritual magic · DM/GM mode · Character creation · Tactical initiative + blind allocation · Persistence + anti-rollback · Anti-cheat · Tutorial · Colorblind/accessibility · Text chat · Player reports · Markets · Weekly cooperation events · Async battle scheduling · Player-authored quest templates.

---

## 3. Architecture TL;DR

### One-liner
Deterministic-tick simulation kernel (Rust + archetype ECS + SoA) sharded across a dynamically rebalanced **Voronoi cluster of worker nodes (ECW)**. State split: **Redis hot ring** (per-tick state, AoI subscriptions, lock leases) + **PostgreSQL cold** (accounts, dynasties, contracts, audit). Clients render minimalist 2D top-down from a delta stream of logical events. Macro Legion sprites desfragment into per-soldier **tactical sub-maps** on zoom; an ad-hoc **Tactical Worker** hosts that combat at higher tick rate. Home-anchored offline players live on a low-tick **Offline-AI Worker tier** with sub-second wake migration.

### Major components

| Tier | Components |
|---|---|
| **Client** | Map renderer · Token/heraldry shader · Tactical sub-map renderer · Local deterministic mirror · UDP+reliable networking |
| **Gateway** | TLS, auth, anti-cheat, AOI subscription router, session pinning · Entity-Locator (UUID→worker, Redis-backed) |
| **Simulation** | Macro Workers (one Voronoi cell each) · Tactical Workers (ephemeral per-battle) · Coordinator (load metrics + seed migration + handoff) · Offline-AI Workers (frozen-warm tier, 0.1–1Hz) |
| **Persistence** | Redis Cluster · PostgreSQL HA · Blob store |

### Data flow (steady state)

1. Client sends **logical inputs** (march, attack, cast ritual) — never positions — via QUIC.
2. Gateway routes to macro worker owning player's UUID.
3. Worker runs deterministic tick at **20Hz macro / 60Hz tactical**; reads/writes ECS memory + Redis only.
4. PostgreSQL touched **only on events** (login/logout, CK/PK, contract commit, knighting, checkpoint) — never in tick loop.
5. Worker publishes AoI-filtered delta stream of logical events back to clients.
6. Voronoi rebalancing on tick boundaries via **two-phase entity handoff** + hysteresis.

### Spatial partitioning hierarchy (complementary, not alternatives)

| Entity class | Structure | Cadence |
|---|---|---|
| Static (buildings, resources) | k-d tree (ImmutableKdTree) | Build once; rebuild on construction |
| Cell ownership (workers) | Dynamic Voronoi | Minutes; on load skew |
| Dense moving (tactical sub-map) | Flat grid hash | Every tick |
| Sparse moving (legions, players, caravans) | Loose quadtree | Per tick with hysteresis |
| Influence map (territory) | Flat grid at Azgaar-cell resolution | Diffusion every 5–10s |
| AOI subscriptions | Redis hash (UUID→cells) | On AOI radius change |

### Recommended build order

| Phase | Deliverable | Exit criterion |
|---|---|---|
| **P1** | ECS Core + SoA + Azgaar import + flat-grid + fixed-point + single-process sim | 1M inert entities ticking deterministically |
| **P2** | Lockstep + delta stream + Godot client + AoI + multi-arch replay CI | 1 server + M clients see each other move; replay byte-identical x86+ARM |
| **P3** | Macro↔micro sprite desfrag + tactical worker spawn + heraldry shader + flow fields | 50v50 fluid + 500v500 stress passes |
| **P4** | Influence map + faction borders + RimWorld priority matrix + fief grid | Players claim land, build fiefs, NPCs follow priorities |
| **P5** | Contracts schema + vassalage + dynasty + Home Anchoring + DM tools + magic | Multi-week political sim works; offline AI roles function |
| **P6** | Coordinator + Voronoi seed migration + two-phase handoff + offline-AI tier + ECW scale | Cluster handles millions of persisted entities |

### Architecture risk-rank (top 10)
1. ECW two-phase entity handoff with Voronoi rebalancing (P6, designed P1)
2. Macro→Tactical state transfer (P3)
3. Archetype fragmentation at scale (P1→forever)
4. Lockstep determinism drift in tactical sim (P2-3)
5. Influence map diffusion + AOI cost (P4)
6. Redis lock contention at faction-war hot zones (P5-6)
7. Offline-AI worker capacity (P5-6)
8. Snapshot/restore correctness across distributed state (P6)
9. Client desync detection (P2)
10. Map import schema drift (P1)

---

## 4. Pitfalls TL;DR — Top 12 with phase mapping

| # | Pitfall | Severity | Phase | One-line prevention |
|---|---|---|---|---|
| 1 | **Chronicles-of-Elyria scope creep** before vertical slice | CATASTROPHIC | P1 (every gate) | Hard-gate P1 on one benchmark; guard Out-of-Scope ruthlessly. |
| 2 | **"Millions" defined as aspiration not spec** | CATASTROPHIC | P1 | Hot/warm/cold stratification (~50k hot, ~500k warm, millions cold) in PROJECT.md before worker design. |
| 3 | **Float / system-order determinism drift** | CATASTROPHIC | P1-2 | `fixed`-crate everywhere; `#![deny(clippy::float_arithmetic)]`; cross-arch (x86+ARM) replay CI from day 1. |
| 4 | **`HashMap` iteration order in sim** | MAJOR | P1-2 | Ban via clippy; use `BTreeMap`/`IndexMap`/seeded-hasher; multi-thread replay CI. |
| 5 | **Archetype migration storm** | MAJOR | P1 (forever) | Sparse storage for marker components; field flags over markers; `archetype_count` dashboard. |
| 6 | **ECW worker authority race — ghost / black-hole entities** | CATASTROPHIC | P1 (token design), P6 (stress) | Two-phase commit + generation tokens on entity IDs + authority gossip + Voronoi hysteresis. Retrofitting in P6 is brutal. |
| 7 | **Voronoi edge-overload re-emerges despite balancing** | MAJOR | P3 design, P6 stress | Rate-limit cell mutations; cap per-worker count + shed low-priority; pre-allocated siege workers; TIDI in the playbook. |
| 8 | **Hot/cold persistence lost updates** | MAJOR | P1 foundation, P6 stress | Write-through for high-stakes events; event-sourcing for contracts; single-writer-per-entity; tested restore. |
| 9 | **Foxhole logistics burnout / strike** | MAJOR | P4-6 | NPC peasants do default logistics; Artisan/Trader is *protagonist*; caravans need escort; anti-hoarding caps. |
| 10 | **Home Anchor exploit surfaces** | MAJOR | P2 (init), P6 (catalog) | Slow disconnect-to-anchor transit; protection cooldown; offline merchant price bounds; anchor in friendly influence only; NLR extends to recent-disconnect intel. |
| 11 | **Combat macro-micro handoff jarring** | MAJOR | P3 | Single-source-of-truth (micro IS authoritative); pre-battle deployment grid; competent tactical AI baseline; probabilistic forecast preview. |
| 12 | **Solo-dev live-service operating cost underestimate** | MAJOR | P4-5 planning, P6 launch | Monthly burn projection from P1; monetization design P4-5; federation-friendly architecture as escape hatch. |

**Honourable mentions:** #13 lock starvation/deadlock (P6) · #14 alpha-clan dominance (P5-6) · #15 M&B veteran-loss quit (P3, P5) · #16 CK3 contracts UI unusable (P5) · #17 tyranny meter punishes active play (P5) · #18 time-zone raid imbalance (P4-6) · #19 DM/GM power abuse (P5) · #20 magic Soul Corruption miscalibration (P5-6) · #21 influence-map tower-spam (P4) · #22 permadeath account abandonment (P5) · #23 heraldry moderation crisis (P5) · #24 minimalism reads cheap (P3) · #27 Godot 4 MMO maturity gaps (P2).

---

## 5. Cross-cutting risks

### 5.1 Determinism is a *whole-stack* constraint
STACK chose `fixed` + `ordered-float` + `rand_chacha`; ARCHITECTURE locked lockstep; PITFALLS flagged this as catastrophic-if-broken. The constraint propagates from compiler flags through ECS scheduler ordering through Postgres flush timing. Multi-arch replay CI is the only honest verification.

### 5.2 Two-phase entity handoff is a hidden P1 dependency
ARCHITECTURE and PITFALLS converge: ECW handoff is a P6 *deliverable* but its prerequisites (entity-ID generation tokens, single-writer discipline, handoff-aware persistence flush) must be **designed into P1**. Retrofitting is months of rework.

### 5.3 Scope-creep risk is amplified by the new Scalar 1:1 spec
PROJECT.md already lists ~40 systems. The Scalar 1:1 spec adds another complexity axis (13,000 km open world, R-Tree, dynamic Voronoi-as-topology, floating origin, micro 3D layer). PITFALLS' team-scaling honest-take applies with extra force.

### 5.4 Home Anchoring is differentiator + exploit surface + offline-AI worker dependency
FEATURES, ARCHITECTURE, and PITFALLS all converge: Home Anchoring is simultaneously (a) the #1 retention moat, (b) the single-biggest unsolved technical-design problem, (c) a complete exploit surface, and (d) the reason for a separate Offline-AI Worker tier. Cannot be parallel-built — comes after personality matrix + persistence + role templates.

### 5.5 Colorblind / heraldry-legibility constraint
FEATURES flagged this; ARCHITECTURE's shader pipeline must accommodate it. Adding a *pattern channel* (stripes/quarters/charges) later is meaningfully harder than designing it in upfront. P3 shader interface dictates whether P5 heraldry is accessible.

### 5.6 Tactical sub-map gates magic Backlash, sieges, and the entire wedge
FEATURES dependency graph and ARCHITECTURE risk-rank #2 both say tactical sub-map is the bottleneck through which the wedge against CK3 routes. Ritual magic needs tactical for interrupt detection; sieges need it for wall topology. P3 is make-or-break.

### 5.7 Scalar 1:1 World Architecture (NEW — flagged for roadmapper)

The new PROJECT.md spec introduces a hierarchical Macro↔Micro architecture at 1:1 scale across 13,000 km with irregular polygon (Voronoi/adaptive) cells. **Research did not get to design around it; implications cross-cut every existing decision:**

1. **R-Tree vs flat-grid tension.** STACK recommended `flecs queries + flat-grid hash` + `kiddo` k-d tree. Scalar 1:1 mandates **R-Tree indexing** as a primary structure. These are not redundant — R-Tree handles rectangular bounding-box / camera-frustum / region-manifest queries; flat-grid is faster for O(1) point-update AOI. **Resolve as complementary layering in early P1**, not pick-one. Add a "spatial indexing architecture spike" to P1.

2. **Voronoi is now load-balancing AND world-topology.** ARCHITECTURE used Voronoi as ECW cell-ownership. PROJECT.md / Scalar 1:1 also uses Voronoi (adaptive polygon) as **world geometry** of cells. Can be one system (worker owns N world-cells) or two (workers own spatial regions independent of cell topology). **Clarification needed before P1 worker code is written** — choice changes handoff protocol, entity-locator schema, rebalancing rules. The "centroid spatial-hashing for clusters" suggests two systems but needs confirmation.

3. **Potential 3D micro layer partially conflicts with "minimalist 2D" pillar.** PROJECT.md Out-of-Scope excludes "3D rendering / hyperrealistic graphics" as scaling strategy. Scalar 1:1's "potential 3D micro layer when camera frustum intersects" reintroduces 3D as a *conditional* layer. STACK chose Godot 4.5 for 2D pipeline strength. **Roadmapper must call this out as unresolved design tension** — either the 3D layer is decoupled (lazy-load, client-only) or STACK/FEATURES assumptions need re-evaluation.

4. **Macro↔micro transition latency budget is cross-cutting.** ARCHITECTURE §7 covers macro-Legion→tactical-sub-map handoff at 50v50–500v500. Scalar 1:1's hierarchical zoom is broader and applies to *all* macro-management views, not just combat. The latency budget must be **defined before tactical combat (P3)** — if sub-second world-wide is required, streaming infrastructure is a P2 deliverable, not P3 or P6.

5. **Floating origin, camera-vector prefetch, RegionManifest streaming, dynamic-Voronoi-without-breaking-spatial-index** are new requirements not covered by existing research. They likely warrant **a dedicated P2.5 "open-world streaming infrastructure" phase** sitting between Network and Tactical.

---

## 6. Roadmap implications

### 6.1 Suggested phase count: **7 phases** (not 6)

Insert a dedicated open-world streaming phase between Network and Tactical so camera-frustum prefetch / floating-origin / RegionManifest / R-Tree-layer infrastructure exists before zoom-defrag combat depends on it.

### 6.2 Suggested phase structure

| # | Phase | Rationale | Key features | Pitfall focus |
|---|---|---|---|---|
| **P1** | **ECS Core + Determinism Discipline** | Hard gate: nothing else exists until 1M inert entities tick deterministically with Azgaar loaded. Establishes archetype hygiene, fixed-point, ban-`HashMap`, **entity-ID generation tokens designed in**, hot/warm/cold stratification, observability dashboards live. | Rust ECS + SoA, Azgaar import, flat-grid + k-d tree, fixed-point math, deterministic RNG, archetype-stats dashboard, entity-ID generation tokens, hot/warm/cold stratification. | #1 #2 #3 #4 #5 #6 |
| **P2** | **Network + Lockstep + Client Bootstrap** | Lock the protocol. Multi-arch replay CI is exit criterion. Custom Rust networking via gdext (do NOT rely on Godot HighLevelMultiplayer). | quinn QUIC + custom lockstep framing, AoI subscription, Godot 4.5 + token rendering, deterministic mirror, multi-arch replay CI, basic Home Anchoring transit. | #3 #27 #10 #6 |
| **P2.5** | **Open-World Streaming Infrastructure** *(NEW)* | Resolve R-Tree + flat-grid layering; resolve Voronoi-as-load-balancing-vs-topology; commit to macro↔micro transition latency budget. | RegionManifest spec + async streaming, R-Tree layer, floating origin, camera-vector prefetcher, Voronoi cell topology decoupled (or one-system declaration), latency budget defined. | 5.7.1, 5.7.2, 5.7.4 |
| **P3** | **Tactical Scale (Macro↔Micro Combat Wedge)** | Highest-risk architectural seam. 500v500 stress test is exit criterion. Tactical AI competence baseline required. Heraldry shader must reserve colorblind pattern channel. Trailer-quality screenshots by phase end. | Sprite desfrag macro↔micro, Tactical Worker spawning, heraldry shader (with colorblind pattern channel), flow fields + boids, tick-based initiative, blind allocation with forecast, pre-battle deployment grid. **Resolve 3D-micro-layer tension here or defer explicitly.** | #11 #15 #24 #5 (5.7.3) |
| **P4** | **Territorial Sovereignty + Fief Economy** | Gameplay is feature-complete for closed alpha. Tower-spam solved with cost scaling + supply + capital-connection rule. Activity-gated build times (not pure elapsed). Logistics burnout mitigations at start. | Influence-map diffusion, faction borders + claims, RimWorld priority matrix, fief construction grid, basic markets/order books, streaming logistics (caravans, chains), NPC peasants do default logistics. | #9 #16 #17 #21 #28 |
| **P5** | **Geopolitical Contracts + Async + Magic + DM** | The political simulator is whole. Contracts UI must be templates + consequence preview + hooks-visible. Home Anchoring offline AI ships with kill-switch criteria. DM tools ship with public audit + dynasty-isolation + recall. Heraldry is constrained vocabulary. CK ships with real heir-as-protagonist beforehand. | Vassalage / feudal contracts, tyranny + rebellion, status-multiplier life-pool + CK + heir, asymmetric roles wired, **offline AI roles (the moat)**, ritual magic, DM/GM + Destiny Points, player-authored quest templates, stress + personality AI, reports/moderation, colorblind pass, hooks/intrigue, async battle scheduling. | #8 #14 #16 #17 #18 #19 #20 #22 #23 #25 |
| **P6** | **Massification + Launch Polish** | Production-ready. Two-phase handoff at scale, TIDI, weekly events, sieges with full wall topology, replay infra, monetization executing. **Explicitly conditional on P1–5 success AND team scaling.** | Coordinator + Voronoi seed migration, two-phase handoff at multi-worker stress, offline-AI worker tier, TIDI fallback, weekly events, full sieges with breach, spectator/replay, ECW horizontal scale, observability hardening. | #6 #7 #8 #10 #12 #13 #26 |

### 6.3 Research flags per phase

| Phase | Needs `--research-phase`? | Why |
|---|---|---|
| P1 | **NO — well-documented** | STACK + ARCHITECTURE + PITFALLS converge clearly; execution discipline > more research. |
| P2 | **YES** | Custom Rust networking via gdext + multi-arch determinism CI + Godot 4.5 prediction is underspecified. |
| **P2.5** | **YES — high priority** | Entirely new from Scalar 1:1 spec. R-Tree vs flat-grid, floating origin, RegionManifest schema, Voronoi-topology vs balancing, latency budget. |
| P3 | **YES** | Macro↔micro state transfer, tactical AI baseline, blind-allocation forecast math, 3D-micro-layer resolution. |
| P4 | **YES** | Influence-map cost curve (#21), logistics burnout tuning (#9), build-time formula (#28), RimWorld matrix UI. |
| P5 | **YES — broadest** | Contracts UI (#18), offline AI personality→behavior, DM tool design (#20), magic calibration (#22), CK narrative (#23), heraldry vocabulary (#25). |
| P6 | **YES** | Two-phase handoff details, TIDI, snapshot/restore at distributed scale, monetization, live-ops budget (#26). |

### 6.4 Solo-feasibility framing

Adopt the PITFALLS three-tier framing explicitly in the roadmap:
1. **P1–P2 vertical slice** (6–12 months solo): single-node Rust + Godot + lockstep + 10k entities + 2-player coop + Azgaar import. Proves technical core.
2. **P1–P5 small-server feudal sandbox** (18–36 months solo): 50–200 concurrent players, single-node ECS, internal Voronoi-as-topology only (no multi-worker), full politics + construction + simplified combat. Shippable as Early Access "feudal RimWorld MMO-lite."
3. **P6 full vision** (3–5+ years, team of 3–15): conditional on P1–5 success AND team scaling.

Architectural choices preserve the option to scale; the **shipped game** targets the small-server tier.

### 6.5 Kill-switch criteria

- **P1:** N months elapsed without 1M-inert-entity benchmark → pivot to single-server 1000-entity design.
- **P3:** 500v500 stress test fails after best-effort → cap tactical at 50v50 max and ship.
- **P5:** Home Anchoring offline AI demonstrates research-grade un-shippability → revert to "offline = invulnerable static token, no AI roleplay."
- **P6:** Solo/small-team cannot reach ECW multi-worker correctness → ship as single-node small-server, market accordingly.

---

## 7. Confidence assessment

| Area | Confidence | Notes |
|---|---|---|
| Stack (server async + persistence + spatial + map ingest) | **HIGH** | Industry standards, multiple confirmations. |
| Stack (Godot 4.5 + gdext) | **MEDIUM** | v0.5 stable but recent; 10k+ animated tokens ceiling unproven — P1 stress test required. |
| Stack (flecs_ecs alpha) | **MEDIUM** | Alpha risk; bevy_ecs 0.17 fallback documented. |
| Features (table stakes + anti-features) | **HIGH** | Verified against shipped competitors. |
| Features (differentiators) | **MEDIUM** | Home Anchoring AI, zoom-defrag, DM Destiny Points lack shipped precedent. |
| Architecture (ECS + spatial + persistence) | **HIGH** | Bevy/Flecs/Unity DOTS + SpatialOS docs. |
| Architecture (ECW + Voronoi + two-phase handoff) | **MEDIUM-HIGH** | SpatialOS, EVE, BigWorld validate the pattern. |
| Architecture (macro↔tactical handoff) | **MEDIUM** | Novel-ish; ephemeral-worker precedent exists (WoW dungeon servers). |
| Pitfalls (architectural) | **HIGH** | Verified against post-mortems + engine internals. |
| Pitfalls (game-design: logistics burnout, alpha-clan, CK abandonment) | **MEDIUM** | Cited from comparable titles; needs beta calibration. |
| Solo-dev feasibility of literal full vision | **LOW (confident NO)** | Chronicles of Elyria failed with $8M + team. |
| Scalar 1:1 World integration | **LOW** | Spec landed after research; tensions identified, not resolved. P2.5 research needed. |

### Gaps for roadmapper

1. R-Tree + flat-grid spatial layering — define complementary roles in P1/P2.5.
2. Voronoi-as-load-balancing vs world-topology — one system or two? Decide in P1.
3. 3D micro layer vs "minimalist 2D" pillar — when activates? Server-aware or client-only? Resolve P3 or defer.
4. Macro↔micro transition latency budget — define in P2.5.
5. Hot/warm/cold entity stratification — specific target counts not in PROJECT.md; add in P1.
6. Monetization model — define by P4-5 to inform launch ops (#26).
7. Server-wipe vs eternal-world contract — decide before P5 dynasty mechanics.
8. Federation/regional-server escape hatch — design space if single global server proves infeasible (#17).

---

*Synthesis for: The Marches — massively-multiplayer interactive world simulator*
*Synthesized: 2026-05-27*
