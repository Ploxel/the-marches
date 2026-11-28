# Pitfalls Research

**Domain:** Solo-dev architecture pivot (pause complex Rust/ECS/Godot/Voronoi stack) + incremental complexity layering on a browser-only TS/JS tile-grid strategy prototype (The Marches v2.0 "Browser Sandbox")
**Researched:** 2026-11-29
**Confidence:** MEDIUM — grid/coordinate and engine-architecture findings are HIGH (multiple independent, recent sources incl. a shipped 4X engine writeup); solo-dev pivot/scope-creep findings are MEDIUM (consistent themes across postmortems, but thin on pivot-specific postmortems); AI-opponent findings are MEDIUM (academic + practitioner sources agree on tradeoffs, no browser-strategy-specific postmortem found).

## Critical Pitfalls

### Pitfall 1: Picking a grid representation that fights the eventual production topology

**What goes wrong:**
The prototype adopts offset (row/col) square-grid coordinates, or a hex scheme chosen ad hoc, and bakes that coordinate math directly into dozens of systems (movement, adjacency, fief placement, borders, pathfinding). When a later layering phase needs irregular adjacency (rivers, coastlines, non-uniform province shapes — the whole reason v1.0 chose Voronoi over hex/square per `PROJECT.md`'s "Out of Scope" rejection of rigid grids), every system that assumed "4 or 8 neighbors, fixed offsets" has to be rewritten, not just the renderer.

**Why it happens:**
Square/offset coordinates are the fastest thing to type on day one (`x+1, y`), so a solo dev reaches for them without deciding on a canonical internal representation first. The grid feels like a throwaway detail ("it's just for the prototype"), so the dev doesn't bother abstracting it — then 6 systems later it's load-bearing everywhere.

**How to avoid:**
Before writing any gameplay system, pick one canonical internal coordinate representation (axial/cube for hex, or a single `TileId` opaque type for square) and write neighbor/distance/pathfinding helpers *once* behind that type. Never let gameplay code do raw `x±1, y±1` arithmetic — route everything through `getNeighbors(tileId)`, `distance(a, b)`. This makes a later swap (square → hex, or grid → irregular polygon if the design graduates back to v1.0) a localized change to the helper module, not a project-wide refactor.

**Warning signs:** Grep for raw tile coordinate arithmetic (`.x + 1`, `.y - 1`) spreading into combat, economy, or UI code outside a single grid module. More than one file doing its own "is this tile adjacent" check.

**Phase to address:** Slice 1 (grid sandbox core) — the coordinate abstraction is cheap to establish now and expensive to retrofit once territory/combat/vassalage all reference tiles directly.

---

### Pitfall 2: No single authoritative game-state object — UI, animation, and rules state tangle together

**What goes wrong:**
Because it's "just a quick prototype," game-rules state (gold, population, army strength, tile ownership) gets stored in the same React component state / global mutable object as UI concerns (selected tile, open panel, camera position, animation progress). Early on this is harmless. By the time vassalage contracts, logistics, and recruitment layers are added, every new feature has to reach into a tangle of UI and rules state to know "what actually happened this turn," and bugs appear where a UI-only action (hovering a tile, opening a panel) accidentally mutates something rules-relevant.

**Why it happens:** Browser UI frameworks (React, etc.) make it trivially easy to colocate state with components for fast iteration — which is exactly the right instinct for a throwaway prototype, but the instinct doesn't know when to stop as the sandbox accretes seven more systems.

**How to avoid:** From Slice 1, keep one plain-object/class "world state" that holds only rules-relevant data (ownership, resources, population, contracts) separate from "interaction state" (selection, camera, open UI panels, animation). The world state should be mutable and framework-agnostic (a plain TS object/class, not Redux or React state) for performance and portability; the UI layer reads it and renders, but never mutates it directly — it dispatches an intent/command that a single update function resolves. This mirrors how a shipped browser 4X engine separates "canonical state," "interaction state," and "render state" and routes all rules changes through one synchronous update function. (Confidence: HIGH — corroborated by a published engine-architecture writeup and general game-dev consensus that mutable sim state should live outside the UI framework.)

**Warning signs:** A rules value (gold, army count) that can change from inside a render/UI event handler without going through one central "apply this turn's actions" function. Difficulty writing a unit test for "what happens this turn" without mounting the UI.

**Phase to address:** Slice 1 — the cost of this separation is near-zero now; it becomes a multi-day refactor once vassalage/logistics/recruitment layers all read and write world state from their own UI panels.

---

### Pitfall 3: AI opponent complexity trap — building "smart" AI before the rules it governs have stabilized

**What goes wrong:** The dev invests in a sophisticated AI (minimax, utility scoring, behavior trees) for the realm AI early, tuned against the current ruleset. Each subsequent layering phase (vassalage, logistics, recruitment) changes what "a good move" means, silently invalidating the AI's tuning. The dev either re-tunes AI after every layer (expensive, keeps happening) or the AI visibly ignores new mechanics (looks broken, undermines playtesting signal on the very layer being validated).

**Why it happens:** AI feels like "real work" and is satisfying to build; it's tempting to make the single AI opponent feel competent early so early playtests feel like a game. But AI sophistication is the most layer-coupled system in the entire stack — it has to understand every mechanic that exists to make good decisions about it.

**How to avoid:** Keep AI deliberately dumb and legible through early layers: simple scripted priority lists or FSM behavior ("if enemy strength > mine, defend; else expand") rather than search-based or learned AI. Treat the AI opponent as a mechanism to generate pressure and exercise systems, not as a design target in itself, until the ruleset is layered-in and stabilizing. Only invest in smarter AI (influence maps, utility AI) once a given layer is validated and unlikely to change its fundamentals. Academic and practitioner sources agree scripted/FSM AI is "good enough" for most strategy titles and that emergent/search-based AI has a large, hard-to-tune search space — not worth the cost this early. (Confidence: MEDIUM — consistent across a Game Developer article, a university AI course, and an RTS emergent-behavior paper; no single authoritative source.)

**Warning signs:** Spending a playtesting session "fixing the AI" instead of evaluating the mechanic the session was meant to validate. AI code with special-case branches per feature layer ("if vassalage enabled, do X").

**Phase to address:** Slice 1 (ship the dumbest AI that creates opposition) and explicitly re-flagged at each later layering phase (politics, logistics, recruitment) as a "does AI need to react to this?" checklist item rather than a default yes.

---

### Pitfall 4: Re-growing v1.0's ambition inside the "quick prototype" (scope creep via re-litigating paused decisions)

**What goes wrong:** Because the dev already designed millions-of-entities ECW clustering, dynamic Voronoi borders, and lockstep determinism for v1.0, those same instincts bleed into the "simple" browser prototype — e.g. building a generic plugin/layer system before there are two layers to generalize from, or re-deriving an influence-map border algorithm with full rigor before a single playtest has happened. The prototype slowly turns into a second, parallel production architecture, defeating the entire point of the pivot (fast, cheap design validation).

**Why it happens:** The dev has already thought deeply about the "right" way to build each system (it's in `PROJECT.md`'s paused section) and it's psychologically hard to build something deliberately cruder when you know the "correct" version. Sunk-cost thinking from the design doc leaks into implementation discipline.

**How to avoid:** Explicitly write a one-line "prototype law" at the top of the sandbox codebase: *if a solution would take more than ~1 day, there is almost always a cruder one that takes an hour and answers the same design question.* Before starting any layering phase, write down the single design question it must answer (e.g. "does CK3-style vassalage feel meaningful at this scale?") and refuse to build anything that doesn't serve answering that question. Keep a parking-lot doc for "proper" implementation ideas that belong in the eventual production rebuild, not the sandbox — this is the single most repeated fix in solo-dev scope-creep postmortems. (Confidence: MEDIUM — pattern repeated across multiple solo-indie-dev postmortems, though none is this exact pivot scenario.)

**Warning signs:** Writing an abstraction layer, config system, or generic "framework" inside the sandbox before the 2nd concrete use case for it exists. Spending more time on a system's internals than the design question it's meant to test.

**Phase to address:** Every layering phase — this is a standing discipline check, not a one-time fix, but it should be named explicitly as an exit criterion when Slice 1 is scoped, so the pattern is caught before it repeats across 6+ later layers.

---

### Pitfall 5: Treating "porting back to production" and "throwing away the prototype" as the only two options

**What goes wrong:** The dev assumes that whatever code exists in the browser sandbox when a layer is validated must either become the literal production implementation (dragging prototype shortcuts — global mutable state, no persistence, synchronous single-tab turn loop — into the Rust/ECS/Godot stack) or get discarded wholesale (losing the actual validated design knowledge: numbers, pacing, which interactions matter). Both failure modes are common: the first reproduces exactly the "poor practices carried into production" trap documented in prototyping post-mortems; the second throws away the one thing the milestone was for.

**Why it happens:** "Prototype vs production" gets framed as a code question ("do I reuse these files?") when it should be framed as a design-knowledge question ("what did I learn that production needs to encode?").

**How to avoid:** Define — explicitly, in writing — what graduates and what doesn't, before starting to build each layer, not after:
- **Graduates (design knowledge, re-specified, not re-used as code):** validated numeric ranges/pacing (e.g. "contract tyranny meter needs to span ~5 steps before revolt feels earned"), validated interaction patterns ("players consistently ignored the priority matrix until X was added"), validated UI/feedback needs, and any rule that survived 2+ playtests unchanged.
- **Prototype-only (thrown away, never ported):** the TS data structures, the rendering/UI code, the save format, the AI implementation, anything written under the Pitfall 4 "crude is fine" law.
- **Never promote prototype *code* directly into the Rust/ECS stack** — re-implement validated mechanics from the written spec against flecs/ECS idioms. The only artifacts that should survive the port are documents (design notes, numeric tables, a short "what we learned" doc per layer) — mirroring the common postmortem advice that a true prototype should be discarded and recoded using what was learned, not wrangled into production shape. (Confidence: MEDIUM-HIGH — directly corroborated by multiple independent prototyping postmortems; counter-view exists for well-tested code reuse, but that applies less here since the stacks are fully different languages/engines.)

**Warning signs:** Any plan that says "move this TS file into the Rust port." Any decision to keep the prototype's save format "compatible" with the eventual production persistence model.

**Phase to address:** Milestone transition / graduation decision (end of v2.0, before any resumption of v1.0) — but the *criteria* should be written now, at Slice 1 kickoff, so each layer's playtest is scored against them instead of improvised later.

---

### Pitfall 6: Coupling rules logic to the rendering/UI framework

**What goes wrong:** Game logic (turn resolution, combat math, economy ticks) gets written as event handlers inside React components or directly inside a PixiJS render loop "because it's faster to wire up that way." This works fine for Slice 1's single realm + AI realms. By the time logistics (streaming resources over time) and recruitment (veterancy over many turns) layers land, the dev needs to run simulation steps independent of render frames (e.g. fast-forwarding turns, headless AI-vs-AI testing to balance the ruleset) and can't, because sim and render are the same code path.

**Why it happens:** Framework examples and tutorials show logic-in-component patterns because they're optimized for CRUD-style UIs, not turn-based simulations; it's the path of least resistance for someone who hasn't built this kind of system before.

**How to avoid:** From Slice 1, keep a pure, synchronous "engine" function — `applyTurn(state, actions) -> newState` — with zero DOM/Canvas/React calls inside it. The render layer polls or subscribes to state; it never calls into engine internals directly from an event handler without going through that function. This also directly enables Pitfall 3's AI-tuning workflow (headless AI-vs-AI simulation for balance) almost for free, and matches the pattern a shipped 4X engine converged on after hitting exactly this problem (drift between local/online behavior, replay desync) from not enforcing the boundary early. (Confidence: HIGH.)

**Warning signs:** Game-state mutation inside an `onClick` handler or a `requestAnimationFrame` callback that isn't just reading state. No way to run "100 turns, no rendering" to check balance.

**Phase to address:** Slice 1 — this is the same effort as Pitfall 2's state separation and should be solved in the same pass.

---

### Pitfall 7: Layering complexity faster than playtesting can validate it

**What goes wrong:** The milestone plan explicitly says each layer should be "validated by play-testing before the next layer lands" — but in practice, momentum from finishing a layer's code makes it tempting to start the next one immediately ("I'll playtest both together, it'll be faster"). Two or three layers land before a real playtest happens. When something feels wrong, the dev can't tell which layer caused it, so diagnosing requires disabling layers one at a time — exactly the overhead the sandbox was built to avoid.

**Why it happens:** Playtesting your own prototype solo is unglamorous compared to building the next feature, and a solo dev has no external pressure (no teammate waiting, no scheduled playtest session) forcing the pause.

**How to avoid:** Make "playtest + written verdict" a literal phase deliverable, not a vibe — each layering phase's definition of done includes a short written note ("this mechanic felt X, numbers Y need adjustment, proceed/hold/cut") before the next phase's roadmap item is allowed to start. Build a feature flag / toggle for each layer so it can be disabled independently during diagnosis without reverting code.

**Warning signs:** Two or more "Target features" layers merged into one phase without an intervening playtest note. Inability to answer "which layer made this feel worse" without code archaeology.

**Phase to address:** Every layering phase after Slice 1 — should be a standing roadmap/phase-gate rule, not a one-off fix.

---

### Pitfall 8: Letting the client see information the design says it shouldn't (AI/fog-of-war/hidden-info shortcuts)

**What goes wrong:** Because this is a single-tab, client-only prototype, the natural implementation keeps 100% of world state (including AI realms' hidden info, fog-of-war, future events) in the same JS object the player's UI reads directly. This is harmless for design validation now, but it quietly becomes the save/serialization model, and later layers (DM/GM mode, asymmetric roles, PK/CK mortality secrecy) can't be meaningfully playtested for "does hiding information create the right tension" because nothing is actually hidden — the dev can always just inspect state in devtools and lose the ability to honestly judge whether a mechanic needs real information asymmetry before it graduates.

**Why it happens:** There's no network boundary in a client-only prototype, so there's no natural enforcement point for "the player shouldn't see this" the way there would be in a client/server split.

**How to avoid:** For any mechanic whose design *depends on* hidden information being validated (fog-of-war, AI realm secrets, PK/CK dynastic secrets), simulate the information boundary even without a server: compute a player-filtered view object and render only from that, never from full world state, even though nothing stops you from cheating. This is cheap (a filter function) and preserves the ability to honestly evaluate whether the "not knowing" is fun — matching the "a player-filtered snapshot must never be accepted as engine input" boundary used in a comparable shipped 4X engine, applied here to the render boundary instead of a network boundary. (Confidence: MEDIUM.)

**Warning signs:** Any UI component reading the full world-state object instead of a filtered view, for a mechanic whose whole point is incomplete information.

**Phase to address:** Whichever layering phase first depends on hidden information being meaningful (likely politics/vassalage secrecy or asymmetric roles) — not Slice 1, since Slice 1 has no hidden-info mechanic per the target-features list.

---

### Pitfall 9: Confusing "feature parity with Crownage" for "validated the project's actual design"

**What goes wrong:** Crownage is cited in `PROJECT.md` as the inspiration for *process* (fast browser iteration), not as the design target. There's a risk the sandbox quietly optimizes toward "look as polished/complete as Crownage's baseline (population, gold, aggregate combat, territory)" and declares victory on Slice 1, while never actually exercising the project's differentiators (CK3 vassalage contracts, Foxhole logistics friction, M&B recruitment arcs, RimWorld priority automation, Home Anchoring) that are the actual reason this project exists over "just play Crownage." The milestone could ship a competent generic 4X loop that validates nothing specific to The Marches.

**Why it happens:** The Crownage-equivalent baseline is explicitly called out as "first slice," so it's an easy, well-scoped target to over-polish, while the differentiating layers are vaguer and harder, making them easy to defer indefinitely ("just one more balance pass on the baseline").

**How to avoid:** Timebox Slice 1 explicitly — it exists only to get a testable grid+economy+combat substrate under the differentiating layers, not to be fun on its own. Define Slice 1 "done" as "stable enough to add vassalage on top of," not "feels good to play solo." Schedule the first differentiator layer (likely vassalage/contracts, since it's the most unique pillar) immediately after, and resist polishing Slice 1's baseline loop further once that bar is met.

**Warning signs:** Multiple consecutive work sessions spent tuning population/gold/combat-aggregate numbers with no differentiator layer started. Playtests that only ever exercise Slice-1-era mechanics.

**Phase to address:** Slice 1 exit criteria (scoping decision) and roadmap ordering of the first layering phase.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|-----------------|------------------|
| Hard-coding tile coordinates as raw `{x, y}` tuples everywhere instead of an opaque `TileId` | Fastest to write on day one | Project-wide rewrite when grid topology or adjacency rules change | Never — the `TileId`/neighbor-helper abstraction costs almost nothing extra on day one |
| Storing rules state inside React/UI component state | Fast wiring for a demo-able UI | Can't run headless simulation (AI tuning, balance testing) later; UI bugs corrupt game state | Only for a single-session, single-feature spike that will be deleted, never for Slice 1 onward |
| Global mutable "god object" for all world state, no filtered views | Simple to read/write from anywhere | Makes hidden-information mechanics (fog of war, secrets) impossible to honestly evaluate | Acceptable until a layer's design depends on information asymmetry; add filtering then |
| Synchronous same-tab AI (no web worker) | Trivial to implement, easy to debug | Blocks UI thread on larger AI searches; must be restructured once AI gets smarter or grid gets larger | Fine through early layers while AI stays simple (Pitfall 3); revisit if AI gets expensive |
| Ad hoc JSON `localStorage` save format per layer, no versioning | Zero setup cost | Breaks every save when the next layer changes the schema; blocks regression playtesting across sessions | Acceptable only if saves are treated as fully disposable (re-roll a new game after every layer) — decide this explicitly, don't let it happen by accident |
| Skipping a toggle/flag per feature layer | Less code to write per layer | Can't isolate which layer caused a playtest regression (Pitfall 7) | Never past Slice 1 — the flag is cheap and is the main diagnostic tool available to a solo dev without a QA team |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|-----------------|-------------------|
| Canvas/WebGL rendering library (PixiJS or similar) | Driving game-logic updates from the render loop's `onTick` | Render loop only reads state and draws; a separate fixed-step or turn-driven update calls the pure engine function |
| Browser `localStorage`/`IndexedDB` persistence | Treating it as a long-term save format that must stay compatible across layers | Version the save schema explicitly; accept that most saves will be thrown away each time a layer changes state shape |
| Any future reuse of Azgaar/production map data in the prototype | Importing the full production JSON/GeoJSON pipeline into the browser sandbox "to be consistent" | Generate or hand-author small synthetic grid maps for the sandbox — importing the real 13,000 km dataset reintroduces the complexity the pivot is trying to avoid |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|-----------------|
| One DOM/Canvas object per tile with React reconciliation per tile | Frame drops, janky pan/zoom as grid size grows | Render via a single Canvas/WebGL draw pass (sprite batching) rather than one React-managed node per tile; keep tile data in typed arrays, not objects-per-tile, if the grid grows past a few thousand tiles | Noticeable above roughly a few thousand rendered tiles with naive per-tile DOM/React nodes; fine at small prototype scale (tens to low hundreds of tiles) |
| Recomputing full-map influence/border calculations every frame instead of every turn | UI feels sluggish as layers (vassalage borders, influence maps) are added | Recompute territorial/influence overlays on turn boundaries or on explicit invalidation, not every render frame | Becomes noticeable once an influence-map or border-recalculation layer is added on top of Slice 1's simpler ownership model |
| Deep-cloning the entire world state every turn "to be safe" (avoid mutation bugs) | Turn processing slows as state grows with each added layer (contracts, logistics convoys, recruitment pools) | Mutate the single authoritative state object in place inside the pure engine function (Pitfall 2/6); only snapshot for save/undo, not every turn | Becomes noticeable once logistics/recruitment layers add per-entity tracked state (convoys, veterancy) at more than trivial counts |
| Single-threaded AI search blocking the UI thread | Browser tab freezes briefly on the AI's turn | Keep AI evaluation cheap (Pitfall 3) through early layers; move to a Web Worker only if/when AI complexity genuinely requires it | Becomes noticeable once AI does any kind of lookahead/search deeper than a shallow heuristic |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-------------------|
| Testing only against yourself as "the player," never as the AI's opponent perspective | Balance that only feels right from one seat; AI exploits or gets exploited unnoticed | Periodically play as the "AI should win" side, or run AI-vs-AI headless sessions (enabled by Pitfall 6's pure engine) to sanity-check balance from both sides |
| No visible signal when a new layer changes existing numbers (e.g. recruitment changes what "gold" buys) | Playtester (you) can't tell if a felt change is the new layer or stale assumptions from the old one | Keep a short per-layer changelog of numeric/rule changes to reference during the next playtest session |
| Prototype UI polished to look finished | Risk of mistaking "looks done" for "mechanic validated"; also wastes time against the pivot's speed goal | Deliberately keep UI utilitarian (labels, numbers, debug overlays) until a mechanic is validated; polish is a production-rebuild concern |

## "Looks Done But Isn't" Checklist

- [ ] **Grid/tile system:** Looks complete once movement and rendering work — verify there is no raw coordinate arithmetic outside the grid module before calling it done (Pitfall 1).
- [ ] **A new layer (e.g. vassalage, logistics):** Looks complete once the happy path works in a demo — verify it has been played at least once as the AI/opponent side and has a written playtest verdict before starting the next layer (Pitfall 7).
- [ ] **AI opponent:** Looks complete once it makes "reasonable" moves in Slice 1 — verify it was re-checked against each subsequent layer's new options, not silently ignoring them (Pitfall 3).
- [ ] **Any mechanic claimed to "validate" a design pillar (e.g. vassalage contracts):** Looks complete once implemented and clicked through once — verify it was actually tested under the specific tension the pillar is meant to create (e.g. a vassal actually defying a bad liege), not just that the UI renders a contract.
- [ ] **Hidden-information mechanics (fog of war, secrets):** Looks complete once implemented — verify the render layer actually reads a filtered view, not full world state (Pitfall 8).

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|----------------|------------------|
| Grid coordinates hard-coded everywhere (Pitfall 1) | MEDIUM | Introduce a `TileId`/neighbor-helper module now; mechanically replace raw arithmetic call-sites one system at a time; grid logic is usually localized enough to retrofit if caught before 5+ systems depend on it |
| Rules state tangled with UI state (Pitfall 2) | MEDIUM-HIGH | Extract a plain world-state object; move each system's reads/writes behind it one at a time, starting with the system about to be touched by the next layering phase (forces the fix exactly where it's about to matter) |
| AI re-tuning debt piling up across layers (Pitfall 3) | LOW-MEDIUM | Strip AI back to the simplest scripted/FSM version that's "good enough," re-tune only against the current, stabilized ruleset; resist the urge to make it smart again until layering slows down |
| Sandbox re-growing v1.0-style ambition (Pitfall 4) | LOW | Delete/shelve the over-built abstraction; replace with the crudest thing that still answers the open design question; note the "proper" idea in a parking-lot doc for the eventual production rebuild |
| Multiple layers shipped without playtesting (Pitfall 7) | MEDIUM | Add feature flags retroactively per layer; disable all but the earliest unvalidated layer; playtest and verdict it before re-enabling the next |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|-------------------|---------------|
| Grid representation lock-in (1) | Slice 1 | All tile adjacency/distance logic routes through one module; no raw `x±1` arithmetic in gameplay code |
| Tangled UI/rules state (2) | Slice 1 | Rules state lives in one plain object; a "run N turns headless" script works without mounting UI |
| Rendering/engine coupling (6) | Slice 1 | `applyTurn(state, actions)` is callable and testable with zero DOM/Canvas calls |
| AI complexity ahead of ruleset stability (3) | Slice 1, re-checked every layering phase | AI behavior change log stays short; no "AI ignores layer X" bug reports after a layer ships |
| Scope creep / re-growing v1.0 ambition (4) | Every layering phase | Each phase's build time roughly matches the "crude is fine" estimate; parking-lot doc exists and is used |
| Prototype-vs-production boundary dishonesty (5) | Milestone transition (graduation decision), criteria written at Slice 1 kickoff | A written graduation checklist exists before any code is proposed to move toward the Rust/Godot stack |
| Layering faster than playtesting (7) | Every layering phase | Each phase has a written playtest verdict before the next phase's roadmap item starts |
| Hidden-info leakage (8) | First layer that depends on hidden information (likely politics/vassalage or asymmetric roles) | Render layer provably reads only a filtered view for that mechanic |
| Crownage-parity false validation (9) | Slice 1 exit criteria + roadmap ordering | First differentiator layer (vassalage or equivalent) is scheduled immediately after Slice 1, not deferred for "more polish" |

## Sources

- [Red Blob Games — Hexagonal Grids](https://www.redblobgames.com/grids/hexagons/) — canonical coordinate-system guidance (axial/cube vs offset), HIGH confidence, widely cited reference in game dev
- [Red Blob Games — Grid parts and relationships](https://www.redblobgames.com/grids/parts/) — separating canonical grid representation from display coordinates
- [dev.to — Inside the architecture of a 4X strategy game: one core for local play, AI, and multiplayer](https://dev.to/ernest_dev/inside-the-architecture-4x-strategy-game-one-core-for-local-play-ai-and-multiplayer-8l1) — directly corroborates Pitfalls 2, 6, 8 (single authoritative state, pure synchronous engine, filtered-snapshot boundary), from a shipped project; MEDIUM-HIGH confidence, single source but highly specific and consistent with general architecture best practice
- [Jeff Atwood — The Prototype Pitfall (Coding Horror)](https://blog.codinghorror.com/the-prototype-pitfall/) — "a true prototype should be discarded and recoded," corroborates Pitfall 5
- [dev.to — Coding Prototypes](https://dev.to/adactio/coding-prototypes-n01) — wrangling prototype code into production often costs more than rewriting
- [Wayline — Why Indie Timelines Implode: Our Postmortem](https://www.wayline.io/blog/indie-timelines-postmortem) — solo-dev scope-creep patterns, "parking lot" doc practice, corroborates Pitfall 4
- [Wayline — Scope Freeze vs Scope Creep for Solo Devs](https://www.wayline.io/blog/scope-freeze-vs-scope-creep-solo-dev) — counterpoint that rigid scope freezes can also fail; informs the "crude but on-target" framing
- [dev.to — Stop Over-Engineering Your Indie Project](https://dev.to/ntty/stop-over-engineering-your-indie-project-3j0h) — over-built infrastructure as procrastination, corroborates Pitfall 4
- [Game Developer — Building AI for Games that Scales](https://www.gamedeveloper.com/game-platforms/building-ai-for-games-that-scales) — scripted AI cost/maintenance tradeoffs, corroborates Pitfall 3
- [University of Essex repository thesis — player expectations of strategy game AI](https://repository.essex.ac.uk/38291/1/Repository-Thesis.pdf) — players dislike nonsensical AI moves; informs Pitfall 3's "re-check AI against new layers"
- [arXiv 1201.3117 — RTS emergent AI behavior paper](https://www.arxiv.org/pdf/1201.3117) — emergent AI's large search space and unpredictability tradeoffs, corroborates Pitfall 3
- [dev.to — Functional immutable game state](https://dev.to/binarykoan/functional-immutable-game-state-2fal) — mutable-vs-immutable sim state tradeoffs, informs Technical Debt table entries
- [GameDev.net — lessons learned, hobby game development](https://gamedev.net/forums/topic/513673-lessons-learned-hobby-game-development/4348232/) — general solo-dev lessons on reuse vs rewrite, informs Pitfall 5's nuance
- [Mostly Python — Resuming work on a stale project](https://mostlypython.substack.com/p/resuming-work-on-a-stale-project) — practices for resuming paused solo projects (README notes, verifying assumptions), informs the pivot/pause framing in context (The Marches' v1.0 architecture stays on disk per `PROJECT.md`)

---
*Pitfalls research for: The Marches v2.0 Browser Sandbox (Grid Pivot) milestone*
*Researched: 2026-11-29*
