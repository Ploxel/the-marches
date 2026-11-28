# Architecture Research — The Marches

**Domain:** Massive-scale persistent MMO simulator (single-shard, feudal sandbox)
**Researched:** 2026-05-27
**Confidence:** MEDIUM-HIGH overall (HIGH for ECS/spatial/persistence patterns from official docs and academic literature; MEDIUM for novel ECW Voronoi handoff specifics, which are an active research area — Improbable/SpatialOS, CCP/EVE, and Foxhole/Siege Camp are the strongest precedents but none publishes full internals)

---

## 0. Architecture One-Liner

The Marches is a **deterministic-tick simulation kernel** built in Rust with archetype ECS + SoA component storage, sharded across a **dynamically rebalanced Voronoi cluster of worker nodes (ECW)** that own ownership of spatial cells and the entities inside them. State lives in two tiers: a **Redis hot ring** (per-tick simulation state — positions, intents, AOI subscriptions, lock leases) and **PostgreSQL cold storage** (accounts, dynasties, contracts, audit log, snapshots). Clients render a minimalist 2D top-down view from a **delta stream of logical events** (lockstep-style), and **macro Legion sprites desfragment into per-soldier tactical sub-maps** when a player zooms in — at which point a **tactical worker** is spawned ad-hoc to host that combat instance. **Home-anchored offline players** sit in a frozen-warm tier with cheap idle ticks until reactivation.

The hardest line in the architecture: **the seam between Redis and the simulation tick must never block.** All cross-worker authority transfers happen out-of-band on tick boundaries via two-phase entity handoff; Redis is treated as a coordination ledger, not a database in the simulation loop.

---

## 1. System Overview

### High-level layering

```
┌──────────────────────────────────────────────────────────────────────────┐
│                              CLIENT TIER                                  │
│  ┌────────────────┐  ┌────────────────┐  ┌────────────────┐              │
│  │ Map Renderer   │  │ Token/Heraldry │  │ Tactical Sub-  │              │
│  │ (heightmap +   │  │ Shader Graph   │  │ Map Renderer   │              │
│  │ biome + SVG    │  │ (mask + RGB    │  │ (50v50→500v500,│              │
│  │ border layers) │  │ enamels)       │  │ Normal Maps)   │              │
│  └────────┬───────┘  └────────┬───────┘  └────────┬───────┘              │
│           │                   │                   │                       │
│  ┌────────┴───────────────────┴───────────────────┴───────┐              │
│  │ Local Deterministic Mirror (predicts macro tick,         │              │
│  │ replays from server-authoritative input stream)          │              │
│  └────────────────────────────┬─────────────────────────────┘              │
└───────────────────────────────┼─────────────────────────────────────────┘
                                │  Lockstep input + delta stream
                                │  (UDP + reliable channel, ~2-8 KB/s/player)
┌───────────────────────────────┼─────────────────────────────────────────┐
│                          GATEWAY TIER                                    │
│  ┌────────────────────────────┴───────────────────────────┐              │
│  │ Edge Gateways (TLS terminate, auth, anti-cheat,         │              │
│  │ session pinning, AOI subscription router)               │              │
│  └────────────────────────────┬───────────────────────────┘              │
│                               │ Routed by entity-locator service           │
│                               │ (which worker owns this player right now?) │
└───────────────────────────────┼─────────────────────────────────────────┘
                                │
┌───────────────────────────────┼─────────────────────────────────────────┐
│                    SIMULATION TIER (ECW workers)                         │
│  ┌─────────────────┐  ┌──────┴──────────┐  ┌──────────────────┐         │
│  │ Macro Worker A  │  │ Macro Worker B  │  │ Macro Worker C   │         │
│  │ (Voronoi cell)  │◀▶│ (Voronoi cell)  │◀▶│ (Voronoi cell)   │         │
│  │ - Archetype ECS │  │ - Archetype ECS │  │ - Archetype ECS  │         │
│  │ - Influence map │  │ - Influence map │  │ - Influence map  │         │
│  │ - AOI publisher │  │ - AOI publisher │  │ - AOI publisher  │         │
│  └────────┬────────┘  └────────┬────────┘  └─────────┬────────┘         │
│           │                    │                     │                   │
│  ┌────────┴────────────────────┴─────────────────────┴────────┐         │
│  │ Tactical Workers (ephemeral, spawned per active battle)     │         │
│  │ - Owns sub-map physics + tick-based initiative for one fight │         │
│  └────────────────────────────┬───────────────────────────────┘         │
│                               │                                          │
│  ┌────────────────────────────┴───────────────────────────────┐         │
│  │ Coordinator / Load Balancer (Voronoi point mover)           │         │
│  │ - Watches per-worker CPU/entity-density metrics             │         │
│  │ - Migrates Voronoi seed points; orchestrates handoff        │         │
│  └────────────────────────────┬───────────────────────────────┘         │
│                               │                                          │
│  ┌────────────────────────────┴───────────────────────────────┐         │
│  │ Offline / Home-Anchored Tier (low-tick AI workers)          │         │
│  │ - Frozen-warm entities; long-tick AI (1 tick/sec or less)    │         │
│  └────────────────────────────┬───────────────────────────────┘         │
└───────────────────────────────┼─────────────────────────────────────────┘
                                │
┌───────────────────────────────┼─────────────────────────────────────────┐
│                       PERSISTENCE TIER                                   │
│  ┌─────────────┐  ┌────────────────┐  ┌───────────────────────────┐      │
│  │ Redis Cluster│  │ PostgreSQL HA  │  │ Blob Store (S3-compatible)│      │
│  │ - Hot state  │  │ - Accounts     │  │ - World snapshots         │      │
│  │ - Locks      │  │ - Dynasties    │  │ - Replay logs             │      │
│  │ - Pub/sub    │  │ - Contracts    │  │ - Map source assets       │      │
│  │ - AOI index  │  │ - Audit / WAL  │  │                           │      │
│  └─────────────┘  └────────────────┘  └───────────────────────────┘      │
└──────────────────────────────────────────────────────────────────────────┘
```

### Component responsibility table

| Component | Owns | Talks to | Lifetime |
|-----------|------|----------|----------|
| **Map Renderer** | Static terrain mesh, biome shader uniforms, border vector layer | Token Renderer, Tactical Renderer | Client process |
| **Token/Heraldry Shader** | Per-entity sprite draw; reads grayscale mask + RGB enamel; allegiance updates | Lockstep mirror, AOI subscription | Client process |
| **Tactical Sub-Map Renderer** | Per-soldier sprite, normal maps, initiative timeline UI | Tactical Worker (via gateway) | Per-battle |
| **Local Deterministic Mirror** | Predicts macro ticks from input stream; reconciles on server delta | Gateway | Client process |
| **Edge Gateway** | TLS, auth, anti-cheat handshake, AOI subscription registry, routing | Entity-Locator, Workers | Service |
| **Entity-Locator** | "Which worker owns this UUID right now?" — Redis-backed lookup | Gateway, Coordinator | Service |
| **Macro Worker** | Owns one Voronoi cell: archetype ECS, influence maps, AOI publishing, tick loop | Other workers (handoff), Redis (hot state), Coordinator (load metrics) | Long-lived, migratable |
| **Tactical Worker** | Owns one ephemeral combat sub-map; tick-initiative scheduler; outputs macro-resolution | Spawning macro worker (for state snapshot in/out) | Battle duration only |
| **Coordinator** | Voronoi seed point placement; load metrics; handoff orchestration; failover | All workers, Redis, blob store | Service (HA pair) |
| **Offline-AI Worker** | Frozen-warm entities; cheap behaviors (shopkeeping, patrols, garrison logic) | Macro workers (on player return) | Long-lived, lower priority |
| **Redis Cluster** | Hot per-tick state, distributed locks, AOI indices, pub/sub for handoff coordination | Workers, Gateways, Coordinator | Persistent infra |
| **PostgreSQL HA** | Cold authoritative state: accounts, dynasties, contracts, audit log, snapshots metadata | Workers (at tick boundaries only), Coordinator | Persistent infra |
| **Blob Store** | World snapshots, replay logs (for desync debug), Azgaar source assets | Workers (snapshot writes), Coordinator (restore), DevOps | Persistent infra |

---

## 2. ECS Topology (archetype + SoA at component level)

### Recommendation

**Archetype-based storage with SoA at the component level**, with a small allowlist of **sparse-set components** for rare/short-lived markers (e.g., `IsBleeding`, `StressCrisis`, ritual concentration flags).

| Concern | Choice | Rationale |
|---------|--------|-----------|
| Primary storage | Archetype (table per unique component combination) | Cache-friendly sequential iteration is the dominant workload at millions of entities. Bevy, Flecs, Unity DOTS all converged here. |
| Component layout | SoA at component level (one contiguous array per component type per archetype) | SIMD-friendly; matches Rust's ownership model cleanly; aligns with the design doc's chosen approach. |
| Sparse-set use | Rare, transient marker components | Sparse-set avoids archetype churn for components added/removed every few ticks. But note Bevy currently still changes archetype on sparse component add/remove — `evenio` and `hecs` handle this differently. |
| AoS | **Forbidden in core simulation hot path** | Field interleaving destroys autovectorization at scale. AoS is acceptable in serialization layers only. |
| Field-level SoA | Reserved for vectorized hot paths (positions, influence sums) | Where SIMD on a single field-axis (e.g., all X coords) dominates a system, split that field out. |

### Archetype design guidance

Group components by **co-mutation lifetime**, not by domain. A `Position` and `Velocity` that mutate together should share an archetype. A `Heraldry` blob that's read-mostly belongs in its own archetype slice or a separate read-mostly table.

**Suggested archetype families (illustrative):**

- `Soldier`: `Position`, `Velocity`, `Health`, `StatSheet`, `EquipmentSlot`, `AllegianceUUID`, `MoraleState`
- `NPCPeasant`: `Position`, `TaskPriorityMatrix`, `Skills`, `StatSheet`, `HomeAnchor`
- `OfflinePlayer`: `Position`, `OfflineRole`, `HomeAnchor`, `Invulnerable`, `Inventory` — placed on the **offline-AI worker**, ticked at ~1Hz
- `Building`: `Position`, `BuildingType`, `Owner`, `Durability` — read-mostly, lives in static spatial index (k-d tree)
- `Legion`: macro composite — `Position`, `CompositionRoster`, `MoraleAverage`, `MarchOrder` — desfragments into individual `Soldier` archetypes when zoomed into
- `InfluenceSource`: `Position`, `InfluencePower`, `InfluenceRadius`, `FactionUUID`

### Risk

**Archetype fragmentation** is the most likely silent killer. If 100k entities each have slightly different component sets, you get 100k tiny archetype tables and cache locality dies. Mitigation: keep "optional" components in shared tag archetypes; promote frequently co-occurring component pairs into formal archetypes. Build an archetype-stats observability dashboard from day one of Phase 1.

---

## 3. Worker Distribution (ECW + adaptive Voronoi)

### Pattern: dynamic Voronoi spatial partitioning with hysteresis

Each macro worker owns one Voronoi cell defined by a seed point in world space. Entities at coordinate `(x,y)` are owned by the worker whose seed is nearest (Manhattan or Euclidean — Manhattan is simpler and matches SpatialOS's choice).

A **Coordinator service** continuously monitors per-worker load (entity count, tick cost, AOI fan-out) and migrates seed points incrementally — moving a seed by a small delta shrinks one worker's region and expands a neighbor's. This naturally redistributes load at faction borders without manual zone redrawing.

```
                ╔═══════════════════════════════════╗
                ║   COORDINATOR (load balancer)     ║
                ║   - Reads load metrics from Redis ║
                ║   - Moves Voronoi seed points     ║
                ║   - Triggers entity handoffs      ║
                ╚════════════════╤══════════════════╝
                                 │ Adjusts seeds; signals handoff
                                 ▼
   ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
   │  Worker A (seed)   │  │  Worker B (seed)   │  │  Worker C (seed)   │
   │  ◯ Voronoi cell    │◀▶│  ◯ Voronoi cell    │◀▶│  ◯ Voronoi cell    │
   │  Entities: 12,000  │  │  Entities: 45,000  │  │  Entities: 8,000   │
   └─────────┬──────────┘  └─────────┬──────────┘  └─────────┬──────────┘
             │                       │ (overloaded — battlefront)        │
             └───────── adjacency ───┴───────────────────────────────────┘
                        graph (peer-to-peer entity handoff)
```

### Authority transfer protocol (two-phase handoff)

When a Voronoi boundary shifts and entity E crosses from Worker A to Worker B:

1. **Phase 1 (lease):** A marks E as "handoff-pending" in Redis with a short TTL lease. A keeps simulating E. A serializes E's full archetype slice into a Redis hash.
2. **Phase 2 (commit):** B reads E's serialized state, instantiates it in its local ECS, acks to A. A removes E from its local ECS, releases the lease. The Entity-Locator's UUID→worker mapping is updated atomically.

During the lease window (typically one tick), gateways may route messages addressed to E to either A or B — both handle them idempotently using the lease as a fence. This is **SpatialOS-style hysteresis**, which CCP and Improbable both confirm is essential to avoid "authority thrashing" when entities pass back and forth across a boundary on tick edges.

### Avoiding edge-overload at faction-border hotspots

The classic failure mode (EVE TIDI at fleet pile-ups; SpatialOS death-spiral at zone seams) is **a single worker becoming a hotspot because all the entities cluster near its center**, with the Voronoi adapter unable to subdivide further.

Three mitigations, in order of cost:

1. **Density-aware seed seeding.** Coordinator inserts new seed points (spawn a new worker) when local density crosses a threshold. The new worker takes a chunk of the hot region.
2. **Time-dilation fallback (EVE's TIDI).** If load still exceeds capacity, drop simulation tick rate on the overloaded cell (e.g., 30Hz → 10Hz → 5Hz). Players continue to play, just slower. This is preferable to a hard cap or crash.
3. **Macro-only mode at saturation.** If 5,000 individual soldiers fight on one cell, **stop simulating individuals** in that cell and keep them as macro-Legion abstractions until zoom-in is requested.

### Build implication

You cannot test ECW until you have at least two workers and the Coordinator's handoff path. **The minimum-viable-cluster (MVC) for Phase 6 is 3 workers + 1 coordinator** — three so you can test interior-cell stability (not just edge cases), one to migrate.

---

## 4. Spatial Partitioning Hierarchy

The design doc lists flat-grid, quadtree, k-d tree, and Voronoi. These are **complementary, not alternatives**. Use the right structure for the right entity class.

| Entity class | Structure | Update cadence | Use |
|--------------|-----------|----------------|-----|
| **Static (buildings, resources, fortifications)** | k-d tree | Built once at world load; rebuilt only on construction/destruction | Nearest-neighbor queries for "is there a wall between A and B?", influence map propagation source lookup |
| **Cell ownership (workers)** | Dynamic Voronoi (one seed per worker) | Updates when Coordinator moves a seed (~minutes) | Authority routing |
| **Dense moving entities (soldiers in a battle)** | Flat grid (hash) at sub-map resolution | Every tick | Collision detection, target acquisition in tactical sub-map |
| **Sparse moving entities (legions, players, caravans on world map)** | Quadtree (loose quadtree, rebuilt incrementally) | Per tick (with hysteresis to avoid thrashing on grid boundaries) | AOI queries: "what's near this player?" |
| **Influence map** | Flat grid at world-cell resolution (1 cell ≈ 1 Azgaar cell) | Diffusion pass every N ticks (e.g., 5-10s real time) | Territory ownership, faction borders |
| **AOI subscription index** | Hash (entity UUID → set of cells they subscribe to) in Redis | On AOI radius change | Server→client delta routing |

### Static vs dynamic — keep them in **separate trees**

Conflating them is a common mistake. A k-d tree rebuilt every tick for moving entities is a famous antipattern (search results confirm: "Quadtrees are very bad with moving objects"). Conversely, a flat grid wastes memory on static terrain features that you'll query a thousand times for every update. Have one static structure that builds once and one dynamic structure that updates per-tick.

---

## 5. Persistence Boundary (Redis hot ↔ PostgreSQL cold)

### What lives where

| State | Tier | Write cadence | Read cadence |
|-------|------|---------------|--------------|
| **Per-tick entity position, velocity, intent** | Redis (or worker-local; Redis only for cross-worker visibility) | Every tick (in-memory; flush to Redis only at AOI/handoff boundaries) | Tick boundaries |
| **AOI subscriptions** | Redis (sorted sets keyed by spatial cell) | On subscribe/unsubscribe | Every server-→client delta |
| **Distributed locks (entity handoff, contract negotiation)** | Redis (with TTL leases — NEVER unbounded) | On lock acquire/release | Acquire path only |
| **Influence map current values** | Redis (one key per cell) + worker-local cache | Every diffusion pass | Border calc, AOI |
| **Snapshot of world state for crash recovery** | Redis RDB snapshot + blob backup every 5-15 min | Periodic | Recovery only |
| **Player accounts, auth, payment** | PostgreSQL | On signup/login/payment | Login |
| **Dynasties (lineage, inheritance, soul memory)** | PostgreSQL | On CK / inheritance event | Character creation, succession |
| **Feudal contracts** | PostgreSQL | On contract creation/modification | Contract enforcement at tick boundaries (cached in Redis) |
| **Heraldry definitions** | PostgreSQL (canonical) + Redis (rendered uniform cache) | On knighting / sigil edit | Sprite shader lookup |
| **Audit log (kills, PK/CK events, contract breaches)** | PostgreSQL (append-only) | On event | Forensics, replay |
| **Replay logs (for desync debugging)** | Blob store | Continuously, streaming | Debug only |
| **Map source assets (Azgaar JSON/PNG/SVG/GeoJSON)** | Blob store | Once at world creation; on hot-reload | World boot, map edits |

### The "transactional simulation" trap

The most dangerous antipattern in MMOs: treating every simulation tick as a database transaction. **Never** put PostgreSQL inside the tick loop. The tick loop reads from in-memory ECS state and writes to Redis (or just worker-local memory) at most. PostgreSQL is updated **only at well-defined events**:

- Player login/logout (read account; write last-seen)
- CK / PK / death event (write audit log entry)
- Contract negotiation commits (write contract row)
- Knighting / heraldry edit (write dynasty row)
- Periodic checkpoint (write snapshot metadata; actual snapshot goes to blob)

In normal play, **most ticks touch PostgreSQL zero times**.

### Lock discipline

Distributed locks in Redis must:
- Always have a TTL (Redlock pattern, or single-instance with TTL — single-instance is fine for one cluster)
- Be held for less than one tick worth of time, ideally
- Be released on worker death (TTL handles this implicitly)
- Be named by entity UUID, not by spatial coordinate (so they survive Voronoi migration)

---

## 6. Network Protocol (deterministic lockstep adapted for MMO scale)

The design doc commits to lockstep determinism. **Pure lockstep doesn't scale to MMOs** (search confirms this — multiple sources state "you'll never see an MMO networked this way" using pure lockstep). The right adaptation is:

### Hybrid model: server-authoritative deterministic ticks + delta replication

- **Server is authoritative.** It runs the simulation at fixed tick rate (proposed: 20Hz macro, 60Hz tactical sub-map during battle).
- **Clients send inputs**, not positions. Inputs are logical: "march here", "attack target UUID", "cast ritual X". Bandwidth-trivial.
- **Server sends deltas filtered by AOI.** Only changes within the player's area of interest. No continuous position replication — only events: spawn, despawn, move-to-cell, allegiance-change, sprite-stamp-change.
- **Determinism is enforced where it matters: the tactical sub-map.** Within a tactical battle, the simulation is reproducible from initial state + input log. This enables replay, desync detection, and rollback for late-arriving inputs.
- **Macro layer is NOT pure-determinism-replicated.** Macro layer is server-authoritative with state diffs. Client can predict trivially (one tick ahead) and reconcile.

### Bandwidth budget

| Phase | Per-player bandwidth target | Mechanism |
|-------|---------------------------|-----------|
| Quiet (peasant in a village) | 0.5–2 KB/s | AOI delta-only; mostly heartbeat |
| Macro travel (riding across map) | 2–8 KB/s | Quadtree AOI radius expands; more entities visible as macro tokens |
| Macro battle observer (Legion sprites) | 4–12 KB/s | Higher entity churn but tokens are cheap |
| Tactical sub-map (50v50) | 20–40 KB/s | All 100 soldiers ticking at 60Hz; per-soldier deltas |
| Tactical sub-map (500v500 stress) | 80–150 KB/s | Aggressive culling required; LOD downgrade for distant soldiers |

### Rollback policy

- **Macro:** No rollback. Server is authoritative; client reconciles or snaps. Players don't care about 50ms reaction time on a macro march order.
- **Tactical:** Bounded rollback (≤200ms / ≤12 ticks at 60Hz) for inputs that arrive late. This is GGPO-style behavior, scoped to the small entity count of one battle.

### Snapshot intervals

- **Macro state snapshots:** Every 30s, written to Redis. Every 5 minutes, persisted to blob. This is the recovery point objective.
- **Tactical state snapshots:** On battle start, on tick 0; on battle end, persist resolution to spawning macro worker.

---

## 7. Macro/Micro Combat Handoff

### Trigger

Player zooms past a threshold (e.g., camera altitude < X) while focused on a Legion. Client sends `RequestTacticalView(legion_uuid, viewer_uuid)` to gateway.

### State to migrate

1. Both Legions' **CompositionRoster** (counts of each unit type, veteran levels, equipment loadouts).
2. Macro position and movement vectors (translate into tactical sub-map initial deployment).
3. Terrain tile under the Legion (heightmap chunk + biome cell — drives the tactical sub-map's geometry).
4. Influence-map values at this cell (modifier on starting morale).
5. Weather/visibility from macro simulation.

### Where the sub-map lives

**A dedicated Tactical Worker, spawned on demand.** Reasoning:

- A macro worker handling 50k entities cannot afford to ALSO run a 500v500 high-tick-rate tactical sim — that's a 1000x density spike on one cell.
- Spinning up a dedicated Tactical Worker isolates the load, allows higher tick rates (60Hz) without affecting macro tick (20Hz), and contains the bandwidth hot zone.
- On battle end, Tactical Worker computes outcomes (survivors, casualties, veteran XP, equipment damage, terrain scarring) and writes them back to the originating macro worker, which updates the Legion archetype.

### Handoff timing

Macro tick continues at normal rate for non-combatants. The Legion itself is marked "in-tactical-mode" — its macro position is frozen for the battle duration. Other macro entities see a stationary Legion icon (mid-battle) until resolution.

### Risk

The **macro-tactical state diff is the highest-risk component in the architecture** because it requires bidirectional reconciliation between two different simulation models (numeric matrix vs spatial physics). Design rule: **the Tactical Worker's output schema is a strict subset of the Legion's input schema** — anything the tactical sim can change (counts, veteran levels, equipment durability, position drift) must round-trip cleanly. New tactical-only state (e.g., individual soldier names) is **discarded** at battle end.

---

## 8. Async Player Runtime ("Home Anchoring")

### Topology

Offline players live on **dedicated Offline-AI Workers**, NOT on the Voronoi macro workers. Rationale:

- Macro workers are tuned for high-throughput, high-frequency entity updates. Offline entities tick at 1Hz or slower — different optimization regime.
- Isolating offline AI means a flood of new logins (peak hours) doesn't tank macro tick rates.
- Reactivation = entity migration from Offline-AI worker to the appropriate macro Voronoi worker (same two-phase handoff protocol as Section 3).

### Tick rates

| State | Tick rate | What runs |
|-------|-----------|-----------|
| Home-anchored, idle (sleeping NPC) | 0.1 Hz (every 10s) | Status decay, environment polling |
| Home-anchored, shopkeeping | 0.5 Hz | Price updates, transaction queue processing |
| Patrol / garrison commander | 1 Hz | Path advance, detect-threats query |
| Quest-giver | Event-driven (no fixed tick) | Wakes on player interaction |

### Wake-up flow

1. Player logs in via gateway.
2. Entity-Locator: "Player UUID lives on Offline-AI Worker #3."
3. Macro Coordinator: "Player's home anchor is in Voronoi cell B. Migrate entity from Offline-AI #3 to Macro Worker B."
4. Two-phase handoff (same protocol as Voronoi boundary crossing).
5. Macro Worker B promotes entity to player-controlled (different archetype slice — invulnerability lifted, input subscription registered).

### Wake latency target

Sub-second. Migrating an entity should be cheaper than the player's login screen animation.

---

## 9. Client Architecture (Godot 4.5 default)

```
┌──────────────────────────────────────────────────────────────────┐
│                     Godot 4.5 Client Process                      │
├──────────────────────────────────────────────────────────────────┤
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ Deterministic Mirror (Rust → wasm or native binding)        │  │
│  │ - Subset of server ECS (just AOI window)                    │  │
│  │ - Predicts macro tick                                       │  │
│  │ - Reconciles on server delta                                │  │
│  └────────────────────┬───────────────────────────────────────┘  │
│                       │ ECS state                                 │
│                       ▼                                            │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │ Renderer Layer (Godot scene tree + GDExtension)              │ │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │ │
│  │  │ Terrain      │  │ Token Layer  │  │ Tactical     │       │ │
│  │  │ (heightmap   │  │ (instanced   │  │ Sub-Map      │       │ │
│  │  │  mesh +      │  │  Sprite2D    │  │ (50–500      │       │ │
│  │  │  biome       │  │  pool,       │  │  individual  │       │ │
│  │  │  shader)     │  │  heraldry    │  │  soldiers +  │       │ │
│  │  │              │  │  shader)     │  │  normal map  │       │ │
│  │  │              │  │              │  │  lighting)   │       │ │
│  │  └──────────────┘  └──────────────┘  └──────────────┘       │ │
│  │  ┌──────────────┐  ┌──────────────┐                         │ │
│  │  │ SVG Border   │  │ Postprocess  │                         │ │
│  │  │ Vector Layer │  │ VFX          │                         │ │
│  │  │ (region      │  │ (Perlin fog, │                         │ │
│  │  │  outlines)   │  │  bloom,      │                         │ │
│  │  │              │  │  magic UV    │                         │ │
│  │  │              │  │  distortion) │                         │ │
│  │  └──────────────┘  └──────────────┘                         │ │
│  └─────────────────────────────────────────────────────────────┘ │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │ Networking (UDP + reliable channel; protobuf or flatbuffers) │ │
│  └─────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

### Key rendering decisions

| Concern | Approach |
|---------|----------|
| **Heightmap → terrain** | Single mesh + biome ID texture; biome shader samples ID and indexes into a biome-palette texture array. One draw call for the whole continent. |
| **Tactical micro-tiles** | Heightmap is downsampled to a tactical sub-grid (e.g., 64×64 per Legion-occupied macro cell) and cached client-side. Server doesn't recompute per battle. |
| **SVG borders** | Parsed at world boot (Godot has native curve parsing). Rendered as a separate transparent layer using mesh of polyline strips. Updates only on faction territorial change. |
| **Token instancing** | Use `MultiMeshInstance2D` or GPU-instanced Sprite2D pool. One draw call per archetype (e.g., "all soldiers", "all peasants"). |
| **Heraldry shader** | Sampler reads a grayscale mask + 2-4 enamel RGB uniforms per entity. Stored per-instance via instance data buffer. Cost: one fragment shader fetch + 4 conditional blends. |
| **LOD strategy** | Camera altitude drives LOD. Far zoom: macro Legion sprites only. Mid zoom: individual tokens with heraldry. Close zoom: tactical sub-map with normal-mapped detail. |
| **Heraldry shader cache** | When a knight changes their sigil, server pushes the new mask reference + enamel uniforms. Client doesn't redownload sprites — just rebinds uniforms. |

### Why Godot over Unity (per the constraint list — either works)

Godot is the lighter bet for a 2D-token aesthetic — its shader system is sufficient, GDExtension lets you bind Rust libraries cleanly, and it has native vector graphics support. Unity URP would be acceptable but adds engine weight, license cost, and runtime overhead the project doesn't need. **Recommendation: Godot 4.5.**

---

## 10. Map Import Pipeline

### First-boot pipeline (one-shot, per world)

```
Azgaar Full JSON ──┐
Azgaar Cells JSON ─┼─▶ Parser ─▶ World Schema ─▶ ECS Entity Seeder ─▶ PostgreSQL (canonical)
Azgaar Rivers JSON ┘                │                                    │
                                    ├─▶ Influence map seed values        ├─▶ Redis (hot state warmup)
                                    └─▶ Static k-d tree (buildings,      │
                                        resources)                       └─▶ Blob (snapshot 0)

Heightmap PNG ───▶ Decoder ─▶ Tactical Sub-grid pre-computer ─▶ Blob (per-cell heightmap chunks)
                                                                   ▼
                                                            Client downloads on first connect
                                                            (cached forever after)

SVG Borders ─────▶ Parser ─▶ Curve set ─▶ Blob (vector layer for client)
                              │
                              └─▶ Collision mesh seed for sub-map physics (if needed)

GeoJSON ────────▶ Parser ─▶ Cell graph (adjacency, biome, river) ─▶ Influence map topology
```

### Hot-reload pipeline (in-development; minimize for production)

- Map edits during Phase 1-3 (greenfield) are common — re-import every time.
- **Post-launch, full re-import is prohibited.** Map edits at this scale are migrations, not reloads. Use targeted patches: "this region's biome changed", validated against the cell graph topology.

### Coordinate normalization

The PROJECT.md already specifies `x_rel = x_burg / graphWidth`, `y_rel = y_burg / graphHeight`. Make this the **only** coordinate system across all subsystems. Workers, Voronoi seeds, influence map, AOI queries — all use normalized [0,1]² coordinates. The client transforms to screen-pixel space at render time.

---

## 11. DevOps & Observability

### Stack

| Tool | Purpose |
|------|---------|
| **OpenTelemetry + tokio tracing** | Distributed traces across Gateway → Coordinator → Workers → Redis/Postgres. Each tick has a trace ID; cross-worker handoffs are linked spans. |
| **Prometheus + Grafana** | Metrics: tick duration P50/P95/P99, entity count per archetype per worker, AOI fan-out, Redis lock contention, handoff frequency, archetype fragmentation count. |
| **Loki or Vector** | Structured log aggregation. Workers log per-tick summaries (not per-entity events — that's a firehose). |
| **Jaeger or Tempo** | Trace storage for the OpenTelemetry data. |
| **Replay logs in blob storage** | For desync debugging — every tactical battle's input stream is recorded. Replay any battle from logs to reproduce a desync. |

### Critical dashboards (day-one in Phase 1)

1. **Per-worker tick latency** — if any worker exceeds budget, alert.
2. **Archetype fragmentation count** — if growing unbounded, alert.
3. **Voronoi seed drift map** — visualize where the cluster is rebalancing.
4. **Handoff rate** — sudden spike = boundary thrashing.
5. **Redis lock contention** — long-held locks = deadlock risk.
6. **AOI subscription cardinality** — runaway subscriptions = client load explosion.

### Desync detection

After each tactical battle, both clients (if observers) and server hash their final state. Mismatch = log replay + alert. Pure determinism in the tactical layer makes this trivial; macro layer relies on server-authoritative reconciliation instead.

---

## 12. Build Order & Phase Seams

### Dependency graph

```
[Phase 1: ECS Core]
  Rust archetype ECS + SoA + Azgaar import + flat-grid spatial index
  Outputs: local single-process simulation of N entities with map data loaded
                                   │
                                   ▼
[Phase 2: Network + Determinism]
  Lockstep input channel + delta stream + Godot client + AOI subscription
  Outputs: 1 server, M clients, can see each other move
                                   │
                                   ▼
[Phase 3: Tactical Scale]
  Macro/Tactical sprite desfragmentation + tactical sub-map worker spawning
  + heraldry shader + flow fields + boids
  Outputs: 50v50 and 500v500 stress tests pass
                                   │
                                   ▼
[Phase 4: Territorial Sovereignty]
  Influence map diffusion + faction borders + RimWorld priority matrix
  + fief construction grid
  Outputs: players can claim land, build fiefs, NPCs follow priorities
                                   │
                                   ▼
[Phase 5: Geopolitical Contracts]
  PostgreSQL contract schema + vasallaje hierarchy + DM/GM tools
  + dynasty / inheritance / Home Anchoring
  Outputs: persistent multi-week political simulation works
                                   │
                                   ▼
[Phase 6: Massification — ECW horizontal scale]
  Coordinator service + Voronoi seed migration + two-phase entity handoff
  + offline-AI worker tier + observability + replay infrastructure
  Outputs: cluster handles millions of entities
```

### Natural phase seams (where to split work)

| Seam | Why it's a clean break |
|------|------------------------|
| **End of Phase 1** | Single-process simulation is a complete subsystem with no network surface. Can benchmark in isolation. |
| **End of Phase 2** | Network protocol locked. After this, schema changes are migrations. Heavily reduces phase-3 risk. |
| **End of Phase 3** | Macro/tactical split is the single highest-risk architectural seam. If it works for 500v500, the rest of the architecture is downstream. |
| **End of Phase 4** | Gameplay is feature-complete enough for beta. Politics still TBD. |
| **End of Phase 5** | Single-worker scope is exhausted. Phase 6 is purely distributed-systems work. |
| **End of Phase 6** | Production-ready. |

### Risk-ranked components (highest fail-likelihood first)

| Rank | Component | Why it's risky | Phase |
|------|-----------|----------------|-------|
| 1 | **ECW two-phase entity handoff with Voronoi rebalancing** | Distributed-systems hard mode. Hysteresis, idempotency, ordering — easy to get any one wrong. Hardest precedents (SpatialOS) had visible production issues here. | Phase 6 |
| 2 | **Macro→Tactical state transfer** | Two different sim models that must round-trip. Edge cases multiply: mid-battle migrations, observer dropout, simultaneous battles in adjacent cells. | Phase 3 |
| 3 | **Archetype fragmentation at scale** | Silent killer; only shows up at 100k+ entities. Mitigation requires observability from day one. | Phase 1 → forever |
| 4 | **Lockstep determinism drift in tactical sim** | Any float nondeterminism (transcendentals, atomic operations, SIMD reorder) breaks determinism. Must use fixed-point or strictly controlled float ops. | Phase 2-3 |
| 5 | **Influence map diffusion + AOI cost** | Influence is O(cells × sources) per pass. At map scale, this is expensive. Tuning the diffusion frequency vs accuracy is non-obvious. | Phase 4 |
| 6 | **Redis lock contention at faction-war hot zones** | When 1000 players assault one fortress, distributed locks on the fortress contract row become contended. | Phase 5-6 |
| 7 | **Offline-AI worker capacity** | Population grows ~linearly with player count; many offline players. Easy to under-provision. | Phase 5-6 |
| 8 | **Snapshot/restore correctness across distributed state** | World-state snapshot at a consistent tick across N workers is a textbook distributed-snapshot problem (Chandy-Lamport). Worth a focused research spike. | Phase 6 |
| 9 | **Client desync detection** | Without good detection, silent divergence = lost trust. | Phase 2 |
| 10 | **Map import schema drift** | Azgaar's export format may change versions; need a stable canonical schema between parser and seeder. | Phase 1 |

---

## 13. Failure Modes

### Worker node dies mid-tick

1. **Detection:** Coordinator's heartbeat to the worker times out (2-3 missed beats; aim for <2s detection).
2. **Authority release:** Coordinator marks all of the worker's owned entities as "orphaned" in Redis (atomic SET with new owner = "tombstone").
3. **State recovery:** Last Redis snapshot of those entities is the recovery point. Anything not in Redis at last flush is lost (typically <1 tick of state — bounded by Redis flush cadence).
4. **Reassignment:** Coordinator either spawns a replacement worker (preferred — keeps Voronoi geometry stable) or redistributes the dead worker's cell among neighbors (faster but causes ripple rebalancing).
5. **Replay:** Re-instantiate orphaned entities from Redis state into the new worker's ECS.
6. **Players in the cell:** See a brief tick-rate drop / state pause (200-500ms is realistic). Acceptable.

### PostgreSQL primary fails

- Standard HA pair (Patroni or RDS-equivalent). Failover ≤30s.
- **Workers do NOT block on PostgreSQL writes** in the tick loop. PostgreSQL writes are queued through an async writer with a bounded queue. If the queue fills, alert and shed non-critical writes (audit logs first, then snapshots, never contracts).

### Redis cluster shard fails

- Redis Cluster with replication: failover ≤15s.
- During failover, lock acquisition fails — workers should fail soft (retry with exponential backoff, never deadlock-spin).

### Distributed lock held by dead process

- TTLs on all locks. Never use unbounded locks. The TTL is the timeout.

### Distributed consistency under writes

The Marches' transactional invariants (e.g., "a fief belongs to exactly one lord") live in **PostgreSQL with row-level locks** for the canonical truth, never Redis. Redis is the speed cache; PostgreSQL is the arbiter when conflicts must be resolved. Workers gate contract-mutation paths through PostgreSQL transactions, not Redis ops.

### Network partition between worker and coordinator

- Worker continues simulating its current cell autonomously (it's the authority for those entities).
- Coordinator marks worker as "uncertain" and stops sending handoff signals to it.
- On reconciliation, if the worker missed a Voronoi seed migration, an emergency handoff resolves the partition. Split-brain on entity ownership is prevented by the Entity-Locator's atomic UUID→worker mapping in Redis.

---

## 14. Anti-Patterns to Avoid

### Anti-Pattern 1: OOP class hierarchies on the server
**Mistake:** Class `Soldier extends Unit extends Entity`.
**Why wrong:** Cache misses, pointer chasing, can't autovectorize, can't easily migrate across workers.
**Instead:** Flat archetype tables, SoA components, integer entity IDs.

### Anti-Pattern 2: Continuous position replication
**Mistake:** Send each entity's position to each client every tick.
**Why wrong:** Bandwidth explosion; scales O(players × entities visible).
**Instead:** Event-driven AOI deltas: spawn/despawn, move-to-cell, allegiance-change. Position is implicit between events; client interpolates.

### Anti-Pattern 3: Static zone-boundary servers
**Mistake:** Map split into fixed quadrants, one server each.
**Why wrong:** Border zones at faction wars get crushed; interior zones idle.
**Instead:** Dynamic Voronoi load balancing with adaptive seeds.

### Anti-Pattern 4: Synchronous DB writes in tick loop
**Mistake:** Every position update flushes to PostgreSQL.
**Why wrong:** Tick rate becomes hostage to PostgreSQL write latency.
**Instead:** Tick loop reads/writes ECS memory + Redis only. PostgreSQL is event-driven and out-of-band.

### Anti-Pattern 5: Conflating static and dynamic spatial structures
**Mistake:** Putting buildings and soldiers in the same quadtree, rebuilding every tick.
**Why wrong:** Wastes CPU rebuilding for static data that never moves.
**Instead:** Separate trees — k-d tree (static, build-once), loose quadtree (dynamic, per-tick).

### Anti-Pattern 6: Unbounded distributed locks
**Mistake:** `LOCK fortress_xyz` with no TTL.
**Why wrong:** Worker dies holding lock; world is permanently stuck.
**Instead:** All locks have TTL ≤ a few ticks. Redlock or Redis single-instance with TTL.

### Anti-Pattern 7: Running tactical sim on macro worker
**Mistake:** "It's just 50v50, the macro worker can handle it."
**Why wrong:** 50v50 at 60Hz blows past the budget for a worker also tracking 50k other entities. Tick latency spikes for everyone in that worker's cell.
**Instead:** Spawn a Tactical Worker per battle, isolate the load.

### Anti-Pattern 8: Single-shard everything
**Mistake:** "EVE is single-shard, we'll be too."
**Why wrong:** EVE achieves single-shard via TIDI (time dilation) — a graceful degradation, not a magical solution. Same applies here: TIDI must be in the playbook from Phase 6.

---

## 15. Reference Precedents

| System | What we borrow | What we avoid |
|--------|---------------|---------------|
| **EVE Online** | Single-shard architecture; TIDI as graceful degradation; persistent geopolitics | Stackless Python (we use Rust); per-node TIDI granularity (we want per-Voronoi-cell) |
| **SpatialOS / Improbable** | Worker pattern, Voronoi load balancing, hysteresis for authority handoff | Their proprietary runtime (we build minimal version); over-generalization (we constrain to 2D + our specific entity model) |
| **BigWorld (World of Tanks server)** | Cell-partitioned authority; seamless world stitching; dynamic load balancing | Python scripting layer (we stay in Rust end-to-end); cell rectangles (we use Voronoi) |
| **Foxhole / Siege Camp** | Persistent multi-week war state; hex region segmentation; logistics economy; ~150-player-per-region cap | Hex grid as authority boundary (rigid, we want dynamic); Unreal-driven monolith (we go distributed Rust) |
| **Bevy / Flecs / Unity DOTS** | Archetype ECS + SoA patterns; system parallelization via borrow checker | Their bundled rendering (we run headless on server, Godot on client) |
| **GGPO** | Rollback netcode at small scale | Applying it to macro layer (we only roll back in tactical sub-map) |
| **OpenTTD / Factorio** | Deterministic lockstep for shared simulation | Pure lockstep for whole world (doesn't scale to MMO) |

---

## 16. Confidence Assessment

| Area | Confidence | Rationale |
|------|-----------|-----------|
| Archetype ECS + SoA at component level | HIGH | Documented in Bevy/Flecs/Unity DOTS; matches design doc's existing decisions; well-trodden path |
| Spatial partitioning hierarchy (static vs dynamic separation) | HIGH | Standard MMO knowledge; AOI literature confirms |
| Voronoi load balancing with hysteresis | MEDIUM-HIGH | SpatialOS documents this in their public docs; production-validated, though full internals not published |
| Two-phase entity handoff protocol | MEDIUM | Pattern is well-known (distributed-systems primitive), specific tuning is project-dependent |
| Hybrid lockstep+delta networking | MEDIUM-HIGH | Industry consensus that pure lockstep doesn't scale to MMOs; the hybrid is widely used (RTS games, EVE's session-change model) |
| Redis hot + PostgreSQL cold split | HIGH | Documented persistence pattern; matches design doc |
| Macro/tactical handoff via dedicated tactical worker | MEDIUM | Novel-ish for this project; the pattern of spawning ephemeral workers is precedented (matchmade instances in WoW dungeon servers, etc.) but specific shape is design-dependent |
| Build order Phase 1→6 | HIGH | Matches design doc's natural progression and risk profile |
| Failure-mode handling | MEDIUM-HIGH | Standard distributed-systems patterns; specific Voronoi recovery is project-novel |
| Observability stack | HIGH | OpenTelemetry + Prometheus is industry standard in 2026 |

---

## 17. Open Questions for Phase-Level Research

These were not resolved at the architecture level and need deeper investigation during the relevant phase:

1. **Phase 2:** Fixed-point math or strict-IEEE-754 with controlled operations for determinism? Affects compiler flags, SIMD usage, and platform portability.
2. **Phase 3:** Tactical sub-map size — fixed dimensions or proportional to engaging army size? Affects flow-field cost.
3. **Phase 4:** Influence map diffusion frequency — every tick, every 5s, every 30s? Affects border-shift responsiveness vs CPU cost.
4. **Phase 5:** Sharding strategy for PostgreSQL — single database, regional shards, or schema-per-realm? Depends on player population growth model.
5. **Phase 6:** Voronoi point count vs cluster size — fewer larger workers or more smaller ones? Affects handoff frequency.
6. **Phase 6:** Cross-region cluster (multi-datacenter) — when, and what's the consistency model?

---

## Sources

- [Bevy ECS docs / Component Storage](https://bevy-cheatbook.github.io/patterns/component-storage.html) — archetype vs sparse-set trade-offs
- [Bevy ECS evolution (Tainted Coders)](https://taintedcoders.com/bevy/ecs-evolution)
- [Flecs 4.1 release notes](https://ajmmertens.medium.com/flecs-4-1-is-out-fab4f32e36f6)
- [SpatialOS load balancing — Voronoi strategy](https://docs.improbable.io/reference/13.4/shared/worker-configuration/load-balancer-config-2)
- [SpatialOS Runtime update — new load balancing](https://ims.improbable.io/insights/spatialos-runtime-update-2-new-load-balancing-system/)
- [SpatialOS workers and load balancing](https://docs.improbable.io/reference/13.7/shared/concepts/workers-load-balancing)
- [EVE Online — Time Dilation announcement](https://www.eveonline.com/news/view/introducing-time-dilation-tidi)
- [EVE University Wiki — Time Dilation](https://wiki.eveuniversity.org/Time_dilation)
- [Stackless Python and EVE Online (HN discussion)](https://news.ycombinator.com/item?id=2682339)
- [PCGamesN — Foxhole's Unreal MMO architecture](https://www.pcgamesn.com/foxhole/making-it-in-unreal-foxhole)
- [Foxhole Wiki — Regions](https://foxhole.wiki.gg/wiki/Regions)
- [Foxhole — UE4 Wiki entry](https://nerivec.github.io/old-ue4-wiki/pages/foxhole.html)
- [BigWorld engine overview](https://www.oreateai.com/blog/bigworld-the-engine-behind-many-expansive-online-worlds/2d0d0c089b04bb52591bee40e8957bce)
- [BigWorld 14.4.1 — DeepWiki](https://deepwiki.com/v2v3v4/BigWorld-Engine-14.4.1/1-bigworld-engine-overview)
- [Netcode concepts — Lockstep and Rollback (Meseta)](https://meseta.medium.com/netcode-concepts-part-3-lockstep-and-rollback-f70e9297271)
- [SnapNet — Netcode architectures: Lockstep](https://www.snapnet.dev/blog/netcode-architectures-part-1-lockstep/)
- [Choosing the right network model (Mas Bandwidth)](https://mas-bandwidth.com/choosing-the-right-network-model-for-your-multiplayer-game/)
- [Area of Interest Management in MMOs (Springer)](https://link.springer.com/rwe/10.1007/978-3-031-23161-2_239)
- [Dynetis — Interest management for MOGs](https://www.dynetisgames.com/2017/04/05/interest-management-mog/)
- [Redis persistence (RDB vs AOF)](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/)
- [Rust Observability — OpenTelemetry + Tokio](https://dasroot.net/posts/2026/01/rust-observability-opentelemetry-tokio/)
- [OpenTelemetry Rust SDK](https://signoz.io/blog/opentelemetry-rust/)
- [tokio-rs/tracing-opentelemetry](https://github.com/tokio-rs/tracing-opentelemetry)

---
*Architecture research for: The Marches — massive-scale persistent MMO simulator*
*Researched: 2026-05-27*
