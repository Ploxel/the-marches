<!-- GSD:project-start source:PROJECT.md -->
## Project

**The Marches**

The Marches is a massively-multiplayer interactive world simulator — a low-fantasy feudal medieval strategy/sim hybrid that fuses Crusader Kings 3 (dynastic politics, vassalage, feudal contracts), Age of Empires (grid-based fief construction, micro-villager management), Foxhole (persistent war front, real streaming logistics economy), and Mount & Blade (organic recruitment, veteran progression). The world is a single ~13,000 km open landmass built on an adaptive irregular-polygon (Voronoi) grid, with a hierarchical zoom that transitions from a top-down Macro management view (minimalist 2D token/chit aesthetic, shader-driven heraldry) into a 1:1 Micro physical simulation when the camera focuses on a tactical cell — at which point physical colliders, terrain meshes, and (optionally) lightweight 3D structures stream in by RegionManifest request, with floating origin keeping precision intact. The server hosts millions of active entities across a distributed ECW cluster that groups cells by information density rather than geometric shape. Offline characters remain present in the world as AI-driven NPCs (shopkeepers, garrison commanders, quest-givers, mercenaries) protected by a "Home Anchoring" invulnerability mechanic — sustaining a 24/7 living world for an adult audience without the demand of always-on presence.

**Core Value:** **A persistent feudal world that simulates millions of entities believably, where every fief, contract, and battle has weight because it persists — and where being offline doesn't mean being absent.**

If everything else fails, this must work: the simulation must scale, persistence must hold, and a player who logs off must find their world still meaningful when they return.

### Constraints

> **Repo state (2026-11-30):** `main` is the v2.0 browser sandbox (TS + Vite + PixiJS/WebGL). The v1.0 Rust/Godot code was removed from `main` and is preserved at git tag `v1.0-rust-godot`; its planning lives in `.planning/archive/v1.0-rust-godot-paused/`. Design references: `.planning/reference/`. Release plan: `.planning/VERSIONS-WEB.md`.
>
> **Platform (user, 2026-12-02):** single player ships first in the browser; multiplayer comes with a Steam desktop release. Server stays Rust. (2026-12-03) **Client is Godot**, built on the current v2.0 design (cell grid, validated rules/UI) — not the paused v1.0 design (Voronoi, macro/micro zoom) nor its `client-gdext/` code. In-game text calls the smallest map unit a **cell** (not "casilla"). See `.planning/RANKS-MMO-NOTES.md`.
>
> **v2.0 Browser Sandbox override:** the constraints below describe the paused v1.0 production architecture. For the current milestone, they are superseded as follows: tech stack is browser-only TS/JS (PixiJS/Canvas, no Rust server, no Godot client), world topology is a square/hex tile grid (not Voronoi), and the millions-of-entities scale target is deferred. These overrides apply to v2.0 only; they do not retroactively invalidate the v1.0 decisions, which remain the plan for the production rebuild if this milestone validates the design.

- **Tech stack — server**: Rust with reactive microservices, thread-isolated network + physics simulation — chosen for memory safety without GC, borrow-checker-enforced parallelism, zero runtime sync overhead.
- **Tech stack — client**: Godot 4.5 or Unity URP — native shader support and GPU instancing, SVG parser (Godot native curves / Unity Vector Graphics package).
- **Tech stack — persistence**: PostgreSQL (cold accounts/inventories) + Redis (hot live simulation state) + distributed blob storage with locks (transactional world consistency).
- **Tech stack — networking**: Lockstep deterministic protocol with lockless SPMC queues — minimum bandwidth, maximum scale.
- **Map authoring**: Azgaar Fantasy Map Generator is the single source of truth for world geometry, biomes, politics, and culture.
- **Scale target**: Millions of active entities simultaneously simulated server-side. Non-negotiable.
- **World scale**: ~13,000 km single seamless landmass. Floating-origin mandatory to keep f32 precision intact at 1:1 micro view.
- **World topology**: Adaptive Voronoi polygons (mutable by player action). Hex/square grids rejected.
- **Spatial indexing**: R-Tree over cell centroids + flecs archetype queries + flat-grid AoI hash where appropriate (resolve hybrid design in early phases).
- **Style**: All planning and code artifacts in English (token efficiency, broad collaborator pool).
- **Team size**: Solo/small (inferred). Roadmap phases must be sliceable as vertical MVPs where possible; Phase 1 is technical proof-of-concept only — no gameplay promised until ECS + import pipeline + scale benchmark validate the foundation.
- **Performance**: Minimum 50v50 micro-tactical sub-map at fluid framerate on average hardware; 500v500 stress-test target; zero perceptible cache miss penalty at macro scale.
- **Determinism**: Network simulation must be deterministic — lockstep, no float drift in critical paths.
- **Anti-griefing**: Home Anchoring invulnerability is a hard constraint. Adult-audience retention depends on it.
<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->
## Technology Stack

## Recommended Stack
### Core Technologies
| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| **PixiJS** | `8.23.0` | 2D rendering (tile grid, ownership-color overlays, realm/unit tokens) | A rendering library, not a game framework — gives you exactly the primitive this prototype needs (`Container`/`Sprite`/`Graphics` scene graph, built-in pointer `EventSystem` for tile/token picking, optional per-container culling) without physics, audio, or a scene/state manager you'd have to work around. v8 auto-detects WebGL2 vs WebGPU (`autoDetectRenderer`) and **defaults to WebGL** unless you explicitly set `preference: 'webgpu'` — stay on that default; one documented report (a 2026 JP blog, unverified against official sources, LOW confidence) found WebGPU producing blank canvases on Windows+Chrome with integrated GPUs, which matters directly since dev is on Windows 11. ([PixiJS v8 launch](https://pixijs.com/blog/pixi-v8-launches), [Application.d.ts preference option](https://app.unpkg.com/pixi.js@8.15.0/files/lib/app/Application.d.ts)) |
| **TypeScript** | `7.0.x` (npm latest `7.0.2`) | Static typing for sim state (tile/realm/economy records), Pixi API surface | TypeScript 7.0 shipped stable around July 2026 as the first release of the Go-native-compiler rewrite ("Corsa"), reporting roughly 8-12x faster type-checking than the old JS-based TS 6.x compiler (Microsoft's own benchmark claim — MEDIUM confidence, not independently re-measured here). That compounds the "not a tax on iteration speed" argument for TS in a solo rapid-iteration prototype: Vite/Oxc already strips types for free at dev-reload time, and now even the editor's live type-checking (and any `tsc --noEmit` CI step) is dramatically faster too. TS7 keeps language/API compatibility with prior TS but drops the old Strada compiler-internals API, so very old TS-aware tooling/plugins may need updates — unlikely to matter for this project's minimal toolchain. Plain JS would still feel marginally faster for a 2-day jam throwaway; this project is explicitly building "an architecture skeleton that can take on later layers" (PROJECT.md), where refactor safety compounds every time vassalage/logistics/recruitment get layered in. ([TypeScript 7.0 RC announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0-rc/)) |
| **Vite** | `8.4.0` | Dev server + build tool | As of March 2026, Vite 8 is stable and ships **Rolldown** (Rust bundler) + **Oxc** (Rust compiler/transform) as the default toolchain, replacing the old esbuild(dev)/Rollup(prod) split with one pipeline — faster cold start and faster production builds than Vite 7, and categorically faster than configuring esbuild's dev server by hand (esbuild's serve mode has no HMR, no HTML entry handling, no CSS pipeline — you'd rebuild Vite's plumbing yourself). Use the official `vanilla-ts` template; it produces a zero-backend static bundle deployable to any static host, matching the "100%-browser, no server" constraint exactly. ([Vite 8 announcement](https://vite.dev/blog/announcing-vite8.html), [Vite 7 "why" docs on esbuild/Rollup split](https://v7.vite.dev/guide/why)) |
### Supporting Libraries
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| **honeycomb-grid** | `4.1.5` | Hex coordinate math (axial/cube coords, neighbors, distance, range, pixel↔hex conversion) | Only if the hex-grid variant is chosen over square. Don't hand-roll axial-coordinate math — it's a well-known source of off-by-one bugs (wraparound neighbors, odd/even row offset) that cost solo-dev time for no design-learning payoff. If square grid is chosen instead, skip this entirely — a flat `Tile[]` array indexed by `y * width + x` needs no library. |
| **pathfinding** | `0.4.18` | Grid pathfinding (A*, Dijkstra, Jump Point Search) over a 2D grid | Defer until a feature actually needs multi-tile movement/pathing (e.g., territory-expansion routing, unit movement). Not needed for the first slice (population/economy/territory are per-tile, not path-based). Works for square grids; for hex, you'd feed it an adjacency-list form or use honeycomb-grid's own neighbor queries with a hand-rolled A*. |
| **idb-keyval** | `6.3.0` | Simple key-value persistence (save/load prototype state) in IndexedDB | Only if save/load across sessions becomes worth testing. For most of this milestone, `localStorage` with `JSON.stringify`/`JSON.parse` on the whole sim-state object is simpler and sufficient (prototype save sizes are tiny); reach for idb-keyval only if save payloads grow large enough that synchronous `localStorage` blocking becomes noticeable. |
| **Vitest** | `5.1.2` | Unit tests for pure sim logic (economy tick, territory-expansion rules, growth curves) | Use from day one for the `sim/` module (see Project Structure below), *not* for rendering. Vitest shares Vite's config/transform pipeline — zero extra build setup, and it's the natural way to pin down "is this growth curve actually doing what the design doc says" without booting the browser every time you tweak a formula. Skip Playwright/Cypress-style e2e entirely at this stage — not worth the ceremony for a one-tab prototype whose iteration loop is "look at the screen." |
### Development Tools
| Tool | Purpose | Notes |
|------|---------|-------|
| **Vite dev server** (`vite`) | Hot-reload dev loop | `npm create vite@latest -- --template vanilla-ts` gives the minimal scaffold; HMR for TS/CSS/HTML out of the box, no config needed to start. |
| **TypeScript (7.0.x) via editor + `tsc --noEmit`** | Type checking | Do NOT wire `tsc` into the Vite dev pipeline as a blocking step — let the editor (VS Code) surface errors live, and run `tsc --noEmit` only in CI/pre-commit if you add one. Keeps the dev-reload loop limited to Oxc's type-stripping (near-instant), and the editor's own checking is now Go-native-fast too. |
| **Vitest** | Test runner | `vitest run` for CI/pre-commit, `vitest watch` optionally during sim-logic-heavy sessions. |
## Installation
# Scaffold (TypeScript + Vite, no framework)
# Core
# Supporting (add only when needed — see "When to Use" above)
# Dev dependencies
## Alternatives Considered
| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|--------------------------|
| PixiJS v8 | **Phaser 4** (stable `4.0.0` "Caladan", April 2026; current npm `4.2.1`) | Phaser bundles a Tiled-JSON tilemap loader, scene manager, input, and (optionally) physics/audio out of the box. That's a win if you're *authoring* hand-placed levels in the Tiled editor. This prototype's grid is **procedurally owned by the simulation** (tile ownership/resources are sim state, not level-design data), so Tiled's authoring workflow buys nothing — and Phaser's scene/physics/audio managers are ceremony you'd configure around rather than use. Reconsider Phaser only if the project pivots toward hand-authored maps or needs Phaser's input/camera/scene conveniences badly enough to outweigh the extra framework surface. |
| PixiJS v8 | **Raw Canvas2D (no library)** | Legitimate zero-dependency option for a *mostly-static* tile grid (redraw only the tiles that changed color, not every frame). The blocker is picking/interactivity: PixiJS's scene graph + `EventSystem` gives you per-tile and per-token hit-testing for free; raw Canvas2D means hand-rolling hit-testing (point-in-tile, point-in-sprite-bounds, z-order-aware pick) yourself. For a strategy game built around clicking tiles/realms/tokens, that hand-rolled layer is exactly the kind of incidental-complexity tax this milestone is trying to avoid. Drop to Canvas2D only for a truly input-free spike (e.g., a pure visualization/replay tool with no clicking). |
| Vite 8 | **esbuild alone** | esbuild is excellent as a transform/bundle *library* but its `serve()` mode is a bare static server — no HMR, no HTML-as-entry handling, no CSS import graph. Vite already uses Oxc (an esbuild-class Rust transform) under the hood for dev, so going "raw esbuild" buys no speed and costs you Vite's dev-server ergonomics. Only relevant if you later extract a pure CLI build step decoupled from the dev server (unlikely to matter here). |
| honeycomb-grid (if hex) | **Hand-rolled hex math** | Reasonable if you want zero dependencies and are comfortable with axial-coordinate arithmetic; honeycomb-grid mainly buys you tested neighbor/range/distance functions and offset↔axial conversion helpers, saving debugging time, not unlocking anything impossible by hand. |
| Plain TS classes/modules for state | **nanostores** (`1.5.5`) | Pull this in only if/when the HUD (resource counters, selected-tile info panel, end-turn button) outgrows "update a few `textContent` calls after each sim tick." nanostores is tiny and framework-agnostic (works with plain DOM, or later with Preact/Svelte/Solid if a UI framework gets added), but for the first slice's UI complexity it's unneeded ceremony — see "What NOT to Use." |
## What NOT to Use
| Avoid | Why | Use Instead |
|-------|-----|--------------|
| **Any ECS framework in TS** (bitecs, miniplex, etc.) | The paused Rust `flecs_ecs` skeleton already covers the "ECS at scale" need for the eventual production rebuild. At this milestone's scale (one browser tab, a handful of realms, hundreds of tiles — not millions of entities), plain TS classes/arrays of plain objects are simpler to write, debug, and reason about than wiring up and learning an ECS framework's archetype/query API for no performance payoff. Revisit only if profiling in this prototype genuinely shows plain-object iteration is the bottleneck (very unlikely at this scale). |
| **Multiplayer/networking libraries** (socket.io, Colyseus, geckos.io, PeerJS) | PROJECT.md explicitly scopes this milestone to "single browser tab, one human player vs AI" — no multiplayer requirement exists yet. Adding a networking layer now is pure premature architecture with nothing to validate it against. |
| **A full game engine** (Phaser's full framework if unused beyond rendering, Babylon.js, Three.js, Construct) | Pulls in physics/audio/3D-scene-graph machinery this 2D top-down tile-grid prototype has no use for; every unused subsystem is surface area that can break, needs version-pinning, and slows the "edit → reload" loop with larger bundles. PixiJS is the sized-right rendering primitive. |
| **State-management frameworks** (Redux, Zustand, MobX, Pinia, Recoil) | These solve "many components need to read/derive/react to shared state," which matters in component-tree UI frameworks (React/Vue). This prototype has no component tree — sim state is a single authoritative object owned by the game loop, read by the renderer once per frame. Adding a state library here is solving a problem you don't have yet. |
| **A UI framework for HUD chrome** (React, Vue, Svelte, Solid) | At "a resource bar, a selected-tile panel, an end-turn button" scale of UI, plain DOM (`document.querySelector` + direct updates) is faster to write and has zero build/dependency overhead. Revisit only if the HUD grows into many interdependent panels (e.g., a full vassalage/contract UI layer later) — at that point nanostores + a thin component layer is the proportionate next step, not a full SPA framework. |
| **Monorepo tooling** (Nx, Turborepo, Lerna, npm/pnpm workspaces) | Single deployable package, solo dev, one `src/` tree. Monorepo tooling solves multi-package coordination problems this project doesn't have. |
| **A backend/server of any kind** (Node/Express API, database) | The milestone constraint is "100%-browser, client-side... no server." If persistence beyond a session is needed, it's `localStorage`/IndexedDB in the browser, not a server round-trip. |
| **WebGPU-forced rendering** (`preference: 'webgpu'`) | No proven perf need at this entity/tile count to justify the newer, less broadly battle-tested backend, and one unverified-but-plausible report ties it to blank-canvas failures on Windows+Chrome with integrated GPUs — exactly this dev's platform. Let PixiJS's `autoDetectRenderer` default (WebGL) handle it. |
| **Audio libraries** (Howler.js, etc.) | No audio requirement stated for this milestone's target features. Add only when/if sound becomes part of what's being validated. |
## Stack Patterns by Variant
- Use a flat `Tile[]` array (`y * width + x` indexing), no grid library.
- Because square-grid neighbor/distance math is trivial (`±1` row/col, Chebyshev or Manhattan distance) and doesn't justify a dependency.
- Use `honeycomb-grid` for coordinate conversion, neighbor lookup, and range queries.
- Because hex coordinate math (axial/offset/cube systems, "every other row shifts" rendering offset) is a well-documented footgun — Amit Patel's "Hexagonal Grids" reference (redblobgames.com) is the canonical explanation of why, and honeycomb-grid implements the vetted version of that math rather than you re-deriving it under time pressure.
- Expose `neighbors(coord)`, `distance(a, b)`, `tilesInRange(coord, radius)` from a single `grid/` module, and never let raw offset/axial coordinate values leak into `sim/` or `render/` code directly.
- Because this is the one piece of plumbing likely to get revisited if square vs hex turns out wrong after play-testing — keeping it behind an interface makes that swap a one-module change, not a project-wide refactor.
- Keep all `sim/` logic as pure TS functions/classes operating on plain serializable data (no `Pixi.Container`, no DOM references, no `window` globals inside `sim/`).
- Because that boundary is exactly what would get lifted into a thin Node/Deno authoritative server if a "add a server without rewriting everything" step is ever wanted — and it's also the boundary that makes porting *validated rules* (not code) to the paused Rust/Godot stack straightforward, since the sim module is already a clean, engine-agnostic statement of the rules.
## Recommended Project Structure
## Version Compatibility
| Package A | Compatible With | Notes |
|-----------|------------------|-------|
| `vite@8.4.0` | Node.js 20.19+/22.12+ (check current Vite 8 Node requirement before install — Vite has historically bumped minimum Node on major versions) | Confirm with `node -v` before scaffolding; Rolldown/Oxc-based Vite 8 is new enough (stable March 2026) that very old Node LTS lines may not be supported. |
| `pixi.js@8.23.0` | Modern evergreen browsers (Chrome/Edge/Firefox/Safari current) with WebGL2 | WebGPU path available but not the default; no special polyfills needed for the WebGL2 path targeted here. |
| `vitest@5.1.2` | `vite@8.x` | Vitest tracks Vite major versions closely; both installed fresh together avoids any transitive-version mismatch. |
| `typescript@7.0.x` | `vite@8.x` (via Oxc type-stripping, not `tsc`) | Oxc strips types for the dev/build pipeline independent of the installed `tsc` version; TS7 drops the old Strada compiler-internals API, so any TS-API-dependent tooling (rare for a project this size) should be checked for TS7 support before upgrading. |
| `honeycomb-grid@4.1.5` | ESM-only package | Vite/TS ESM projects consume it natively; no CommonJS interop concerns under the `vanilla-ts` template. |
## Sources
- [PixiJS v8 launch blog](https://pixijs.com/blog/pixi-v8-launches) — v8 performance/architecture claims (HIGH — official)
- [PixiJS 8.x Application.d.ts (unpkg)](https://app.unpkg.com/pixi.js@8.15.0/files/lib/app/Application.d.ts) — `preference`/`autoDetectRenderer` API shape (HIGH — primary source)
- [PixiJS 8.x Events/Interaction guide](https://pixijs.com/8.x/guides/components/events) — EventSystem pointer-over-object behavior change in v8 (HIGH — official docs)
- [PixiJS 8.x Culler Plugin guide](https://pixijs.com/8.x/guides/components/application/culler-plugin) — culling is opt-in, not default (HIGH — official docs)
- [PixiJS 8.x Performance Tips](https://pixijs.com/8.x/guides/concepts/performance-tips) — culling helps GPU-bound, hurts CPU-bound cases (HIGH — official docs)
- npm registry version checks (`npm view <pkg> version`, run 2026-11-29) for `pixi.js` (8.23.0), `phaser` (4.2.1), `vite` (8.4.0), `typescript` (7.0.2), `vitest` (5.1.2), `honeycomb-grid` (4.1.5), `pixi-viewport` (7.0.3), `@pixi/tilemap` (5.0.2), `pathfinding` (0.4.18), `idb-keyval` (6.3.0), `nanostores` (1.5.5), `immer` (11.2.13) (HIGH for the registry numbers themselves)
- [TypeScript 7.0 RC announcement — Microsoft DevBlogs](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0-rc/) — Go-native compiler, stable TS7 release path, Strada API deprecation (HIGH — official)
- [Vite 8 announcement — vite.dev](https://vite.dev/blog/announcing-vite8.html) — Rolldown/Oxc stable, March 2026 (HIGH — official)
- [Vite 7 "Why Vite" docs (v7.vite.dev)](https://v7.vite.dev/guide/why) — esbuild (dev pre-bundle) vs Rollup (prod) split prior to v8 (HIGH — official, version-pinned doc)
- [Phaser v4.0.0 "Caladan" changelog](https://raw.githubusercontent.com/phaserjs/phaser/HEAD/changelog/v4/4.0/CHANGELOG-v4.0.0.md) — stable release dated April 2026, built on new WebGL renderer (HIGH — official changelog)
- [Phaser v4 Release Candidate 7 announcement](https://phaser.io/news/2026/03/phaser-v4-release-candidate-7) — Phaser team's own "more powerful/reliable than Phaser 3" framing (MEDIUM — vendor claim, not independently verified)
- WebSearch: PixiJS vs Phaser tile-grid performance (MEDIUM-LOW — no rigorous tile-grid-specific benchmark found; general WebGL benchmarks show Pixi/Phaser roughly comparable raw FPS, with PixiJS's advantage framed mostly around bundle size and being renderer-only, not a measured tile-grid win)
- WebSearch: Vite 7/8 vs esbuild dev-loop comparisons (MEDIUM — multiple blog sources agree directionally that Vite's dev server is a complete solution vs. esbuild's bare serve mode, though specific benchmark numbers cited are single-anecdote and not independently verified)
- Training-data knowledge of hex-grid coordinate systems (Amit Patel / redblobgames reference) — not independently re-verified this session (MEDIUM — well-established, widely-cited reference in game-dev community, consistent with honeycomb-grid's own documented approach)
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->
## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
