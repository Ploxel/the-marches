# Phase 1: Grid Sandbox Core - Context

**Gathered:** 2026-11-29
**Status:** Ready for planning

<domain>
## Phase Boundary

A human player can play a full match against 2-4 AI realms on a square tile grid — expanding territory, growing an economy, fighting abstract (non-micro) battles, and reaching a legible win/loss outcome — on an architecture (computed ownership via influence function, Realm/Ruler split, pluggable combat resolver, isolated economy module, Intent→Command→Execution pipeline, single fixed tick) built to absorb five more design layers without a rewrite. Requirements: GRID-01, GRID-02, GRID-03, SIM-01, SIM-02, EXP-01, EXP-02, EXP-03, ECON-01, ECON-02, ECON-03, ECON-04, AI-01, AI-02, UI-01, UI-02.

We'll clarify HOW to implement this. New capabilities (fief construction, vassalage, recruitment, logistics, priority matrix, mortality/magic/tactical combat) belong in Phases 2-6 and are captured under Deferred Ideas below, not built here.

</domain>

<decisions>
## Implementation Decisions

### Board (GRID-01)
- **D-01:** Square tile grid (not hex, not Voronoi).
- **D-02:** A new, small, simple generated/hand-made map for this prototype — NOT derived from the existing Eryndor/Azgaar map. The real geography is recovered if/when v1.0 production architecture resumes.

### Combat & attack commitment (EXP-01, EXP-02, EXP-03)
- **D-03:** Replicate Crownage's dual attack modes from day one: **Broad Attack** (tap enemy/neutral land to attack along the whole shared front) and **Directed Offensive** (drag from the border to a specific target tile).
- **D-04:** Both attack modes use a **% slider**: the player sets what percentage of their total army to commit; the remainder stays in reserve. Not all-or-nothing.
- **D-05 (deferred, see below):** Named generals/commanders leading armies (CK3-style) are NOT Phase 1 scope — confirmed viable (Fantasy Map Simulator ships exactly this: a named war commander, tied to a Character entity, per active war) but belongs in Phase 3 (Recruitment) or its own inserted phase.

### Economy & army funding (ECON-01..04)
- **D-06:** Army funding is CK3-style, not Crownage-style: **free levies** from population (capped by territory, as already specified) PLUS **troops raised/maintained beyond the levy cap cost gold continuously from the treasury**. This gives gold real weight in military decisions from Phase 1, not just as a side counter.

### AI opponents (AI-01, AI-02)
- **D-07 (refined after Fantasy Map Simulator's code was analyzed, not just its UI):** AI-01's war-declaration/expansion decision should follow the same *shape* confirmed in Fantasy Map Simulator's v2 (Electron+PixiJS) build: a weighted sum of named biases — military-advantage term + hostility bias (from negative affinity) + expansionism bias + an "ambitious" personality bias — clipped to [0,1], compared against a fixed threshold (their reference value: `declareWeightThreshold: 0.55`). This is a concrete, shippable form of the "greedy but risk-aware" heuristic already decided; use it as the starting formula shape, retune the actual weights/threshold during playtest rather than copying their exact numbers as gospel.
- **D-08 (supersedes the original 3-bucket idea, refined with concrete structure):** AI-02 (attitude toward the player) is a **continuous signed scalar**, built as a **sum of named terms** rather than one opaque counter — e.g. border-adjacency penalty/bonus, at-war penalty, alliance bonus, truce bonus (with a repetition cap), culture-match bonus, superpower-penalty for very large realms. Fantasy Map Simulator's reference values (`borderPenalty: -25`, `inWarPenalty: -500`, `allianceBonus: +30`, `truceBonus: +100`, `cultureBonus: +15`, `superpowerPenalty: -100`) are a starting reference, not locked constants — Phase 1 only needs the player-realm pair, so only the subset of terms that make sense without alliances/culture/superpower concepts needs porting now (e.g. at-war penalty, sustained-peace/trade bonus); the rest becomes relevant once Phase 2 (vassalage/alliances) and later layers land.

### End condition (UI-02)
- **D-09:** Match ends at a dominance threshold (e.g. ~70% of the map) OR total elimination of all rivals (or the player) — whichever comes first. A simple result screen on end; no auto-restart needed yet.

### Visual style (UI-01)
- **D-10:** Lean toward The Marches' minimalist chit/token aesthetic even in this placeholder-grade slice — not pure unstyled placeholder tiles. Specifically: **token color = owning realm** (fixed per-realm color), **token size = population/army strength** (grows/shrinks visibly, Crownage-style). A distinct shape/border for the player's own token vs. AI tokens was considered but NOT selected — same shape, distinguished by color/position for now.

### Claude's Discretion
- Exact dominance-threshold percentage (suggest ~70%, tune during playtest).
- Exact gold-cost curve for above-levy troops (start simple linear cost-per-unit, tune during playtest).
- Exact color palette per realm (flat, distinct, colorblind-reasonable — full heraldry system is Phase 6).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Research (this milestone)
- `.planning/research/SUMMARY.md` — synthesis of stack/features/architecture/pitfalls for v2.0; resolves the ownership-as-computed-field vs. Intent/Command/Execution tension and gives the Phase 1→6 layering rationale.
- `.planning/research/ARCHITECTURE.md` — Intent→Command→Execution pattern, sim/render split, ECS-lite, stable EntityIds, 8-step Phase 1 build order, integration points for every later phase.
- `.planning/research/STACK.md` — PixiJS 8 + Vite 8 + TypeScript 7 + Vitest, no state-management/UI framework, project structure.
- `.planning/research/FEATURES.md` — Phase 1 table stakes/differentiators, the 4 architecture decisions (ownership-as-computed-field, Realm/Ruler split, pluggable CombatResolver, isolated economy module), full MVP definition.
- `.planning/research/PITFALLS.md` — grid lock-in, state tangling, AI-complexity trap, v1.0-ambition regrowth, prototype/production boundary.

### External game studies (design reference, not implementation specs)
- `.planning/reference/Crownage - referencia de diseño.md` — single-gold economy, automatic trade/caravans, broad-attack vs. directed-offensive combat abstraction, population-grows-on-its-own, population-support-by-city rule, AI attitude shifting with trade.
- `.planning/reference/Fantasy Map Simulator - referencia de diseño.md` — continuous signed affinity scalar built from named terms + weighted war-declaration formula with threshold (basis for D-07/D-08, AI-01/AI-02 — includes concrete reference constants from static analysis of the game's v2 Electron+PixiJS build, `app.asar`), named war commanders tied to Character entities (Phase 3 reference), noble Houses model with Influence/Wealth/loyalty-after-losing-a-war + vassal-revolt casus belli (Phase 2 vassalage reference — most mature reference studied so far), 4-slot council with AI auto-appointment (Phase 2 reference), typed "Previous Rulers" table + visual Chronicle + patrilineal/matrilineal inheritance (Phase 6 MORT-01 reference), goods-category trade with export-surplus rules (Phase 4 LOGI reference — closer to Foxhole than Crownage's single gold). Also independently validates this milestone's own `research/ARCHITECTURE.md` recommendation (Web Worker sim/render split, Intent-based state mutation, seeded PRNG per subsystem, explicit float32 determinism) in a shipped game.

### Project design (long-term vision, not Phase 1 scope)
- `.planning/reference/design.md` §2 (Age of Empires grid fief construction) — Phase 2 reference only.
- `.planning/reference/design.md` §10 (influence-map territorial sovereignty) — GRID-02's eventual multi-source extension; Phase 1 implements the trivial single-source version of this same function.

</canonical_refs>

<code_context>
## Existing Code Insights

No existing browser-prototype code yet — this is the first phase of a fresh milestone. The paused v1.0 Rust/Godot codebase (`server-sim/`, `client-gdext/`) is a different stack entirely (see `.planning/archive/v1.0-rust-godot-paused/`) and has no reusable assets for this TS/JS/PixiJS prototype, though `research/ARCHITECTURE.md`'s "v1.0 habits worth carrying over" section (deterministic tick, seeded RNG, sim/render separation, stable entity IDs, command-only mutation) should inform Phase 1's implementation even though no code is shared.

### Integration Points
- GRID-03's `ownerCharacterId` field and SIM-02's Intent/Command pipeline are the two seams Phase 2 (vassalage) and Phase 6 (mortality) will build directly on — per `research/ARCHITECTURE.md`'s integration-point tables.

</code_context>

<specifics>
## Specific Ideas

- Attack UX should feel like Crownage specifically: tap-to-broad-attack vs. drag-to-directed-offensive, both gated by a troop-commitment % slider (D-03/D-04).
- Economy should feel like CK3 specifically for army costs: free levy + paid troops beyond the cap (D-06) — the user explicitly said "para cada ejército que cueste oro, copiemos bastante de CK3."
- AI attitude should feel like Fantasy Map Simulator specifically: a visible signed number per AI realm, not a hostile/neutral/friendly label (D-08).

</specifics>

<deferred>
## Deferred Ideas

- **CK3-style named generals/commanders** (user-raised): confirmed viable and already shipped in Fantasy Map Simulator (named war commander tied to a Character per active war) — candidate for Phase 3 (Recruitment & Veterancy) or its own inserted phase between 2 and 3, NOT Phase 1 (which is explicitly abstract/no-micro combat).
- **Noble Houses model** (Influence/Wealth/Members/Patriarch/Heir, loyalty shifts after losing a war, `casusBelli: "vassal-revolt"`, special vassal-liege trade) from Fantasy Map Simulator — the most mature reference studied for Phase 2 (Vassalage); revisit `.planning/reference/Fantasy Map Simulator - referencia de diseño.md` when discussing Phase 2.
- **4-slot council with AI auto-appointment + manual lock** from Fantasy Map Simulator — Phase 2 reference.
- **Typed "Previous Rulers" table + visual Chronicle** (state-fortune graph, border-evolution snapshots, clickable key-events timeline) + **patrilineal/matrilineal inheritance with configurable female succession** from Fantasy Map Simulator — Phase 6 (MORT-01) reference.
- **Fantasy Map Simulator's goods-category trade system** (caravan routes between nations, export-surplus rules — confirmed via code analysis to be closer to Foxhole's model than Crownage's single gold) — Phase 4 (LOGI) reference; world-gen parameters still not explored (UI toolbar became hidden mid-session), worth a follow-up look before Phase 4 planning if more inspiration is wanted.

### Reviewed Todos (not folded)
None — no pending todos existed for this project at the time of this discussion (all v1.0 todos were archived during the milestone pivot).

</deferred>

---

*Phase: 1-Grid Sandbox Core*
*Context gathered: 2026-11-29*
