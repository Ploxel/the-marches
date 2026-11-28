# Phase 1: ECS Core + Determinism Discipline - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-27
**Phase:** 1-ecs-core-determinism-discipline
**Areas discussed:** Azgaar first-boot scope

---

## Azgaar First-Boot Scope

### Question 1 — Entity instantiation scope on first boot

| Option | Description | Selected |
|--------|-------------|----------|
| Full semantic load | Burgs, factions, provinces, Voronoi cells, rivers (geographic feature entities), biomes (cell attributes), culture zones, trade routes, military units as starting NPC garrisons. World is politically alive from tick 1. | ✓ |
| Core political only | Cells + burgs + states/factions only. Rivers, biomes, culture zones, trade routes, military units skipped. | |
| Minimum viable | Voronoi cell geometry + burg positions + owner tag only. | |

**User's choice:** Full semantic load
**Notes:** World must be alive from tick 1 — not geometry-only.

---

### Question 2 — River representation in ECS

| Option | Description | Selected |
|--------|-------------|----------|
| Geographic feature entities | Each river segment = ECS entity with RiverId, CellIds, FlowRate, RiverType. Enables logistics routing and terrain passability. | ✓ |
| Cell attribute only | Rivers stored as a flag on the Voronoi cell component (has_river: bool, river_side: u8). No per-river identity. | |
| Static lookup table | Rivers in PostgreSQL only, not in ECS. Queried on demand. | |

**User's choice:** Geographic feature entities
**Notes:** Full per-river identity retained for future logistics routing.

---

### Question 3 — NPC peasant instantiation policy

| Option | Description | Selected |
|--------|-------------|----------|
| Population count as component (Recommended) | Burg entity gets Population(u32). Individual peasant entities spawn lazily when fief built or player recruits. | ✓ |
| Instantiate all NPC peasants | Each person in Azgaar's population becomes an ECS entity. Realistic but pushes entity count into tens of millions before the 1M benchmark. | |

**User's choice:** Population count as component
**Notes:** Lazy spawn is the mechanism that keeps P1 entity count controlled while modeling full populations.

---

### Question 4 — Culture and religion placement

| Option | Description | Selected |
|--------|-------------|----------|
| ECS components on cells/burgs (Recommended) | Culture(CultureId) and Religion(ReligionId) as ECS components. Required for name generator in P1. | ✓ |
| PostgreSQL cold state only | Culture and religion in DB, not ECS. DB lookup per name — adds latency and complicates determinism. | |
| Culture in ECS, religion deferred | Culture as ECS component, religion stays PostgreSQL until P6. | |

**User's choice:** ECS components on cells/burgs
**Notes:** Both culture and religion become ECS components. Name generator needs culture; religion is a placeholder for P6 contracts.

---

### Question 5 — Trade route instantiation

| Option | Description | Selected |
|--------|-------------|----------|
| Static edge entities (Recommended) | Each trade route = ECS entity: TradeRoute { from: BurgId, to: BurgId, cells: Vec<CellId>, road_quality: u8 }. Inert in P1, cart pathfinding uses in P5. | ✓ |
| PostgreSQL only | Trade routes in DB rows, queried when cart pathfinding needs them in P5. | |
| You decide | Claude picks. | |

**User's choice:** Static edge entities
**Notes:** Instantiated in P1 as inert topology. No simulation cost. Dormant until P5 logistics.

---

### Question 6 — Azgaar military units

| Option | Description | Selected |
|--------|-------------|----------|
| Skip — armies are player-created (Recommended) | Azgaar's starting military units are world-builder convenience, not canonical game state. NPC garrisons spawn from burg population data when needed. | |
| Instantiate as NPC garrison entities | Each Azgaar military unit becomes a garrison entity attached to its burg/state. World militarily alive from tick 1. | ✓ |

**User's choice:** Instantiate as NPC garrison entities
**Notes:** User explicitly wants the world militarily alive from tick 1. Azgaar military units become proper ECS garrison entities with stat sheets.

---

### Question 7 — SVG border parsing location

| Option | Description | Selected |
|--------|-------------|----------|
| Client only — server skips SVG (Recommended) | Server derives faction borders from cell ownership in ECS. SVG is aesthetic-only: Godot client parses it in P2 to render parchment-style faction lines. | ✓ |
| Server parses SVG for border collision data | Server uses SVG border polylines as collision geometry for unit pathfinding across faction lines. | |
| Server stores SVG as blob, client fetches on demand | SVG stored in MinIO, streamed to client on RegionManifest request in P3. | |

**User's choice:** Client only — server skips SVG
**Notes:** Clean separation: physics truth lives in ECS cell ownership, display artifacts live in SVG. Server never parses SVG.

---

## Claude's Discretion

- **Rust workspace crate layout** — not discussed; planner has full latitude. Suggested: `server-sim` + `shared-types` workspace from day one.
- **Exact R-Tree / kiddo API surface** — researcher to confirm version pins from STACK.md.
- **Heightmap biome classification algorithm** — standard gradient-band approach; researcher to confirm Azgaar's pixel scale.
- **Markovian name generator phoneme dictionary format** — researcher to propose storage format (`.toml` files, `include_str!`, or DB rows).
- **Entity-ID token exact schema** — D-09 in CONTEXT.md proposes `[shard:16][gen:16][seq:32]` packed u64; researcher/planner to finalize and validate against P7 handoff requirements.
- **Hot/warm/cold exact counts** — D-10 in CONTEXT.md proposes ~50k/~500k/millions; researcher to validate against Redis sizing and 1M benchmark design.
- **Observability stack** — D-11 in CONTEXT.md: `tracing` + `tokio-console`; user did not discuss this area.

## Deferred Ideas

- SVG blob storage in MinIO + RegionManifest streaming (P3)
- Religion simulation mechanics (P6)
- Prometheus + Grafana containerized stack (P3 or P5)
- Cart pathfinding on trade routes (P5)
- Entity-ID handoff token full implementation (P7)
