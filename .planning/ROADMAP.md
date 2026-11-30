# Roadmap: The Marches — v2.0 Browser Sandbox (Grid Pivot)

## Overview

v2.0 is a deliberate architecture downgrade in service of design-validation speed: a 100%-browser, client-only TS/JS tile-grid strategy prototype that answers "does The Marches' layered design actually feel good?" before the project commits again to the paused Rust/ECW/Godot/Voronoi production stack (archived at `.planning/archive/v1.0-rust-godot-paused/`). Phase numbering restarts at 1 for this milestone. The journey runs from a single playable grid+economy+combat+AI loop (Phase 1) through two independently-addable layers — fief construction and vassalage (Phase 2) — into recruitment/heraldry (Phase 3), a wholesale economy-model swap to streaming logistics (Phase 4), a population-model change to per-NPC priority work (Phase 5), and finally the mortality/magic/tactical-combat layer that needs real character entities to exist first (Phase 6). Every phase after Phase 1 is additive to Phase 1's data shapes, not a rewrite of them — which is why Phase 1's four architecture decisions (computed ownership, Realm/Ruler split, pluggable combat resolver, isolated economy module) are required foundational work, not polish.

**Granularity note:** `config.json` sets `granularity: "coarse"` (typically 3-5 phases). This roadmap retains 6 phases instead of compressing, because REQUIREMENTS.md's traceability table and research/SUMMARY.md independently converge on 6 dependency-driven layers, each gated by its own playtest verdict before the next starts (research/PITFALLS.md Pitfall 7). Merging phases to hit a lower count would hide exactly the layering discipline the research flags as the project's biggest risk (discipline drift / building ahead of playtesting). No structural reason was found to deviate from the proposed mapping — it is followed as-is.

**Research signal carried into phase notes:** Phase 1-3 are standard, cross-validated patterns (research/SUMMARY.md: "skip research-phase"). Phase 4 (logistics economic-model swap) and Phase 6 (tactical sub-map transition, dynastic mortality) are flagged "needs research during planning" — a future `/gsd-plan-phase 4` or `/gsd-plan-phase 6` run should spawn research before planning, not skip it.

## Phases

> **Web prototype versions:** releases are tracked in `VERSIONS-WEB.md` (v0.2 = current: fiefs + vassalage), with backlog items in `todos/pending/`. Phases below are the build log; versions are the release plan.

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

- [x] **Phase 1: Grid Sandbox Core** - Playable grid+economy+combat+AI loop with computed ownership, Realm/Ruler split, pluggable combat resolver, isolated economy module, and the Intent→Command→Execution pipeline, all on one fixed tick (completed 2026-11-29)
- [x] **Phase 01.1: Crownage-style look and feel (INSERTED)** - Procedural continent, texture render, wave conquest, Crownage HUD (first pass 2026-11-29)
- [ ] **Phase 01.2: Map armies (INSERTED)** - Paradox-style army stacks: raise, march, battle, siege, occupy
- [ ] **Phase 01.3: Counties and CK3 armies (INSERTED)** - Counties with development/control/buildings, levies, men-at-arms, commanders
- [x] **Phase 01.35: Single world map at scale (INSERTED)** - User's Azgaar map (~7,500 × 4,200 km) imported as a fixed asset; ~1,000 dynamic counties; county-level ownership and province-graph movement
- [ ] **Phase 01.36: Visual polish — borders and growing cities (INSERTED)** - Smooth vector realm/county borders, soft territory fill, settlements that grow with population
- [ ] **Phase 01.4: CK3 battles and war (INSERTED)** - Battle phases, supply/attrition, fort sieges, merge/split
- [x] **Phase 01.5: Diplomacy (INSERTED)** - Casus belli, war score, peace, pacts, alliances
- [ ] **Phase 2: Fief Construction + Vassalage** - (slice 1 done 2026-11-29: duchies + vassals, see phases/02-provinces-and-vassals) AoE-style buildable grid layer and feudal vassalage contracts, built in parallel on Phase 1 primitives
- [ ] **Phase 3: Recruitment & Veterancy + Heraldry** - Local troop recruitment with veteran progression, plus knighthood-gated heraldry
- [ ] **Phase 4: Streaming Logistics Economy** - Foxhole-style physical resource transport that replaces Phase 1's single-gold economy module wholesale
- [ ] **Phase 5: NPC Priority Matrix** - RimWorld-style numerical task-priority automation for individual fief workers
- [ ] **Phase 6: Mortality + Magic + Tactical Combat** - Asymmetric PK/CK dynastic mortality, low-fantasy ritual magic, and tactical sub-map combat on the Phase 1 resolver interface

## Phase Details

### Phase 1: Grid Sandbox Core

**Goal**: A human player can play a full match against 2-4 AI realms on a tile grid — expanding territory, growing an economy, fighting abstract battles, and reaching a legible win/loss outcome — on an architecture (computed ownership, Realm/Ruler split, pluggable combat resolver, isolated economy module, Intent→Command→Execution pipeline, single fixed tick) built to absorb five more design layers without a rewrite.
**Depends on**: Nothing (first phase)
**Requirements**: GRID-01, GRID-02, GRID-03, SIM-01, SIM-02, EXP-01, EXP-02, EXP-03, ECON-01, ECON-02, ECON-03, ECON-04, AI-01, AI-02, UI-01, UI-02
**Success Criteria** (what must be TRUE):

  1. Player can open the browser tab and see a tile grid with their own realm, 2-4 AI realms, and neutral tiles visually distinguished by color, alongside a minimal HUD showing their own gold, population, and a troop-commit control
  2. Player can commit troops to attack an adjacent neutral or enemy tile, and the outcome visibly depends on troop count, shared border length, and the attacked tile's terrain type, resolved through one shared combat-resolver function
  3. Tile ownership visibly updates each tick purely as a computed result of each realm's influence sources (never a directly-set flag) — adding a second influence source to a realm changes which tiles it owns with no other system touched — and every realm has its own linked Ruler entity from creation, even though slice-1 rulers carry no traits or mortality yet
  4. Every state change in a running match — human-issued or AI-issued — flows through the same Intent→Command→Execution pipeline on a single fixed tick loop, so economy, AI decisions, and combat resolve deterministically in the same order every tick
  5. Realm gold and population grow automatically from controlled territory and cities (without manual labor assignment), connected cities generate a visible trade-income bonus, AI realms expand using a greedy risk-aware heuristic while tracking an attitude score toward the player that worsens on attack and improves with sustained peace, and a match ends at a dominance threshold or full elimination with a legible outcome screen

**Plans**: 8 plans
Plans:
**Wave 1**

- [x] 01-01-PLAN.md — Project scaffold & tooling (Vite+TS+PixiJS+Vitest, import-boundary test, package legitimacy checkpoint)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 01-02-PLAN.md — Core state, grid & intent contracts (GameState/Realm/Ruler/InfluenceSource, squareGrid utils, Intent union + queue, seeded RNG, event bus)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 01-03-PLAN.md — Combat resolver & economy module (pure functions: EXP-02/03 terrain combat, ECON-01..04 + D-06 army funding)
- [x] 01-04-PLAN.md — Command processor & territory system (SIM-02 validation gate, GRID-02 single-writer ownership sweep)
- [x] 01-05-PLAN.md — AI driver (AI-01 expansion heuristic, AI-02 attitude scalar)

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 01-06-PLAN.md — Systems pipeline & fixed tick loop (economySystem/combatSystem/endConditionSystem/tick.ts wiring, SIM-01/EXP-01/UI-02 end to end)

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 01-07-PLAN.md — PixiJS render layer (TileLayer/TokenLayer, realm colors, renderLoop, world bootstrap — GRID-01)

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 01-08-PLAN.md — Attack input, HUD & match outcome (tap/drag attack input, resource bar, outcome screen — EXP-01/UI-01/UI-02 complete)

**UI hint**: yes

### Phase 01.1: Crownage-style look and feel (INSERTED)

**Goal:** The sandbox looks and plays like a real browser territory game — Crownage's look and essence (medieval realms on a pixel map, jewel-tone translucent realms, rotated serif names, bottom control bar) built on OpenFront's proven techniques (single-texture map, wave attacks, logistic population). Rebuilt with our own code after the Phase 1 playtest ("se ve fatal").
**Requirements**: GRID-01, EXP-01, EXP-02, EXP-03, ECON-01, ECON-02, ECON-03, AI-01, AI-02, UI-01, UI-02 (re-delivered at the new quality bar)
**Depends on:** Phase 1
**Canonical refs:** `.planning/reference/Crownage - referencia de diseño.md`, `.planning/reference/OpenFront - referencia de diseño.md`, `.planning/phases/01.1-crownage-style-look-and-feel/01.1-CONTEXT.md`
**Success Criteria** (what must be TRUE):
  1. A full-screen, procedurally generated map (~200×130 tiles: sea, coast, plains, grass, forest, hills, mountains with relief shading, rivers) renders as a single texture with smooth wheel zoom to cursor and pan.
  2. The player picks a starting location; realms show as translucent jewel-tone fills with crisp borders, and each realm's name is drawn in serif capitals rotated along its territory with its population below.
  3. Tapping enemy or open land launches an attack that advances as a visible wave along the whole shared front, costing troops per tile by terrain and defence; dragging sends a wave aimed at a point; the attack % slider sets how many troops go.
  4. Population grows logistically toward a cap set by land and settlements; gold accrues and buys new settlements; AI kingdoms expand, fight each other and the player, and minor polities hold their ground until conquered.
  5. The HUD matches Crownage's layout: realm card + leaderboard (top-left), hover card (top-center), clock (top-right), control bar (bottom-center), event feed — and a match ends with a legible victory/defeat screen.
**Plans:** executed inline (live browser iteration), summary in 01.1-SUMMARY.md

### Phase 01.2: Map armies (INSERTED)

**Goal:** War against realms is fought by visible armies (Paradox-style stacks) that are raised from population at settlements, march across the map, fight battles when they meet, besiege settlements and occupy land — while expansion into unclaimed land stays a cheap colonisation wave.
**Requirements**: EXP-01, EXP-02, AI-01, UI-01
**Depends on:** Phase 01.1
**Canonical refs:** `.planning/phases/01.2-map-armies/01.2-CONTEXT.md`
**Success Criteria** (what must be TRUE):

  1. Player raises an army at a settlement from population; it appears on the map as a token with its size
  2. Selecting an army and right-clicking moves it along a land path; it occupies enemy tiles it passes and around it
  3. Two hostile armies on adjacent tiles fight a battle that resolves over several ticks with visible losses; the loser retreats or is destroyed
  4. An army sitting on an enemy settlement besieges it and takes it after a delay; taking the capital collapses the defender's hold on nearby land
  5. AI kingdoms raise, move and fight with armies, and defend their settlements

**Plans:** executed inline (live browser iteration), summary in 01.2-SUMMARY.md

### Phase 01.3: Counties and CK3 armies (INSERTED)

**Goal:** Land is managed as counties (one per settlement) with development, control, holding type and buildings, and armies are raised CK3-style from county levies plus gold-bought men-at-arms regiments under named commanders — no longer tied to the attack slider.
**Depends on:** Phase 01.2
**Canonical refs:** `.planning/phases/01.3-counties-and-ck3-armies/01.3-CONTEXT.md`
**Success Criteria** (what must be TRUE):

  1. Clicking a settlement opens its county: development, control, holding type, levies, tax, buildings under construction
  2. Raising an army draws levies from counties and chosen men-at-arms regiments, led by a commander
  3. Men-at-arms of different types are bought with gold, cost upkeep and counter each other in battle
  4. Conquered counties start at low control and yield little until it recovers
  5. AI buys regiments, raises levies, and minor polities defend themselves with levies

**Plans:** executed inline (live browser iteration), summary in 01.3-SUMMARY.md

### Phase 01.35: Single world map at scale (INSERTED)

**Goal:** The game is played on one fixed fantasy world — the user's Azgaar map (~7,500 × 4,200 km, ~9 M km² of land) — imported once into a deterministic binary asset (terrain, height, rivers, fertility). About 1,000 counties are generated by the game over that geography and may change during play. Ownership, occupation and army movement work per county (province graph), so the simulation and future lockstep multiplayer scale.
**Depends on:** Phase 01.3
**Canonical refs:** `.planning/reference/Mapa único - escala y plan.md`, `.planning/reference/ref-map/`
**Constraints (user):** physical geography only from Azgaar; cultures, religions and provinces are simulated dynamically by the game.
**Plans:** TBD — blocked on the user's Azgaar full JSON export

### Phase 01.36: Visual polish — borders and growing cities (INSERTED)

**Goal:** The map looks finished: smooth vector borders (realm lines crisp, county lines faint), territory fill with a soft coloured inner edge instead of pixel borders, and settlements drawn by population tier (hamlet to great city) that visibly grow, with more detail when zoomed in (Crownage-style).
**Depends on:** Phase 01.35
**Plans:** executed inline (live browser iteration)

### Phase 01.4: CK3 battles and war (INSERTED)

**Goal:** Battles resolve in phases (manoeuvre, main, pursuit) with a visible advantage breakdown; armies suffer attrition over the supply limit; sieges depend on fortification and can be assaulted; armies merge and split.
**Depends on:** Phase 01.3
**Plans:** TBD

### Phase 01.5: Diplomacy (INSERTED)

**Goal:** Wars are declared against a specific realm and end in negotiated peace; pacts and alliances shape who fights whom (Paradox-style), instead of attacking anyone at any time.
**Requirements**: AI-02, UI-02
**Depends on:** Phase 01.2
**Success Criteria** (what must be TRUE):

  1. Attacking a realm's land or armies requires being at war with it; declaring war is an explicit action with a visible state
  2. Player and AI can propose and accept non-aggression pacts and alliances; allies join defensive wars
  3. Wars end through peace offers (land transfer, white peace) driven by war score
  4. AI attitude (D-08) drives AI diplomatic choices

**Plans:** executed inline — see `phases/01.5-diplomacy/01.5-CONTEXT.md` and `01.5-SUMMARY.md` (first pass complete 2026-11-29)

> Provinces/buildings and vassals are Phase 2; characters and dynasties are Phase 6 — the user wants all Paradox layers, in the order armies → diplomacy → Phase 2 → onward.

### Phase 2: Fief Construction + Vassalage

**Goal**: Players can build a physical fief layer cell-by-cell on their own territory, and rulers can enter binding feudal contracts with each other — two independently-buildable systems that both sit directly on Phase 1's tile grid and Realm/Ruler split with no changes to Phase 1 systems.
**Depends on**: Phase 1
**Requirements**: FIEF-01, FIEF-02, VASS-01, VASS-02
**Success Criteria** (what must be TRUE):

  1. Player can place buildings cell-by-cell within their own territory on the grid, AoE-style
  2. Placed buildings visibly produce or support resources/population that feed into the realm's existing economy numbers
  3. A ruler can propose a vassalage contract (troop levies, taxes, council rights) to another ruler, and that ruler can accept it
  4. Breaking an accepted vassal contract triggers a visible mechanical consequence (tyranny/relationship penalty)

**Notes from the browser-sandbox playtests (2026-11-29), to fold in when this phase is discussed:**

- **Manual city building (user):** found a settlement, then lay it out by hand. Place districts and buildings on a local grid around the seat, AoE-style:
  - districts: housing, market, temple, keep, walls with gates, docks, workshops;
  - roads drawn between them;
  - fields and mills outside the walls.
  - The organic auto-layout from Phase 01.36 stays as the default ("governor builds") and as the AI's builder. A player who wants control overrides it.
- **Urban sprawl, better (user):** growth should look natural and alive.
  - Sprawl along roads (done) should also follow rivers and coasts.
  - Building density should grade from the walled core out to the suburbs.
  - Merging neighbouring towns needs a proper join.
  - Add life: carts on roads, smoke (done), people in markets, lit windows at night.
- **Icons and sprites (user: "no me convence el icono aún"):** a proper pixel-art kit with more variety.
  - Gatehouses, towers on walls, inns, granaries, docks, farmsteads, ruins after sieges.
  - Per-culture palettes.
  - Possibly hand-drawn PNG atlases instead of code-drawn grids.
- **Battles in cities harder (user):** sieges and assaults of big settlements scale with the town.
  - Garrison from population, walls rings per growth stage, street fighting.
  - Assault losses grow with city size.
  - Defenders inside walls get a defence advantage.
  - Sacking or occupying a city damages its buildings and population, visibly.
- **Roads and trade (user):** roads already connect founded settlements visually. Later:
  - roads become real infrastructure (movement speed, supply);
  - trade flows automatically between connected settlements, feeding the Phase 4 logistics economy.

**Plans**: TBD

### Phase 3: Recruitment & Veterancy + Heraldry

**Goal**: Players recruit troops from their own fiefs rather than an abstract global menu, those troops grow stronger through survived combat, and knighthood becomes a visible status marker — all building on Phase 2's fiefs and Phase 1's Ruler/rank concepts.
**Depends on**: Phase 2 (playtest-gated sequence; data dependencies are Phase 1's Ruler entity and Phase 2's fiefs)
**Requirements**: RECR-01, RECR-02, HER-01
**Success Criteria** (what must be TRUE):

  1. Player can recruit troops from a specific village/fief under their sovereignty, not an instant global menu
  2. Troops that survive engagements visibly gain veteran progression over time
  3. A ruler who reaches knight rank or above can open a heraldry designer and gains a dynastic surname, while commoner rulers remain visually neutral — gray, no arms

**Plans**: TBD

### Phase 4: Streaming Logistics Economy

**Goal**: Phase 1's single-gold economy module is replaced wholesale by a Foxhole-style physical logistics economy, where resources must be transported between buildings and can be lost in transit — exercising the clean module boundary Phase 1 was required to build specifically so this swap wouldn't be a rewrite.
**Depends on**: Phase 3 (playtest-gated sequence; data dependencies are Phase 1's isolated economy module and grid-pathfinding utility only)
**Requirements**: LOGI-01, LOGI-02
**Success Criteria** (what must be TRUE):

  1. Raw resources generated at production buildings have no effect at consumption buildings until physically moved there — no instant conversion
  2. A caravan/cart carrying resources in transit can be intercepted, with its cargo lost as a result

**Plans**: TBD
**Notes**: Research flag — needs dedicated research during `/gsd-plan-phase 4` (research/SUMMARY.md: "highest architectural risk of the whole roadmap"). This phase swaps the economy model, it does not extend Phase 1's; plan it as a replacement, not incremental addition.

### Phase 5: NPC Priority Matrix

**Goal**: Fief labor is no longer a realm-level scalar — individual NPC workers inside a fief follow a numerical priority matrix that the player tunes, the single largest population-model change in the roadmap, correctly sequenced after fiefs/production/logistics exist to assign work against.
**Depends on**: Phase 4
**Requirements**: PRIO-01
**Success Criteria** (what must be TRUE):

  1. Player can set relative priorities across task categories (Agriculture/Construction/Transport/Militia/etc.) for a fief, and NPC workers inside it automatically reallocate labor to match — no manual per-worker assignment
  2. Changing a priority value visibly shifts which tasks NPCs pick up on the following cycle, demonstrating the matrix drives behavior rather than a fixed script

**Plans**: TBD

### Phase 6: Mortality + Magic + Tactical Combat

**Goal**: Characters carry real mortal stakes (recoverable tactical defeat vs. permanent dynastic death), rulers can cast costly ritual magic, and battles can be zoomed into a tactical sub-map — the three final layers, paired because mortality and magic both need character life-pool/corruption stats, and tactical combat slots beside (not instead of) Phase 1's pluggable combat resolver.
**Depends on**: Phase 5 (playtest-gated sequence; data dependencies are Phase 1's CombatResolver interface and Phase 3's character/rank concepts)
**Requirements**: MORT-01, MAG-01, TAC-01
**Success Criteria** (what must be TRUE):

  1. A character who loses a tactical engagement suffers a recoverable PK (incapacitation/respawn), while a separate, permanent CK death transfers control to an heir
  2. A ruler can cast a ritual magic effect that costs Soul Corruption and life-pool reserve, and interrupting the ritual triggers a visible Backlash penalty
  3. Player can zoom into an active battle and watch the abstract front-based resolution desfragment into a tactical sub-map, resolved through the same pluggable combat-resolver interface established in Phase 1

**Plans**: TBD
**Notes**: Research flag — needs dedicated research during `/gsd-plan-phase 6` (research/SUMMARY.md: "least-explored areas in this research pass" — tactical sub-map transition/initiative design and dynastic-succession mechanics).

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Grid Sandbox Core | 8/8 | Complete   | 2026-11-29 |
| 2. Fief Construction + Vassalage | 0/TBD | Not started | - |
| 3. Recruitment & Veterancy + Heraldry | 0/TBD | Not started | - |
| 4. Streaming Logistics Economy | 0/TBD | Not started | - |
| 5. NPC Priority Matrix | 0/TBD | Not started | - |
| 6. Mortality + Magic + Tactical Combat | 0/TBD | Not started | - |
