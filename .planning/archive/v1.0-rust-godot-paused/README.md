# v1.0 architecture — paused, not deleted

Everything in this folder is the Rust (`server-sim`, flecs ECS, Azgaar import, QUIC lockstep)
+ Godot/gdext client + adaptive Voronoi topology track for The Marches. Phases 1, 2, 3, 3.1 were
completed; 3.2 and 3.3 were in progress when this was paused on 2026-11-29 to start milestone
v2.0 (Browser Sandbox / Grid Pivot — see .planning/PROJECT.md "Current Milestone").

Nothing here is invalidated. If the v2.0 browser prototype validates the game design, this is
the production architecture to resume building against. The actual Rust/Godot source code
(`server-sim/`, `client-gdext/`, `client/`, `Cargo.toml`, etc.) at the project root is untouched —
only the `.planning/` planning artifacts for this track were moved here to make room for v2.0's
own phase numbering and roadmap.

Contents:
- `ROADMAP.md` — the 7-phase (+3.1/3.2/3.3 inserted) v1.0 roadmap
- `REQUIREMENTS.md` — the 106 v1 requirements
- `VISION-player-dot.md` — player-dot foundation design doc
- `phases/` — all phase PLAN/execution records (01 through 03.3)
- `research/` — stack/features/architecture/pitfalls research for the Rust/Godot/ECW stack
- `debug/` — Godot/gdext-specific debug notes (character creation hang, culture buttons, flecs aarch64 build)
- `todos-pending/` — pending todos captured during v1.0 work (mostly Godot/micro-view specific)
