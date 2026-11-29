---
gsd_state_version: 1.0
milestone: v2.0
milestone_name: Browser Sandbox (Grid Pivot)
status: verifying
last_updated: "2026-11-29T03:03:47.834Z"
last_activity: 2026-11-29
progress:
  total_phases: 6
  completed_phases: 1
  total_plans: 8
  completed_plans: 8
  percent: 17
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-11-29)

**Core value:** A persistent feudal world that simulates millions of entities believably, where every fief, contract, and battle has weight because it persists — and where being offline doesn't mean being absent. *(This milestone validates the design cheaply in a browser prototype before resuming the paused v1.0 production architecture.)*
**Current focus:** Phase 01 — grid-sandbox-core

## Current Position

Phase: 01 (grid-sandbox-core) — EXECUTING
Plan: 8 of 8
Status: Phase complete — ready for verification
Last activity: 2026-11-29

Progress: [██████████] 100%

## Performance Metrics

**Velocity:**

- Total plans completed: 0 (v2.0 milestone restarts phase numbering at 1; v1.0's 16 completed plans/≈55 min are archived at `.planning/archive/v1.0-rust-godot-paused/`, not counted toward v2.0)
- Average duration: — (no v2.0 data yet)
- Total execution time: — (no v2.0 data yet)

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1. Grid Sandbox Core | - | - | - |
| 2. Fief Construction + Vassalage | - | - | - |
| 3. Recruitment & Veterancy + Heraldry | - | - | - |
| 4. Streaming Logistics Economy | - | - | - |
| 5. NPC Priority Matrix | - | - | - |
| 6. Mortality + Magic + Tactical Combat | - | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: — (no data yet)

*Updated after each plan completion*
| Phase 01 P03 | 15min | 2 tasks | 4 files |
| Phase 01 P04 | 6min | 2 tasks | 5 files |
| Phase 01 P05 | 5min | 2 tasks | 3 files |
| Phase 01 P06 | 20min | 2 tasks | 10 files |
| Phase 01 P07 | 30min | 2 tasks | 5 files |
| Phase 01 P08 | 25min | 2 tasks | 5 files |

## Accumulated Context

### Roadmap Evolution

- v2.0 pivot: Rust/Godot/Voronoi v1.0 roadmap and phase directories paused and archived to `.planning/archive/v1.0-rust-godot-paused/`; phase numbering restarts at 1 for this milestone.
- 6-phase structure follows REQUIREMENTS.md's proposed Traceability mapping directly — no deviation found. Phase 2 (Fief + Vassalage) is two parallel tracks sharing one phase slot per research/SUMMARY.md's dependency graph.
- Retained 6 phases despite `config.json` granularity "coarse" (3-5 typical) — phase boundaries are dependency- and playtest-gate-driven (research/PITFALLS.md Pitfall 7), not padding; merging would hide the layering discipline the research flags as the top risk.

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Phase 1 must land four architecture decisions as foundational (not optional) work: ownership-as-computed-field via influence function (GRID-02), Realm/Ruler entity split (GRID-03), pluggable CombatResolver function (EXP-02), isolated economy module (ECON-01) — cheap now, expensive to retrofit after Phase 2+ reads these data shapes.
- Phase 1 also establishes the Intent → Command → Execution pipeline (SIM-02) and a single fixed-tick sim/render-separated loop (SIM-01) from day one, per research/ARCHITECTURE.md.
- Phase 4 (logistics) replaces, not extends, Phase 1's economy module — plan it as a swap.
- Phase 4 and Phase 6 are flagged "needs research during planning" (research/SUMMARY.md); Phase 1-3 are "standard patterns, skip research-phase."
- [Phase 01-03]: Resolved 01-03's internal conflict between interfaces section (import TerrainType from GameState.ts) and acceptance criteria (no GameState import) by redeclaring TerrainType locally in resolveCombat.ts — Keeps resolveCombat.ts genuinely zero-dependency per EXP-02's tactical-sub-map-reuse requirement; TerrainType isn't in the plan's required-exports list for this file
- [Phase 01-04]: Reworded CommandProcessor.ownsTile to destructure owner into a local before comparing, avoiding a grep false-positive on territorySystem's single-writer acceptance check (regex .owner\s*= matches === too)
- [Phase 01-05]: ambition is a fixed 0.5 default for every AI realm this phase (no personality system exists yet), and hostility is derived as clamp01(-attitude/1000) per the plan's literal formula
- [Phase 01-06]: Resolved the plan's own economy/territory/combat ordering conflict by following the more specific numbered action steps + threat model T-01-09 (combat before economy/territory), over the objective/success_criteria's looser prose.
- [Phase 01-06]: GameState.playerRealmId and GameState.matchResult added as OPTIONAL fields (not required) so every pre-01-06 GameState literal in existing test files stays valid with zero edits.
- [Phase 01-06]: Added IntentQueue.peek() (non-mutating) so tick.ts can determine which AI realms are already targeted by a queued attack THIS tick, before combat has resolved, to correctly skip their turnPassedPeaceful attitude bonus.
- [Phase 01-07]: syncTokens(layer, state) takes no tileSizePx parameter, matching the plan's literal signature; a local TILE_SIZE_PX=32 module constant in TokenLayer.ts mirrors TileLayer.ts/main.ts's value rather than threading it through as an argument.
- [Phase 01-07]: Tokens are centered within their capital tile's pixel footprint rather than anchored at the tile's top-left corner -- a circular chit reads more naturally centered, and 01-UI-SPEC.md doesn't specify corner vs center.
- [Phase 01-07]: main.ts calls territorySystem.recomputeOwnership() once synchronously during bootstrap (before the first tick fires) so the first render shows real starting territory immediately instead of an all-neutral grid for one accumulator step; does not violate the single-writer invariant since only the sanctioned function is called, never a direct tile.owner write.
- [Phase 01]: wireAttackInput() takes an AttackInputHudPorts object instead of importing ui/hud.ts directly, so this plan's two tasks can be committed independently with a passing tsc/build
- [Phase 01]: Added an optional Realm.name field (mirrors the playerRealmId/matchResult precedent from 01-06) so the HUD and outcome screen can display real realm names without touching createRealmWithRuler's signature or any pre-existing test
- [Phase 01]: showOutcome(result, state) takes the full GameState rather than the plan's illustrative pre-computed-string signature, so it resolves the winner's name and dominance % itself instead of duplicating that logic in main.ts
- [Phase 01]: HUD render + match-end check is wired via a second app.ticker.add() callback registered in main.ts rather than editing render/renderLoop.ts, since renderLoop.ts was not in 01-08's files_modified list

### Pending Todos

[From .planning/todos/pending/ — ideas captured during sessions]

None yet for v2.0. (v1.0-era todos about Azgaar map-source swapping and admin-mode editing remain archived with the paused milestone — revisit only if v1.0 resumes.)

### Blockers/Concerns

[Issues that affect future work]

- None blocking Phase 1 start.

## Deferred Items

Items acknowledged and carried forward from previous milestone close:

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| *(none — v1.0 is paused, not closed; its scope lives in PROJECT.md "Paused" section, not here)* | | | |

## Session Continuity

Last session: 2026-11-29T03:03:47.821Z
Stopped at: Completed 01-08-PLAN.md
Resume file: None
Next step: Phase 1 (grid-sandbox-core) complete, all 8 plans executed — proceed to phase verification / `/gsd-transition` into Phase 2 (Fief Construction + Vassalage)
