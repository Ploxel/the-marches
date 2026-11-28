# Project Research Summary

**Project:** The Marches — v2.0 Browser Sandbox (Grid Pivot)
**Domain:** Browser-based tile-grid territorial strategy prototype (TS/JS, client-only), built as a fast design-validation sandbox ahead of a paused Rust/ECW/Godot/Voronoi production rebuild
**Researched:** 2026-11-29
**Confidence:** MEDIUM-HIGH

## Executive Summary

This milestone is a deliberate architecture downgrade in service of design-validation speed: a 100%-browser, client-only TS/JS tile-grid strategy prototype (PixiJS + Vite + TypeScript, no server, no framework ceremony) that exists to answer "does The Marches' layered design actually feel good?" before paying again for the heavyweight Rust/ECW/Godot/Voronoi production stack. Experts building this class of game (Crownage, OpenFront.io, OpenFrontIO's own open-source engine, Archon Engine) converge independently on the same shape: a small, dependency-free, deterministic simulation core that owns all rules state as plain serializable data, mutated only through a single validated-command pipeline, rendered by a presentation layer that reads snapshots and never writes to them. That convergence across unrelated shipped projects is the strongest signal in this research — it is not a Marches-specific invention, it is how this genre is built when done right.

The recommended approach is: PixiJS for rendering (not a full game engine — this is a rendering primitive, not a physics/scene/asset pipeline this prototype needs), plain TypeScript classes/component-maps for state (no ECS library, no state-management framework — both are solving problems this scale doesn't have), and an **Intent → CommandProcessor → Execution** mutation pipeline over a single `GameState` object from the very first tick. Slice 1 (the Crownage-equivalent baseline: tile grid, per-tile ownership, territory expansion, abstract combat, single-currency economy, auto-growing population, greedy-but-risk-aware AI) is the first playable phase, but its implementation choices are far more consequential than its visible scope suggests: four architecture decisions flagged in FEATURES.md — ownership-as-computed-field, Realm/Ruler entity split, pluggable combat resolver, isolated economy module — are each cheap to do right now and expensive to retrofit once five more design layers (vassalage, fief construction, logistics, recruitment, priority matrix, mortality, magic, tactical combat) start reading and depending on Slice 1's data shapes.

The key risk is not technical difficulty — every individual piece here (grid math, a tick loop, a greedy AI heuristic) is well-trodden ground — it is **discipline drift**: re-growing v1.0's production ambition inside a tool meant to be cheap and crude (Pitfall 4), coupling rules logic to the rendering/UI layer because it's faster to wire up that way today (Pitfalls 2 and 6), or shipping multiple un-playtested layers before validating each one (Pitfall 7). Mitigation is structural, not aspirational: enforce the sim/render boundary with a lint rule from day one, keep a seeded deterministic tick loop with save/load and scripted-replay as a day-2 deliverable (not a later nice-to-have), and treat each of the six layering phases below as gated by a written playtest verdict before the next one starts.

## Key Findings

### Recommended Stack

The stack is intentionally minimal and framework-averse: **PixiJS 8.23.0** for rendering (scene graph + pointer picking, WebGL by default — do not force WebGPU given an unverified-but-plausible Windows+Chrome blank-canvas report), **TypeScript 7.0.x** for static typing (the new Go-native "Corsa" compiler makes this effectively free for iteration speed), and **Vite 8.4.0** (Rolldown/Oxc toolchain) for the dev server and build, scaffolded via the official `vanilla-ts` template with zero backend. Supporting libraries are added only when a concrete need arises: `honeycomb-grid` only if hex (not square) grid is chosen, `pathfinding` only once multi-tile movement is needed, `idb-keyval` only if `localStorage` outgrows itself, `vitest` from day one for pure sim-logic unit tests.

**Core technologies:**
- **PixiJS 8.23.0**: 2D rendering, tile/token picking — chosen over Phaser 4 and raw Canvas2D because it's a rendering primitive with built-in hit-testing, not a full game-engine's worth of unused physics/audio/scene-manager ceremony
- **TypeScript 7.0.x**: static typing for sim state, refactor safety as 6+ later layers get added — chosen over plain JS because this milestone is explicitly building "an architecture skeleton that can take on later layers" (PROJECT.md)
- **Vite 8.4.0**: dev server + build — chosen over hand-configured esbuild because esbuild's serve mode has no HMR/CSS pipeline; Vite already uses Oxc (esbuild-class) under the hood for dev, so "raw esbuild" buys no speed

**Explicitly avoided:** any ECS framework (bitecs/miniplex — no payoff at this entity count), state-management frameworks (Redux/Zustand/MobX — solving a component-tree problem this project doesn't have), a UI framework (React/Vue/Svelte — HUD is a resource bar and an end-turn button), multiplayer/networking libraries, a backend of any kind, and WebGPU-forced rendering.

### Expected Features

Slice 1 is a Crownage-equivalent baseline, cross-validated against OpenFront.io and the `.io` territory-conquest genre broadly (Conquest.io, FrontWars). The genre pattern is remarkably consistent across independently-built games, which raises confidence that Slice 1's scope is correctly calibrated, not guessed.

**Must have (table stakes):**
- Tile grid with per-tile ownership, 1 player realm + 2-4 AI realms with distinct colors
- Territory expansion via committing troops against adjacent neutral/enemy tiles
- Abstract front-based combat resolution (troop count × border length × terrain modifier) — no unit micro
- Single abstract gold currency accruing from territory; auto-growing population (no villager micro)
- AI opponents with a greedy-but-risk-aware border-scoring heuristic
- A tick/turn loop driving economy + AI + combat together; a session end condition (dominance/elimination)
- Minimal UI: map, realm info panel, attack/troop-commit control

**Should have (differentiators, safely deferrable under time pressure but recommended to pull forward):**
- Cities/settlements as population-cap anchors — independently validated by both Crownage's 0.4.0 balance change and OpenFront; cheap (one tile-type + a formula) and the single most load-bearing "does conquest-only feel hollow" signal available
- Terrain modifiers on attack speed/defense; AI "attitude" shifting with sustained non-aggression; a simple auto-trade income bonus between own cities (explicitly a stand-in slated for full replacement by Slice 4 logistics)

**Defer (anti-features for this milestone):** unit-level tactical micro-combat, multi-resource production chains/physical cart logistics, irregular Voronoi topology, persistent multiplayer accounts/Home Anchoring, DM/GM mode and asymmetric non-lord roles, polished art/shader work. Each of these is already fully designed for the production rebuild and has no substrate to attach to yet in a single-tab, one-human-vs-AI prototype — building any of them now is pure premature architecture.

### Architecture Approach

The governing reference (OpenFrontIO, corroborated independently by Archon Engine's grand-strategy architecture docs) converges on a headless, deterministic simulation core — `GameState` as the single mutable source of truth, mutated only via an **Intent → CommandProcessor → Execution** pipeline, advanced by a fixed-order **System Pipeline** (economy → territory → combat → later layers), decoupled from rendering via a read-only snapshot boundary. A pub/sub `EventBus` lets later systems (vassal tribute, logistics movement) react to earlier ones without editing them. Every entity (realm, character, army, caravan) gets a stable, opaque `EntityId` from a registry — never a raw array index or object reference — which is what makes save/load, vassal-bond relationships, and a future server boundary all cheap later instead of a rewrite.

**Major components:**
1. **`GameState`** — tile grid, realms, entities, tick counter; plain serializable data, zero engine/DOM references
2. **`IntentQueue` → `CommandProcessor` → `System Pipeline`** — the only path that mutates state; validates, executes, then runs economy/territory/combat (and later layers) in fixed order each tick
3. **`EntityRegistry`** — issues stable IDs; relationships (ownership, vassal bonds, caravan routes) store IDs, never references
4. **`Renderer`/`UI`** — reads the last committed immutable snapshot only; never imports `CommandProcessor` or mutates state
5. **`SnapshotStore` / `CommandLog`** — save/load plus a seed+Intent replay log for deterministic regression testing of new layers against old ones

The same seams (`Intent` schema, `CommandProcessor.resolve`, `EntityId` registry, seeded RNG) are explicitly identified as the parts that would port forward conceptually to a future server milestone or to the paused v1.0 Rust stack, without requiring this prototype's code to be reused directly.

### Critical Pitfalls

1. **Grid representation lock-in** — raw `x±1, y±1` arithmetic spreading into combat/economy/UI code instead of routing through one `neighbors()/distance()` module. Fix in Slice 1; retrofitting after 5+ systems depend on it is a project-wide rewrite.
2. **No single authoritative game-state object** — rules state (gold, ownership) tangled with UI/animation state. Fix in Slice 1 by keeping one plain world-state object, mutated only through the Intent pipeline; this is the same discipline as Architecture's Pattern 1 and Anti-Pattern 1/2.
3. **AI complexity trap** — building a "smart" search-based AI tuned against Slice 1's rules, which then silently breaks or needs re-tuning every time a later layer (vassalage, logistics) changes what "a good move" means. Keep AI deliberately dumb (scripted/FSM) through early layers; only invest in smarter AI once a layer has stabilized.
4. **Re-growing v1.0's ambition inside the "quick prototype"** — building generic abstractions/frameworks before a second concrete use case exists, because the "correct" production version is already designed and psychologically hard to resist. Counter with an explicit "crude is fine" rule and a parking-lot doc for production-rebuild ideas.
5. **Layering complexity faster than playtesting can validate it** — starting the next layer before the current one has a written playtest verdict, which makes it impossible to tell which layer caused a given problem. Make "playtest + written verdict" a literal phase-done criterion, with a feature flag per layer for isolation.

## Cross-File Tensions Resolved

### Tension 1 — Ownership-as-computed-field is compatible with (and is an instance of) the Intent/Command/Execution + single-source-of-truth pattern

FEATURES.md flags Decision #1 — tile ownership computed via an influence-map function rather than a direct flood-fill mutation — as the highest-leverage, highest-risk-if-deferred Slice 1 decision, because The Marches' real design (§10) uses radially-decaying influence from castles/towers/armies, net allied-minus-enemy per tile, not a flag that combat events flip directly. ARCHITECTURE.md's Intent/Command/Execution pipeline and PITFALLS.md's "single authoritative game-state object" pattern (Pitfall 2) both accommodate this cleanly, **and confirm it's the correct shape, not a competing one**:

- Intents/Executions mutate the *influence sources* (army positions, garrison size, castle placement) — plain committed state, exactly like any other field.
- `territorySystem`, one ordinary step in the fixed-order System Pipeline (alongside `economySystem`, `combatSystem`), reads those sources each tick and **writes the derived `owner` field back into the same `GameState` object** as part of the deterministic tick — the same place every other system writes its output.
- This is explicitly *not* a second mutable copy of ownership living somewhere else (which would violate Pitfall 2's single-source-of-truth rule and Anti-Pattern 2's "don't let a second place hold the truth"). It is one more computed column in the one state object, recomputed from committed inputs on a fixed schedule — structurally identical to how `economySystem` computes gold-from-territory each tick.
- Net effect: implementing the trivial single-source influence function now (one capital per realm, flat decay) costs barely more than flood-fill, and later adding more influence sources (towers, armies-in-the-field) is purely "add more inputs to the same function" — no rewrite of the ownership-authority model, and no architectural change to how the System Pipeline or Intent pipeline work. **Recommendation for the roadmapper: require Decision #1 (trivial influence-as-computed-field, implemented as a `territorySystem` pipeline step) as an explicit Phase 1 deliverable, not an optional refinement.**

### Tension 2 — FEATURES.md's slice sequence is the roadmap backbone

FEATURES.md's recommended layering order is not a parallel/alternative view to be reconciled with the architecture or pitfalls research — it **is** the phase sequence this research recommends adopting directly, because its dependency graph (fief construction before recruitment/logistics/priority-matrix; ruler/character entities before vassalage/heraldry/mortality; multi-resource production before logistics) is the load-bearing constraint, and ARCHITECTURE.md's build order and PITFALLS.md's phase-gating both assume exactly this kind of incremental, validated-before-next layering. Concretely:

- **Phase 1 = Slice 1**: the first playable sandbox (grid + computed ownership + abstract combat + single-currency economy + AI + session end condition), built on the four cheap-now/expensive-later architecture decisions (ownership-as-computed-field, Realm/Ruler split, pluggable combat resolver, isolated economy module) plus the Intent/CommandProcessor/System-Pipeline spine from Architecture's suggested build order.
- **Phase 2 = Slice 2**: fief construction (AoE-style grid placement) and vassalage/feudal contracts, which FEATURES.md flags as safe to build **in parallel** since fief construction is a tile/building concern and vassalage is a relationship/diplomacy concern — both depend only on Phase 1 primitives (tile grid; Realm/Ruler split) already in place.
- **Phase 3 = Slice 3**: recruitment & veteran progression (needs Phase 2's fiefs/barracks) plus heraldry (needs Phase 2's ruler/rank concepts), with multi-resource production groundwork prepared as prep for Phase 4.
- **Phase 4 = Slice 4**: streaming logistics economy (Foxhole-style) — this **replaces**, not extends, Phase 1's single-gold economy module, which is exactly why that module was required to sit behind a clean boundary (Decision #4) from day one.
- **Phase 5 = Slice 5**: priority matrix (RimWorld-style), which needs individual NPC worker entities inside fiefs — the biggest population-model change in the sequence, correctly sequenced last among the "normal" layers because it depends on everything built in Phases 2-4.
- **Phase 6+ = Slice 6+**: asymmetric PK/CK mortality + low-fantasy ritual magic (paired — both need character entities with life-pools/corruption stats) and the hybrid tactical sub-map combat (slots in beside, not instead of, Phase 1's pluggable `CombatResolver`).

Home Anchoring, asymmetric non-lord roles, and DM/GM mode are **not a candidate layer for this milestone at all** — all three presuppose real persistent multiplayer, explicitly out of scope. The roadmapper should treat this six(-plus)-phase sequence as the default backbone and should not re-derive phase ordering from scratch; the dependency graph in FEATURES.md is the citable justification for each phase boundary.

## Implications for Roadmap

### Phase 1: Grid Sandbox Core (Slice 1)
**Rationale:** Every later layer (territory, AI, cities, influence-map borders, vassalage) reads tile ownership and realm state; this is also the one phase whose underlying architecture decisions (computed ownership, Realm/Ruler split, pluggable combat resolver, isolated economy) are cheap now and a rewrite later if skipped.
**Delivers:** A playable grid+economy+combat+AI loop matching the Crownage/OpenFront baseline, built on the Intent→CommandProcessor→System-Pipeline spine, with save/load and a scripted-replay harness as exit criteria (not optional polish).
**Addresses:** All Slice 1 table-stakes features from FEATURES.md; recommend pulling cities-as-population-anchors forward into this phase given its independently-validated, low-cost signal value.
**Avoids:** Pitfalls 1 (grid lock-in), 2 (tangled state), 3 (AI complexity trap — keep AI deliberately dumb here), 6 (rendering/engine coupling), 9 (mistaking Crownage parity for design validation — this phase is explicitly a substrate, timeboxed, not a target to polish).

### Phase 2: Fief Construction + Vassalage (Slice 2, parallel tracks)
**Rationale:** FEATURES.md's dependency graph marks these as independently buildable once Phase 1's tile grid and Realm/Ruler split exist — fief construction is a tile/building concern, vassalage is a relationship concern between the character entities Phase 1 already stubbed.
**Delivers:** AoE-style buildable layer on the existing grid + feudal contract mechanics (troop levies, taxes, tyranny meter) between named rulers.
**Uses:** Phase 1's `EntityId` registry and `ownerCharacterId` field (already present per Decision #2), the `EventBus` for tribute/obligation ticks, new `Intent` variants (`ProposeVassalage`, `BreakOath`) that are purely additive to the existing pipeline.
**Implements:** New component kinds (`VassalBond`, buildable-tile layer) added to the existing component-map model — no existing system needs modification, per Architecture's additive-layering guarantee.

### Phase 3: Recruitment/Veterancy + Heraldry (Slice 3)
**Rationale:** Recruitment needs Phase 2's barracks/fiefs to recruit from; heraldry needs Phase 2's ruler/rank concepts to attach to. Also the natural point to lay multi-resource production groundwork ahead of Phase 4's logistics replacement.
**Delivers:** Veteran-progression troops, knighthood-gated heraldry, and production-building scaffolding.
**Avoids:** Pitfall 7 (layering faster than playtesting) — this phase should not start until Phase 2 has a written playtest verdict.

### Phase 4: Streaming Logistics Economy (Slice 4)
**Rationale:** Deliberately replaces, not extends, Phase 1's single-gold economy — this is why that module was required to be isolated behind a boundary from day one (Decision #4).
**Delivers:** Foxhole-style physical-cart resource movement between fiefs/depots, reusing the generic grid-pathfinding utility built during Phase 1's territory-expansion system.
**Research flag:** Highest architectural risk of the whole roadmap — swapping the economic model wholesale is nontrivial even behind a clean module boundary; needs its own design-validation pass before implementation starts.

### Phase 5: Priority Matrix (Slice 5)
**Rationale:** Needs individual NPC worker entities living inside fiefs — the single largest population-model change in the sequence (realm-scalar population → per-NPC task assignment), correctly sequenced after fiefs/production/logistics exist to assign work against.
**Delivers:** RimWorld-style task-priority automation for fief labor.

### Phase 6+: Mortality + Magic + Tactical Combat (Slice 6+)
**Rationale:** PK/CK mortality and ritual magic both need character entities with life-pools/corruption stats — a natural pairing; the hybrid tactical sub-map slots beside (not instead of) the `CombatResolver` interface established in Phase 1.
**Delivers:** Dynastic succession mechanics, low-fantasy ritual magic (utility/weather/structural, no combat magic per constraints), and optional tactical zoom-in combat.
**Research flag:** Needs dedicated research when scheduled — tactical sub-map transition/initiative design and dynastic-succession mechanics are the least-explored areas in this research pass.

### Phase Ordering Rationale

- Ordering is dependency-driven, not difficulty-driven: Phase 2's two tracks can run in parallel precisely because FEATURES.md's dependency graph shows no edge between them, only shared edges back to Phase 1 primitives.
- Phase 4 is deliberately sequenced as a replacement, not an extension, of Phase 1's economy — the roadmap should flag this explicitly as a "swap the module, not add to it" phase so it isn't planned as incremental extension work.
- Every phase boundary after Phase 1 should carry an explicit playtest-verdict gate (Pitfall 7) and should not start until the prior phase's verdict is written — this is a standing roadmap rule, not a one-off phase note.

### Research Flags

Needs research during planning: **Phase 4** (logistics economic-model swap — highest technical+design risk), **Phase 6+** (tactical sub-map combat transition, dynastic mortality mechanics — least-explored in this pass).
Standard patterns, skip research-phase: **Phase 1** (genre pattern cross-validated across 4 independent shipped games plus 2 independent architecture references — among the best-sourced findings in this research), **Phase 2** and **Phase 3** (additive component/Intent extensions to an already-validated pipeline, low architectural novelty).

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM-HIGH | Library/version choices verified against npm registry and official docs; head-to-head tile-grid rendering performance benchmarks are thin/anecdotal across the ecosystem |
| Features | MEDIUM | Cross-validated across 3+ live genre examples (Crownage, OpenFront.io, Conquest.io/FrontWars-class) plus adjacent-genre AI post-mortems; all WebSearch-sourced and triangulated, not Context7/official-doc verified — no official docs/SDKs exist for this specific genre |
| Architecture | MEDIUM-HIGH | Patterns cross-verified against a real shipped browser strategy game (OpenFrontIO) and an independent grand-strategy engine (Archon Engine) converging on the same shape; primary OpenFrontIO GitHub source wasn't directly fetched this session (third-party-hosted docs used instead) |
| Pitfalls | MEDIUM | Grid/coordinate and engine-architecture findings are HIGH (multiple independent recent sources incl. a shipped 4X engine writeup); solo-dev scope-creep findings are MEDIUM (consistent postmortem themes, no exact-scenario postmortem); AI-opponent findings are MEDIUM (academic+practitioner agreement, no browser-strategy-specific postmortem) |

**Overall confidence:** MEDIUM-HIGH

### Gaps to Address

- **OpenFrontIO primary source unread:** architecture research recommends a direct read of `src/core` on GitHub before Phase 1 execution to verify the Intent/Execution pattern details beyond third-party mirrored docs (some pages returned HTTP 410 during this research).
- **PixiJS WebGPU blank-canvas report is single-source, unverified:** low risk since WebGL remains the default and recommended path, but worth a quick manual check on the dev's actual Windows+Chrome setup before relying on `autoDetectRenderer` blindly.
- **No tile-grid-specific rendering benchmark exists** comparing PixiJS vs Phaser vs raw Canvas2D at this project's likely scale (dozens-to-low-hundreds of tiles) — not a blocker given the scale is small, but flag if grid size grows materially beyond "low hundreds of tiles" during Slice 1.
- **Phase 4 (logistics) and Phase 6+ (tactical combat, mortality) design detail is thin** in this research pass relative to Phase 1-3 — both are flagged above as needing dedicated research when their roadmap phase is reached, not now.
- **Square vs hex grid choice is left open** by STACK.md (both are supported, isolated behind a `grid/` interface) — this is a design decision for Phase 1 execution, not a research gap, but the roadmapper should confirm it's made explicitly early in Phase 1 rather than drifting.

## Sources

### Primary (HIGH confidence)
- [PixiJS v8 launch blog](https://pixijs.com/blog/pixi-v8-launches) and official PixiJS 8.x docs (Application.d.ts, Events, Culler, Performance Tips)
- [TypeScript 7.0 RC announcement — Microsoft DevBlogs](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0-rc/)
- [Vite 8 announcement](https://vite.dev/blog/announcing-vite8.html) and [Vite 7 "why" docs](https://v7.vite.dev/guide/why)
- npm registry version checks run 2026-11-29 for all recommended/alternative packages
- [OpenFrontIO GitHub repository](https://github.com/openfrontio/OpenFrontIO) (primary source identified, not directly fetched this session — see Gaps)
- [Game Programming Patterns — Update Method](https://gameprogrammingpatterns.com/update-method.html)
- [Red Blob Games — Hexagonal Grids / Grid parts](https://www.redblobgames.com/grids/hexagons/)
- `C:\Users\felix\Documents\The Marches\.planning\PROJECT.md`, `CLAUDE.md`, `Planning\design.md`

### Secondary (MEDIUM confidence)
- [OpenFrontIO technical overview / intents-executions docs (mintlify mirror)](https://www.mintlify.com/openfrontio/OpenFrontIO/technical/overview)
- [Archon Engine architecture-patterns docs](https://forgottenhistory.github.io/Archon-Engine/Docs/Engine/architecture-patterns.html)
- [OpenFront.io gameplay guides (aggregated)](https://www.mintlify.com/openfrontio/OpenFrontIO/guides/gameplay)
- [dev.to — Inside the architecture of a 4X strategy game](https://dev.to/ernest_dev/inside-the-architecture-4x-strategy-game-one-core-for-local-play-ai-and-multiplayer-8l1)
- [Jeff Atwood — The Prototype Pitfall](https://blog.codinghorror.com/the-prototype-pitfall/)
- [Wayline — Why Indie Timelines Implode](https://www.wayline.io/blog/indie-timelines-postmortem); [Wayline — Scope Freeze vs Scope Creep](https://www.wayline.io/blog/scope-freeze-vs-scope-creep-solo-dev)
- [Game Developer — Building AI for Games that Scales](https://www.gamedeveloper.com/game-platforms/building-ai-for-games-that-scales)
- Conquest.io / FrontWars genre pattern aggregation (crazygames.com, spacewavesgame.io)
- Halite bot postmortems and community AI-design discussion (adjacent-genre corroboration)

### Tertiary (LOW confidence)
- Unverified 2026 JP blog report of PixiJS WebGPU blank-canvas issue on Windows+Chrome integrated GPUs
- WebSearch-sourced PixiJS vs Phaser tile-grid performance comparison (no rigorous tile-grid-specific benchmark found)
- bitECS vs miniplex community blog comparison (used only to justify not adopting a full ECS, not as a positive claim)

---
*Research completed: 2026-11-29*
*Ready for roadmap: yes*
