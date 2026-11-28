# Architecture Research

**Domain:** Browser-only TS/JS tile-grid strategy prototype (single-player + AI realms, incrementally layered systems)
**Researched:** 2026-11-29
**Confidence:** MEDIUM-HIGH (patterns cross-verified against a real shipped browser strategy game — OpenFrontIO — plus established game-architecture literature; no Context7-indexed library was load-bearing here since the core recommendation is "write a small core yourself," not "adopt a framework")

## Framing

This milestone's own goal is explicit: validate design *fast*, cheaply, solo. The architecture risk is not "will this scale" (explicitly deferred) — it's **"will slice-1 code become a rewrite liability when vassalage/logistics/recruitment/priority-matrix/offline-AI land."** Every recommendation below is chosen to be the cheapest thing that (a) ships slice 1 fast and (b) keeps those five future layers additive instead of structural.

The governing real-world reference is **OpenFrontIO** (open-source browser territory/strategy game, TypeScript, PixiJS rendering) — closest working analogue to Crownage and to this milestone's "one realm + AI realms + territory + abstract combat" target. Its `src/core` is a deterministic, dependency-free simulation that runs in a Web Worker and talks to the renderer only through one-way state; it uses an **Intent → Execution** pipeline as the only path to mutate state, explicitly to keep simulation deterministic and replayable. (MEDIUM confidence — sourced via third-party docs mirroring the repo, not the primary GitHub source directly, but the pattern is corroborated independently below.) A second reference, **Archon Engine** (grand-strategy engine architecture docs), independently converges on the same shape for a CK/EU-style game: Command pattern as the only state-mutation path, sim/presentation separation via double-buffered state, hybrid snapshot+command-log save/load, and a registry-based entity-ID scheme — all justified by the same four needs this project has (multiplayer sync, replay, save/load, undo/determinism). Two independent lineages (an actually-shipped browser game, and a dedicated grand-strategy engine) landing on the same pattern is a strong signal, not a coincidence.

## Standard Architecture

### System Overview

```
┌──────────────────────────────────────────────────────────────────────┐
│                         INPUT / DRIVER LAYER                          │
│  ┌───────────────┐   ┌────────────────┐   ┌─────────────────────┐    │
│  │ Human Player   │   │ AI Realm Driver│   │ (later) Priority-   │    │
│  │ (UI → Intent)  │   │ (heuristic →   │   │ Matrix / Offline-AI │    │
│  │                │   │  Intent)       │   │ driver (→ Intent)   │    │
│  └───────┬────────┘   └───────┬────────┘   └──────────┬───────────┘  │
│          └─────────────┬──────┴──────────────────────┘              │
│                         ▼  Intent (plain data, same schema for all)  │
├──────────────────────────────────────────────────────────────────────┤
│                        SIMULATION CORE (headless)                     │
│  ┌──────────────┐  ┌───────────────┐  ┌─────────────────────────┐    │
│  │ IntentQueue  │→ │ CommandProc.  │→ │ System Pipeline (fixed   │    │
│  │ (per tick)   │  │ validate +    │  │ order): Economy →        │    │
│  │              │  │ resolve       │  │ Territory → Combat →     │    │
│  │              │  │ → Execution   │  │ (later: Logistics,       │    │
│  │              │  │               │  │ Vassalage, Recruitment)  │    │
│  └──────────────┘  └───────┬───────┘  └────────────┬─────────────┘    │
│                            ▼                        ▼                 │
│                     ┌─────────────────────────────────────┐          │
│                     │   GameState (single source of truth) │          │
│                     │   tile grid | realms | entities |     │          │
│                     │   components-by-id maps | tick #      │          │
│                     └──────────────┬──────────────────────┘          │
│                                    ▼                                  │
│                           ┌──────────────────┐                        │
│                           │   EventBus        │  (cross-system notify,│
│                           │ (pub/sub)         │   decouples new layers)│
│                           └──────────────────┘                        │
├──────────────────────────────────────────────────────────────────────┤
│                     SNAPSHOT / SERIALIZATION BOUNDARY                 │
│   Immutable snapshot published once per committed tick (read-only)   │
├──────────────────────────────────────────────────────────────────────┤
│                        PRESENTATION LAYER (rAF loop)                  │
│  ┌───────────────┐   ┌────────────────┐   ┌─────────────────────┐    │
│  │ PixiJS/Canvas  │   │ DOM/UI overlay │   │ Input capture        │    │
│  │ tile+token     │   │ (panels, HUD)  │   │ (→ emits Intent,     │    │
│  │ renderer       │   │                │   │  never mutates state)│    │
│  └───────────────┘   └────────────────┘   └─────────────────────┘    │
├──────────────────────────────────────────────────────────────────────┤
│                   PERSISTENCE / DEV-TOOLING LAYER                     │
│  ┌──────────────────────┐   ┌───────────────────────────────────┐    │
│  │ Snapshot save/load    │   │ Command log (seed + Intent list)  │    │
│  │ (localStorage/        │   │ → deterministic replay for        │    │
│  │  IndexedDB, JSON)      │   │   fast regression testing         │    │
│  └──────────────────────┘   └───────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Typical Implementation |
|-----------|----------------|-------------------------|
| `GameState` | Single mutable source of truth: tile grid, realms, entities, tick counter. Plain serializable data — no methods, no engine references. | One root object/class holding typed arrays/Maps; `structuredClone`-safe |
| `TileGrid` | Grid topology (square or hex), per-tile owner/terrain/resource, neighbor lookup, pathing utility | Flat `Int32Array`/typed arrays indexed by `y*width+x` (or axial coords for hex); a shared `neighborsOf(tile)` + `bfs`/`flood-fill` utility built once, reused by territory, logistics, and later influence-map borders |
| `EntityRegistry` | Issues and owns stable `EntityId`s for realms, characters, armies, caravans; maps id → component bags | `Map<EntityId, ComponentBag>` per component type ("ECS-lite"), not a class hierarchy |
| `IntentQueue` | Buffers one tick's worth of player/AI-submitted intents before resolution | Array, flushed and cleared every tick |
| `CommandProcessor` | Validates each Intent against current state, converts valid ones into Executions, converts invalid ones into a no-op (keeps tick deterministic regardless of who submitted garbage) | Pure function `(state, intent) -> Execution \| NoOp` |
| `System Pipeline` | Fixed, ordered list of pure(ish) functions run every tick: economy tick, territory resolution, combat resolution, (later) logistics, vassalage obligations, recruitment/veterancy | Ordered array of `(state, tick) => void` functions; new layers insert a new function, never touch existing ones |
| `EventBus` | Decouples "X happened" notifications from "who cares" — lets later systems (vassal tribute, priority-matrix triggers) subscribe without the core tick loop knowing they exist | Tiny pub/sub: `on(event, handler)` / `emit(event, payload)`, drained synchronously within the tick |
| `Renderer` (PixiJS/Canvas) | Draws the last committed immutable snapshot; owns zero game logic | Reads `GameState` snapshot only; never imports `CommandProcessor` |
| `AI Driver(s)` | Produces Intents for non-human realms through the *same* Intent schema/path as the human player | Plain function(s) called once per tick per AI realm, enqueues into the same `IntentQueue` |
| `SnapshotStore` | Serializes/deserializes `GameState` to localStorage/IndexedDB for save/load and for scenario fixtures in dev | `JSON.stringify`/`structuredClone` round-trip; typed-array fields need explicit (de)serialization helpers |
| `CommandLog` | Append-only list of `(tick, intent)` plus the RNG seed; replaying it from a snapshot reproduces state exactly | Array persisted alongside snapshot; purely additive, never required at runtime unless replaying |

## Recommended Project Structure

```
src/
├── sim/                     # Headless simulation core — zero rendering/DOM imports
│   ├── state/
│   │   ├── GameState.ts     # root state shape + typed-array tile grid
│   │   ├── EntityId.ts      # typed id (branded string/number), registry
│   │   └── components/      # one file per component "kind" (Population, Gold,
│   │                         # Garrison, later VassalBond, CaravanRoute, Veterancy)
│   ├── intents/
│   │   ├── Intent.ts         # discriminated union of all intent types
│   │   └── schemas.ts        # per-intent payload shapes (grows additively)
│   ├── commands/
│   │   └── CommandProcessor.ts  # validate(intent) -> Execution | NoOp
│   ├── systems/
│   │   ├── economySystem.ts
│   │   ├── territorySystem.ts
│   │   ├── combatSystem.ts
│   │   └── index.ts          # ordered pipeline array — single place new layers register
│   ├── ai/
│   │   └── realmDriver.ts    # heuristic AI -> Intent; later: priority-matrix driver here too
│   ├── grid/
│   │   └── gridUtils.ts      # neighbors, BFS/flood-fill, distance — shared by territory/logistics/borders
│   ├── rng.ts                # seeded PRNG (mulberry32/xoshiro-lite) — never Math.random()
│   ├── events.ts             # EventBus
│   └── tick.ts               # advanceTick(state, intents) -> newState/mutate-in-place + emit snapshot
├── render/                   # PixiJS/Canvas — reads snapshots only, never mutates sim
│   ├── layers/                # TileLayer, TokenLayer, FxLayer (mirrors OpenFrontIO's layer split)
│   └── renderLoop.ts          # requestAnimationFrame, independent cadence from tick
├── ui/                        # DOM/HTML panels, HUD — emits Intents on user action
├── persistence/
│   ├── snapshotStore.ts       # save/load to localStorage/IndexedDB
│   └── commandLog.ts          # replay harness for dev/testing
├── net/                        # EMPTY in this milestone — reserved seam, see Integration Points
└── main.ts                     # wires driver(s) -> IntentQueue -> tick loop -> renderLoop
```

### Structure Rationale

- **`sim/` has zero imports from `render/` or `ui/`.** This is the single most important boundary in the whole architecture — it is what keeps save/load, replay, a future server, and even a future Web Worker move possible without touching simulation code. Enforce it with a lint rule (e.g., an import-boundary ESLint rule) from day one — it costs nothing early and prevents the single most common rewrite trigger (logic leaking into a Pixi `Sprite` or a DOM event handler).
- **`sim/state/components/` as one file per component "kind," not one `Realm` class with every field.** Mirrors ECS-lite without pulling in a full archetype library (see Anti-Patterns). Adding `VassalBond.ts` or `CaravanRoute.ts` later is a new file + a registration line, not a modification to existing entity classes.
- **`sim/systems/index.ts` as one ordered array.** This is the literal seam for every planned later layer — vassalage tribute, logistics movement, recruitment/veterancy upkeep, priority-matrix resolution all become new functions appended (or inserted at the right pipeline position) to this array. No existing system needs to know the new one exists unless it needs to *read* data the new one produces (use `EventBus` for that, not direct calls).
- **`sim/ai/` holds all non-human decision-making**, including the future priority-matrix and offline-AI role logic — because it talks to the rest of the sim through the exact same `Intent` schema a human player uses, "is this realm being played by a human right now" becomes irrelevant to the simulation. That is precisely the property Home-Anchoring/offline-AI needs later, and it is free if adopted now (see Integration Points).
- **`net/` exists as an empty, named placeholder, not code.** It costs nothing to reserve the name; it stops a later server integration from needing an awkward directory reshuffle.

## Architectural Patterns

### Pattern 1: Intent → Command → Execution (single mutation path)

**What:** All state changes — human, AI, or (later) network — enter as a plain-data `Intent` object. A `CommandProcessor` validates it against current `GameState` and either produces an `Execution` (the actual mutation) or a no-op. Nothing outside this path is allowed to mutate `GameState`.
**When to use:** From the very first tick of slice 1 — retrofitting this after direct-mutation code exists is the actual rewrite risk, not the pattern itself.
**Trade-offs:** Slightly more ceremony than `state.gold += 10` inline. Pays for itself immediately: free replay, free save/load, free deterministic AI testing, and it is *the* seam a future server authority needs (server-side becomes "the same validator, just not trusting the client's Intent blindly").

```typescript
type Intent =
  | { kind: "ClaimTile"; realmId: EntityId; tile: TileCoord }
  | { kind: "DeclareWar"; from: EntityId; to: EntityId }
  // later, purely additive:
  | { kind: "ProposeVassalage"; liege: EntityId; vassal: EntityId }
  | { kind: "DispatchCaravan"; realmId: EntityId; route: TileCoord[] };

function resolve(state: GameState, intent: Intent): Execution | NoOp {
  switch (intent.kind) {
    case "ClaimTile":
      return isAdjacentAndUnclaimed(state, intent)
        ? { kind: "ClaimTile", ...intent }
        : NO_OP;
    // ...
  }
}
```

### Pattern 2: Fixed-tick simulation decoupled from the render loop

**What:** `advanceTick` runs at a fixed logical rate (e.g., every N ms, or simply once per `requestAnimationFrame` callback if tick cost stays cheap at this entity count — measure before adding a `setInterval`/Worker split). The renderer runs on its own `requestAnimationFrame` cadence and only ever reads the most recently committed state snapshot.
**When to use:** Always, even at prototype scale — it's what makes "pause and inspect state," "fast-forward for AI-only testing," and save/load trivial.
**Trade-offs:** None meaningful at this scale. The only decision deferred is *where* the tick runs (main thread vs. Web Worker) — OpenFrontIO runs its core in a Worker specifically so a slow tick never drops render framerate; at this milestone's entity counts that is very likely unnecessary (see Scaling Considerations), but because sim and render are already decoupled, moving the tick into a Worker later is a transport change, not an architecture change.

### Pattern 3: Event bus for cross-system / cross-layer decoupling

**What:** Systems emit named events (`"TileClaimed"`, `"RealmDefeated"`, `"CaravanArrived"`); other systems subscribe without the emitter knowing who's listening.
**When to use:** Whenever a *later* layer needs to react to something an *earlier* layer produces, without editing the earlier layer. Example: vassalage tribute collection subscribes to `"EconomyTickResolved"`; it doesn't require `economySystem.ts` to import anything about vassalage.
**Trade-offs:** Slightly harder to trace "what runs when" by reading one file; worth it specifically because the brief calls for incremental layering validated phase-by-phase — the whole point is adding systems without touching prior ones.

### Pattern 4: Registry-based stable `EntityId`s (never raw object/array-index references)

**What:** Every realm, character, army, and caravan gets an opaque, stable id issued by `EntityRegistry` at creation. All relationships (ownership, vassal bonds, caravan destinations) store the id, never a direct reference or array index.
**When to use:** From the first entity created. Array indices silently break the moment an entity is removed/reordered; this is a classic "worked for the prototype, broke on the first save/load" bug.
**Trade-offs:** One extra indirection (`registry.get(id)`) vs. direct reference. Required for: save/load (ids survive serialization, memory pointers don't), vassalage contracts (a bond is literally "liegeId + vassalId"), and a future server (ids become the network-safe handle instead of leaking internal structure).

## Data Flow

### Tick Flow (simulation)

```
Human input (UI) ──┐
AI realm driver(s) ─┼──> Intent[] ──> IntentQueue
                     ┘
IntentQueue.flush() ──> CommandProcessor.resolve() for each
                          ──> Execution[] applied to GameState
                               ──> System Pipeline runs in fixed order
                                    (economy → territory → combat → ...)
                                    ──> EventBus.emit() for anything systems care about
                          ──> tick += 1
                          ──> publish immutable snapshot
```

### Render Flow (presentation, independent cadence)

```
requestAnimationFrame
    ──> read latest published snapshot (no mutation)
    ──> diff against previously rendered snapshot (cheap at this scale; skip
        optimizing this until profiling says otherwise)
    ──> update Pixi layers (TileLayer, TokenLayer, FxLayer) / DOM HUD
```

### Save/Load & Replay Flow (dev-iteration tooling)

```
Save:  GameState (plain data) ──> structuredClone/JSON ──> localStorage/IndexedDB
Load:  stored snapshot ──> deserialize ──> GameState ──> resume tick loop
Replay (for fast regression testing of new layers):
       seed + initial snapshot + CommandLog (ordered Intents) ──> re-run advanceTick
       for each logged intent ──> assert final GameState matches recorded checksum
```
This replay flow is the actual payoff for "fast solo-dev iteration": a 5-minute scripted scenario (claim 10 tiles, declare one war, let AI run 50 ticks) becomes a regression test that catches a new vassalage system accidentally breaking territory resolution — without touching a browser.

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|---------------------------|
| Slice 1 (1 realm + a handful of AI realms, grid in the dozens-to-low-hundreds of tiles, single browser tab) | Everything on the main thread; tick inline with (or just before) each `requestAnimationFrame`; JSON snapshot save/load is plenty fast |
| Later layers added (logistics caravans, recruitment/veterancy, priority matrix across many AI realms) — still single-player prototype | If tick cost becomes visible as frame hitching, move `advanceTick` into a Web Worker (OpenFrontIO's exact pattern) and pass snapshots across via `postMessage`/transferable `ArrayBuffer`s for the tile grid. This is a transport change only because sim/render were already decoupled (Pattern 2) |
| A future server/multiplayer milestone | Out of scope here by design — that is what the paused v1.0 Rust/ECW stack is for. The only thing this milestone needs to guarantee is that the seams below exist cheaply |

### Scaling Priorities

1. **First likely bottleneck:** tick cost once logistics pathfinding + many AI realms run every tick. Fix: profile before optimizing; likely fix is Worker-ize the tick (see above), not rewriting data structures.
2. **Second likely bottleneck:** render draw calls if token count grows (many armies/caravans). Fix: PixiJS `MultiMeshInstance`-equivalent batching / layer culling — a rendering concern, isolated entirely in `render/` by the sim/render boundary, so it never touches `sim/`.

## Anti-Patterns

### Anti-Pattern 1: Mutating `GameState` directly from UI/render code

**What people do:** `onClick={() => state.realms[id].gold += 10}` because it's one line faster than going through an Intent.
**Why it's wrong:** Silently reintroduces everything Pattern 1 exists to prevent — no replay, no save/load consistency, no path to a server ever trusting/validating the action, and a human-vs-AI asymmetry that breaks the "AI driver uses the same pipeline" property offline-AI/priority-matrix need later.
**Do this instead:** UI only ever constructs and enqueues an `Intent`, even for "obviously safe" actions. Enforce with the `sim/` import-boundary lint rule.

### Anti-Pattern 2: Storing simulation data as properties on Pixi `DisplayObject`s

**What people do:** `sprite.realmGold = 10` or reading unit HP off a sprite instance because it's "right there."
**Why it's wrong:** Makes `GameState` no longer the single source of truth; breaks headless testing/replay (no renderer exists in a test run); makes save/load incomplete (you'd have to reach into the scene graph to serialize game data).
**Do this instead:** Sprites/tokens hold only an `EntityId` back-reference; all data reads go through `GameState`/snapshot.

### Anti-Pattern 3: Reaching for a full archetype ECS library (bitECS, etc.) on day one

**What people do:** Adopt bitECS or a similar SoA/archetype ECS up front because "it's what serious games use" (and because the paused v1.0 Rust server already commits to flecs for millions-of-entities scale).
**Why it's wrong:** At this milestone's entity counts (a handful of realms, low hundreds of grid tiles, no micro-unit swarm), a real archetype ECS buys nothing but API ceremony and a dependency to learn/debug, working against "fast solo-dev iteration." bitECS's own ergonomic weak point — "lacks robust TypeScript support and advanced queries" per community comparisons (MEDIUM confidence, WebSearch-sourced) — is a real solo-dev friction cost for no payoff at this scale.
**Do this instead:** The "ECS-lite" shape already in this document — `Map<EntityId, Component>` per component kind, systems as plain ordered functions — gives the one property that matters for incremental layering (adding a component kind is additive) without the library. Revisit a real ECS library only if profiling or system-count genuinely demands it, which is unlikely before a production rebuild.

### Anti-Pattern 4: OOP class hierarchies for game entities (`class Realm extends Entity`)

**What people do:** Model `Realm`, `Character`, `Army` as a class inheritance tree because it "feels natural" in TS.
**Why it's wrong:** This was explicitly forbidden in the v1.0 architecture for scale reasons (`CLAUDE.md`: "OOP class hierarchies on the server — Explicitly forbidden"), and the same reasoning applies here for a different reason: inheritance resists additive layering. "A realm that now also has a `VassalBond`" or "an army that now also has `Veterancy`" fits a component-map model as a new optional field; it fights a class hierarchy (does `VassalRealm extends Realm` exist, or is it a trait? what about a realm that's both a vassal and has veteran troops?). Keeping this discipline now costs nothing and is one of the cheap structural habits worth carrying straight over from v1.0.
**Do this instead:** Plain data + component maps (Pattern established above).

## Suggested Build Order for Slice 1

(Sequenced to surface the sim/render boundary and the Intent pipeline immediately — the two things that are expensive to retrofit — before any gameplay content.)

1. **Tile grid data structure + static render.** No simulation yet: typed-array grid, PixiJS/Canvas draws it. Confirms the sim/render boundary and rendering tech choice before anything depends on it.
2. **`GameState` shell + tick loop + save/load round-trip.** Empty system pipeline (a no-op tick), but prove `structuredClone`/JSON snapshot save and reload works, and that the render loop reads snapshots correctly. This is the cheapest point to catch "oops, a field isn't serializable" (e.g., a `Map` or class instance leaking into state).
3. **Intent pipeline skeleton** with one trivial intent (`ClaimTile`) end-to-end: UI click → Intent → CommandProcessor → Execution → state mutation → next render. Proves the whole spine before building real systems on top.
4. **Realm entities + population/gold economy system.** First real system in the pipeline array.
5. **Territory expansion system**, reusing the shared grid utility (`gridUtils.ts`) built for neighbor lookups — build this utility generically now since logistics pathfinding and influence-map borders both need it later.
6. **AI realm driver** emitting the same Intents as the human player (`ClaimTile`, economic choices) via a simple heuristic. Validates the "AI and human share one pipeline" property immediately, which is the foundation the priority-matrix and offline-AI layers need.
7. **Abstract combat resolution system** (aggregate, no unit micro per milestone scope).
8. **Command log + scripted-scenario replay harness.** Do this once slice 1's systems exist, not before — it needs real Intents to be meaningful — but do it *before* starting the first deeper layer (vassalage), so that layer can be added test-first against a replayable baseline.

## Integration Points

### Future Layers (this milestone, incremental)

| Layer | Integration Point | Notes |
|-------|--------------------|-------|
| Vassalage/contracts | New `Intent` variants (`ProposeVassalage`, `BreakOath`, `LevyTroops`) + new component kind (`VassalBond: { liege, vassal, terms }`) + new system subscribing to `EventBus` for tribute/tyranny ticks | Needs stable `EntityId`s (Pattern 4) to reference liege/vassal relationships — already in place from slice 1 |
| Logistics/caravans | New entity kind `Caravan` (position-on-grid + route + cargo component) + new system in the pipeline consuming it each tick | Reuses `gridUtils.ts` pathfinding built for territory expansion — this is why that utility should be written generically, not territory-specific, in step 5 of the build order |
| Recruitment/veterancy | Extends the existing army/unit component with new optional fields (`xp`, `veterancyTier`) | Purely additive to a component map — no existing system needs to change; combat system optionally reads the new field |
| Priority-matrix NPC automation | A new AI driver type in `sim/ai/`, emitting the same `Intent` schema as any other driver (e.g., `AssignTask`, `SetPriority`) | Same seam as the slice-1 AI realm driver — this is the direct payoff of making human/AI share one Intent pipeline from day one |
| Offline-AI roles / Home-Anchoring equivalent | No new integration point needed if AI drivers were built decoupled from "is a human watching this realm" — every realm already runs through the identical system pipeline every tick regardless of camera focus | Validate this now at prototype scale: deliberately test that an AI-driven realm's economy/territory keeps advancing while the camera is elsewhere in the UI, since this is the literal mechanic Home Anchoring needs later |

### A Later Server/Multiplayer Milestone

| Seam | What ports forward | Notes |
|------|---------------------|-------|
| `Intent` schema | Becomes the client→server wire message shape (already plain, serializable data) | No redesign — only a transport wrapper (HTTP/WebSocket) around the existing type |
| `CommandProcessor.resolve` | Becomes the server-authoritative validator; client-side copy becomes optimistic-prediction-only | The validator logic doesn't change, only *where* it's trusted |
| `CommandLog` | Becomes the natural shape for a server's input log / lockstep frame log if the project ever returns to the v1.0 deterministic-lockstep design | Direct conceptual continuity with v1.0's "transmit logical actions, not state" networking constraint |
| `EntityId` registry | Becomes the network-safe entity handle; the current prototype's simple incrementing ids can later be swapped for v1.0's packed `[shard:gen:seq]` `EntityId` format (`CLAUDE.md` D-09) without changing any code that merely stores/compares ids | This is exactly why "always reference by id, never by object/array index" (Pattern 4) is worth the minor ceremony now |
| `GameState` snapshot | Becomes the initial-sync payload for a joining client | Already serializable by construction (save/load requirement) |
| Seeded RNG (`rng.ts`) | Becomes the deterministic RNG seed distributed by the server, same role `rand_chacha::ChaCha8Rng` plays in v1.0 | Cheap to adopt now: never call `Math.random()` anywhere in `sim/`; use one seeded PRNG instance threaded through state from tick 1 |

### Internal Boundaries (this milestone)

| Boundary | Communication | Notes |
|----------|----------------|-------|
| `ui/` ↔ `sim/` | Intents only (one direction in), snapshots only (one direction out) | Enforced by lint import-boundary rule, not just convention |
| `render/` ↔ `sim/` | Read-only snapshot | `render/` must never import `CommandProcessor` or any system file |
| `sim/systems/*` ↔ `sim/systems/*` | `EventBus`, not direct function calls, whenever a later-added system reacts to an earlier one | Direct calls are fine within the same system file; cross-system/cross-layer always goes through the bus |
| `sim/ai/*` ↔ `sim/intents/*` | Same `Intent` schema as the human player | This equivalence is the single most load-bearing boundary in the whole document for this milestone's later layers |
| `persistence/*` ↔ `sim/state/*` | Serialize/deserialize `GameState` as plain data | Any non-serializable field (class instance, `Map` without an explicit (de)serializer, closures) added to `GameState` is a latent save/load bug — catch it with the round-trip test from build-order step 2 |

## v1.0 Structural Habits Worth Carrying Over (cheap now, valuable if ported back)

These cost nothing extra to apply in the browser prototype and directly preserve the option of porting validated mechanics into the paused Rust/ECW/Voronoi architecture later:

1. **Deterministic tick loop with a fixed system order + seeded RNG.** v1.0 already enforces `ChaCha8Rng` + fixed-point math for exactly this reason. The TS equivalent (one seeded PRNG, e.g. a small `mulberry32`/`xoshiro128**` implementation, never `Math.random()`) costs one small utility file and nothing else, and is what makes the replay/regression-testing flow (above) actually deterministic.
2. **Strict simulation/rendering separation.** Directly the same shape as v1.0's ECS-server ↔ Godot-client split. Keeping it now means the *mental model* and even some system logic (economy math, territory-claim rules) ports forward conceptually even though PixiJS/Rust specifics don't.
3. **Stable, typed entity identifiers, never raw references/array indices.** Same purpose as v1.0's packed `EntityId` (`[shard:gen:seq]`, `CLAUDE.md` D-09); the prototype's simpler id scheme is forward-compatible because nothing outside the registry ever assumes the id's internal shape.
4. **Command/intent-based mutation only.** The same discipline as v1.0's "no continuous position replication, deterministic lockstep, transmits logical actions not state" constraint — the Intent pipeline here is that constraint's browser-scale expression, and it is the one piece of this architecture most directly reusable if a server authority is added in a later milestone.

Everything else from v1.0 (flecs, Voronoi, QUIC lockstep, ECW clustering, R-Tree/k-d tree spatial stack) is correctly out of scope here and should **not** be re-litigated or partially reimplemented — the explicit value of this milestone is testing design at a scale where none of that machinery is needed.

## Sources

- [OpenFrontIO technical overview (mintlify-hosted docs)](https://www.mintlify.com/openfrontio/OpenFrontIO/technical/overview) — MEDIUM confidence (third-party-hosted docs mirroring the repo; some pages returned HTTP 410 on direct fetch during this research, so details were corroborated via search snippets rather than a live page read)
- [OpenFrontIO intents/executions pattern (mintlify)](https://www.mintlify.com/openfrontio/OpenFrontIO/systems/intents-executions) — MEDIUM confidence, same caveat
- [OpenFrontIO GitHub repository](https://github.com/openfrontio/OpenFrontIO) — HIGH confidence as the primary source; not read directly in this session (fetch unavailable), recommend a direct read of `src/core` if deeper verification is wanted before Phase 1 execution
- [Archon Engine — architecture patterns for grand-strategy engines](https://forgottenhistory.github.io/Archon-Engine/Docs/Engine/architecture-patterns.html) — MEDIUM-HIGH confidence, read directly; independently converges on Command pattern, double-buffered sim/presentation, hybrid snapshot+command-log save/load, registry-based ids
- [Game Programming Patterns — Update Method](https://gameprogrammingpatterns.com/update-method.html) — HIGH confidence, canonical reference for fixed-tick/update separation
- [bitECS vs miniplex community comparisons](https://dev.to/grzott/archetype-ecs-in-typescript-why-i-didnt-use-bitecs-or-miniplex-22cb) — LOW-MEDIUM confidence (WebSearch-sourced, community blog, used only to justify *not* adopting a full ECS library at this scale, not as a positive recommendation)
- `C:\Users\felix\Documents\The Marches\.planning\PROJECT.md` — primary project context (v2.0 milestone scope, v1.0 paused-architecture constraints, Key Decisions log)
- `C:\Users\felix\Documents\The Marches\CLAUDE.md` — v1.0 stack rationale (flecs relationships, EntityId packing, deterministic lockstep, OOP-hierarchy ban) used to justify which v1.0 habits are cheap to carry forward

---
*Architecture research for: The Marches v2.0 Browser Sandbox (Grid Pivot)*
*Researched: 2026-11-29*
