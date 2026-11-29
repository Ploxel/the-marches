# Requirements: The Marches — v2.0 Browser Sandbox (Grid Pivot)

**Defined:** 2026-11-29
**Core Value:** A persistent feudal world that simulates millions of entities believably, where every fief, contract, and battle has weight because it persists — and where being offline doesn't mean being absent. *(long-term core value; this milestone validates the design cheaply before resuming production scale.)*

## v1 Requirements

Committed scope for milestone v2.0. Phase 1 is the first playable sandbox slice; Phases 2–6+ are the already-designed deeper layers, sequenced per research/SUMMARY.md, each to be detailed via `/gsd-discuss-phase` when its turn comes.

### GRID — Grid, Territory & Core Architecture (Phase 1)

- [x] **GRID-01**: Player can view a tile grid world (square or hex) with per-tile ownership visually distinguished by color (own realm / AI realm / neutral)
- [x] **GRID-02**: Tile ownership is computed each tick from an influence function over each realm's influence sources (not a directly-mutated owner flag) — adding a second influence source to a realm changes ownership results with no changes to other systems
- [x] **GRID-03**: Each Realm entity has a distinct, linked Ruler/character entity (`ownerCharacterId`) from creation, even though slice-1 rulers have no traits or mortality yet
- [x] **SIM-01**: A single fixed-tick loop advances economy, AI decisions, and combat resolution deterministically each tick
- [x] **SIM-02**: All state mutation happens through an Intent → Command → Execution pipeline, identical for the human player and AI realms — no direct state mutation from UI or AI code

### EXP — Expansion & Combat (Phase 1)

- [x] **EXP-01**: Player can commit troops to attack an adjacent neutral or enemy-owned tile
- [x] **EXP-02**: Combat resolves via a single pluggable resolver function (troop count × shared border length × terrain modifier), shared by all realms and reusable by a future tactical sub-map
- [x] **EXP-03**: Terrain type on a tile modifies attack speed and defense in combat resolution

### ECON — Economy & Population (Phase 1)

- [x] **ECON-01**: Each realm accrues a single gold currency from controlled territory each tick, computed in an isolated economy module (so it can be swapped wholesale in Phase 4)
- [x] **ECON-02**: Realm population grows automatically from territory without manual labor assignment
- [x] **ECON-03**: Founding/holding a city raises a realm's population cap beyond raw tile count (validated independently by Crownage's 0.4.0 patch and OpenFront)
- [x] **ECON-04**: A realm's own cities generate an automatic trade-income bonus between connected cities (explicit stand-in, replaced wholesale by Phase 4 logistics)

### AI — AI Opponents (Phase 1)

- [x] **AI-01**: 2–4 AI-controlled realms expand using a greedy, risk-aware border-scoring heuristic (prefer connected, valuable, low-risk tiles over reckless overextension)
- [x] **AI-02**: Each AI realm tracks an attitude score toward the player (hostile/neutral/friendly) that improves with sustained non-aggression/trade and resets to hostile immediately on attack

### UI — Interface & Session (Phase 1)

- [x] **UI-01**: Player can see a minimal HUD: map view, own realm's gold/population, and a troop-commit control for attacking a tile
- [x] **UI-02**: A match ends when a realm reaches a dominance threshold or all rivals are eliminated, producing a legible outcome for playtesting

### FIEF — Fief Construction (Phase 2)

- **FIEF-01**: Player can place buildings on a grid within their own territory (AoE-style cell-by-cell placement)
- **FIEF-02**: Buildings on a fief grid produce or support resources/population feeding into the realm's economy

### VASS — Vassalage & Feudal Contracts (Phase 2, parallel to FIEF)

- **VASS-01**: Rulers can propose and accept vassalage contracts with other rulers (troop levies, taxes, council rights)
- **VASS-02**: Breaking a vassal contract has mechanical consequences (tyranny/relationship penalty groundwork)

### RECR — Recruitment & Veterancy (Phase 3)

- **RECR-01**: Player can recruit troops from villages/fiefs under their sovereignty rather than an instant global menu
- **RECR-02**: Recruited troops gain veteran progression through survived engagements

### HER — Heraldry (Phase 3)

- **HER-01**: Knight-rank-or-above rulers unlock a heraldry designer and dynastic surname; commoner rulers stay visually neutral (gray, no arms)

### LOGI — Streaming Logistics Economy (Phase 4)

- **LOGI-01**: Raw resources are physically transported between production and consumption buildings — no instant resource conversion (replaces the Phase 1 single-gold economy module)
- **LOGI-02**: Caravans/carts moving resources can be intercepted while in transit

### PRIO — NPC Priority Matrix (Phase 5)

- **PRIO-01**: Individual NPC workers inside a fief follow a numerical priority matrix (Agriculture/Construction/Transport/Militia/etc.) instead of manual per-worker assignment

### MORT — Asymmetric Mortality (Phase 6+)

- **MORT-01**: Tactical defeat triggers a recoverable PK (respawn/incapacitation), distinct from a permanent CK that transfers control to an heir

### MAG — Low-Fantasy Ritual Magic (Phase 6+)

- **MAG-01**: Casting ritual magic costs Soul Corruption and life-pool reserve, with a Backlash penalty if the ritual is interrupted

### TAC — Hybrid Tactical Combat (Phase 6+)

- **TAC-01**: Zooming into an active battle desfragments the abstract front-based resolution (EXP-02) into a tactical sub-map, using the same pluggable combat resolver interface

## v2 Requirements

Nothing deferred within slice 1 itself — the user chose to include all Phase 1 differentiators (cities-as-population-anchors, terrain modifiers, AI attitude, auto-trade bonus) directly in Phase 1 scope above (ECON-03, ECON-04, EXP-03, AI-02).

## Out of Scope

Explicitly excluded from v2.0 (may be revisited in a future milestone, not this one).

| Feature | Reason |
|---------|--------|
| Home Anchoring (offline AI roles, invulnerability) | Presupposes real persistent multiplayer; "single browser tab, one human player vs AI" has no other players to be offline *from* yet |
| Asymmetric non-lord player roles (adventurer/mercenary, artisan/trader, soldier-of-the-line) | Needs either multiple concurrent human players or a populated NPC labor economy that doesn't exist until Phase 5's priority matrix |
| DM/GM mode with Destiny Points | Needs real multiplayer and an elected community to moderate |
| Unit-level tactical micro-combat (even simplified) in Phase 1 | Milestone explicitly scopes Phase 1 as aggregate/abstract combat; the real tactical sub-map is Phase 6+ (TAC-01) |
| Multi-resource production chains / physical cart logistics in Phase 1 | Already fully designed (LOGI, Phase 4) — building it before the core loop is validated pays the most expensive system's cost before knowing if the cheap loop is fun |
| Irregular Voronoi world topology | v1.0-architecture decision, explicitly overridden for v2.0 (square/hex grid instead) per PROJECT.md "v2.0 Browser Sandbox override" — not rejected forever, just paused with the rest of v1.0 |
| Polished art/shader work (heraldry shaders, normal maps, VFX) | Production-architecture artifact, irrelevant to validating design — flat colored tiles/icons for this milestone |
| Server/multiplayer networking of any kind | Out of scope for v2.0 entirely — single browser tab, client-side only |
| Millions-of-entities scale, ECW clustering, lockstep determinism | Deferred to the paused v1.0 production architecture if/when resumed |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| GRID-01 | Phase 1 | Complete |
| GRID-02 | Phase 1 | Complete |
| GRID-03 | Phase 1 | Complete |
| SIM-01 | Phase 1 | Complete |
| SIM-02 | Phase 1 | Complete |
| EXP-01 | Phase 1 | Complete |
| EXP-02 | Phase 1 | Complete |
| EXP-03 | Phase 1 | Complete |
| ECON-01 | Phase 1 | Complete |
| ECON-02 | Phase 1 | Complete |
| ECON-03 | Phase 1 | Complete |
| ECON-04 | Phase 1 | Complete |
| AI-01 | Phase 1 | Complete |
| AI-02 | Phase 1 | Complete |
| UI-01 | Phase 1 | Complete |
| UI-02 | Phase 1 | Complete |
| FIEF-01 | Phase 2 | Pending |
| FIEF-02 | Phase 2 | Pending |
| VASS-01 | Phase 2 | Pending |
| VASS-02 | Phase 2 | Pending |
| RECR-01 | Phase 3 | Pending |
| RECR-02 | Phase 3 | Pending |
| HER-01 | Phase 3 | Pending |
| LOGI-01 | Phase 4 | Pending |
| LOGI-02 | Phase 4 | Pending |
| PRIO-01 | Phase 5 | Pending |
| MORT-01 | Phase 6 | Pending |
| MAG-01 | Phase 6 | Pending |
| TAC-01 | Phase 6 | Pending |

**Coverage:**
- v1 requirements: 29 total
- Mapped to phases: 29
- Unmapped: 0 ✓

---
*Requirements defined: 2026-11-29*
*Last updated: 2026-11-29 after initial definition for milestone v2.0*
