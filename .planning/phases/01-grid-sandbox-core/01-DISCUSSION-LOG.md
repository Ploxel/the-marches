# Phase 1: Grid Sandbox Core - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-11-29
**Phase:** 1-Grid Sandbox Core
**Areas discussed:** Board shape/origin, Attack commitment, Army funding, AI attitude, End condition, Visual style

---

## Board shape and map origin

| Option | Description | Selected |
|--------|-------------|----------|
| Square tiles, new simple map | Generated/hand-drawn, not tied to the real Eryndor map. | ✓ |
| Hex tiles, new simple map | Same as above but hex. | |
| Flatten the existing Eryndor/Azgaar map to tiles | Reuses real geography/biomes/names, more conversion work up front. | |

**User's choice:** Square tiles, new simple map.

---

## Attack commitment mechanism

| Option | Description | Selected |
|--------|-------------|----------|
| Single simple control | One origin tile + one adjacent target tile + troop count. | |
| Replicate Crownage's dual modes | Broad Attack (whole front) + Directed Offensive (one point). | ✓ |

**User's choice:** Replicate Crownage's dual modes.
**Follow-up:** User asked whether a CK3-style named-general troop-control system would be viable instead of "just a slider for no reason." Claude explained this is a bigger system than Phase 1's scope (abstract, no-micro combat) and proposed deferring it to Phase 3 (Recruitment/Veterancy) or an inserted phase — user accepted this framing implicitly by moving on to close the remaining Phase 1 question (% slider vs all-or-nothing).

## Troop-commitment granularity (follow-up to attack mechanism)

| Option | Description | Selected |
|--------|-------------|----------|
| % slider | Player sets what % of army to commit per attack; rest stays in reserve. | ✓ |
| All or nothing | Every attack commits all available troops on that front. | |

**User's choice:** % slider (applies to both Broad Attack and Directed Offensive).

---

## Army funding model

| Option | Description | Selected |
|--------|-------------|----------|
| CK3-style: free levies + paid troops | Population gives a free levy up to a territory-based cap; troops beyond that cost gold continuously. | ✓ |
| Crownage-style: all free from population | Troops come only from population; gold only matters for upkeep on large holdings. | |

**User's choice:** CK3-style. **Notes:** User explicitly said "Para cada ejército que cueste oro, copiemos bastante de CK3 recuerda. Muchas cosas se inspirarán en CK3" — a general signal that CK3 should be a heavier influence than Crownage/OpenFront on army-related mechanics specifically, even in Phase 1.

---

## AI attitude toward the player (AI-02)

Initial pass (before Fantasy Map Simulator study):

| Option | Description | Selected (initial) |
|--------|-------------|----------|
| Attitude score (hostile/neutral/friendly) | 3-category label improved by sustained trade/peace. | ✓ (initial) |

Revised after studying Fantasy Map Simulator (user-requested additional research — a Steam desktop game the user had installed, explored via computer-use in a forked session):

| Option | Description | Selected (final) |
|--------|-------------|----------|
| Continuous signed scalar | A number (e.g. -30 to +50) per AI realm toward the player, directly modeled on Fantasy Map Simulator's per-state-pair "Afinidad" score. | ✓ |
| 3 discrete categories | Original Crownage-style hostile/neutral/friendly labels. | |

**User's choice:** Continuous signed scalar — supersedes the earlier 3-category decision.

**Follow-up (code-level validation):** A parallel session the user ran separately extracted and statically analyzed Fantasy Map Simulator's actual v2 (Electron+PixiJS) build code (`app.asar`, with the user's explicit approval) and confirmed: affinity is built as a sum of named terms (not one opaque counter), and war-declaration uses a weighted-bias formula clipped to [0,1] against a fixed threshold. Verified as the same game (matching Steam App ID 3035500 in both the extracted `package.json` and the computer-use access grant) and the same build the UI study above was performed on (the root folder ships two builds: an old native Unity/IL2CPP one and this new Electron+PixiJS one in `v2\`). This refined D-07 and D-08 with concrete reference formula shapes — see `.planning/reference/Fantasy Map Simulator - referencia de diseño.md` "Hallazgos de código" section.

---

## Match end condition (UI-02)

| Option | Description | Selected |
|--------|-------------|----------|
| Dominance threshold or total elimination | Match ends at e.g. ~70% map control, or when all rivals (or the player) are wiped out. Simple result screen. | ✓ |
| Elimination only | Match only ends when one side has zero territory. | |

**User's choice:** Dominance threshold or total elimination.

---

## Visual style (UI-01)

| Option | Description | Selected |
|--------|-------------|----------|
| Pure placeholder, zero aesthetic | Flat colored tiles, no attempt at the final look. | |
| Lean toward The Marches' chit/token minimalist style | Simple shapes already pointing at the real aesthetic. | ✓ |

**User's choice:** Lean toward the chit/token style.

**Follow-up — token visual encoding (multiSelect):**

| Option | Description | Selected |
|--------|-------------|----------|
| Color = owning realm | Fixed per-realm color on tiles/tokens. | ✓ |
| Size = population/strength | Tokens grow/shrink with population or army size. | ✓ |
| Distinct shape, player vs AI | A different border/shape for the player's own token. | (not selected) |

**User's choice:** Color + size only; no distinct shape for player vs AI tokens in Phase 1.

---

## Claude's Discretion

- Exact dominance-threshold percentage (suggested ~70%, to be tuned during playtest).
- Exact gold-cost curve for above-levy troops (start simple, tune during playtest).
- Exact per-realm color palette.

## Deferred Ideas

- CK3-style named generals/commanders → Phase 3 (Recruitment) or an inserted phase, not Phase 1.
- Fantasy Map Simulator's noble-Houses model (Influence/Wealth/loyalty-after-war) → Phase 2 (Vassalage) reference.
- Fantasy Map Simulator's 4-slot council with AI auto-appointment → Phase 2 reference.
- Fantasy Map Simulator's typed "Previous Rulers" table + visual Chronicle → Phase 6 (MORT-01) reference.
- Fantasy Map Simulator's trade system and world-gen parameters were not explored (toolbar hid mid-session) — possible follow-up study before Phase 4 planning.
