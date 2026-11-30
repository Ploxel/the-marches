# Feature Research

**Domain:** Browser-based tile-grid territorial strategy (Crownage-like lightweight 4X/grand-strategy) — first playable slice for The Marches v2.0 "Browser Sandbox (Grid Pivot)"
**Researched:** 2026-11-29
**Confidence:** MEDIUM (cross-validated across 3+ live genre examples — Crownage [already studied, settled per milestone context], OpenFront.io, Conquest.io/FrontWars-class `.io` territory games — plus adjacent-genre AI-pattern evidence from Halite/Paper.io bot post-mortems. No official docs/SDKs apply to this domain; all findings are WebSearch-sourced and triangulated across independent sources, not Context7/official-doc verified.)

## Feature Landscape

### Table Stakes (Slice 1 — must build now, non-negotiable for it to feel like a real game)

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Tile grid with per-tile ownership | Every genre example (Crownage, OpenFront, Conquest.io, FrontWars) renders the world as owned/neutral/enemy tiles — this IS the game board | LOW–MEDIUM | **See Architecture Decision #1 below — how ownership is computed, not just stored, is the single highest-leverage slice-1 decision.** |
| Player realm + 2-4 AI realms, visually distinguished | A map with only one color isn't a strategy game; distinguishing "mine / theirs / neutral" at a glance is the baseline readability bar | LOW | Color-per-faction on tiles; matches Crownage/OpenFront token coloring. |
| Territory expansion via attack/push | Core verb of the genre — OpenFront/Conquest.io/FrontWars all expand by committing troops against an adjacent owned-or-neutral tile; Crownage abstracts this as broad-attack vs directed-offensive | MEDIUM | Must support both "grow into neutral/unclaimed land" and "grow by defeating an enemy" — these can share one resolution function (see Architecture Decision #3). |
| Abstract front-based combat resolution (no unit micro) | Milestone explicitly scopes this as the Crownage-equivalent baseline; OpenFront confirms the pattern generalizes (attack speed = troop count × shared-border length, modified by terrain) | MEDIUM | Confirmed genre-standard, not a Marches-only idea — multiple independent `.io` games converge on "troops vs. border length vs. terrain modifier" as the resolution formula. |
| Single abstract currency (gold) accruing from territory | Crownage uses one gold currency; OpenFront ties gold to territory size + trade; neither does multi-resource logistics at this tier | LOW | Deliberately the OPPOSITE of the already-designed Foxhole logistics layer — that's intentional; see Anti-Features and layering order. |
| Population growing on its own (no villager micro) | Both Crownage and OpenFront auto-grow population from territory/cities without manual villager assignment — this is what makes the genre low-APM and winnable in a single sitting | LOW | Matches Crownage's validated baseline directly; do NOT add AoE-style manual villager micro in slice 1 — that's an already-designed LATER layer. |
| AI opponents with a basic "greedy but not reckless" expansion heuristic | Every bot post-mortem examined (Halite, Paper.io-style) converges on: score neighboring tiles by value/cost, prefer tiles connected to existing territory, de-prioritize or abandon overextended/risky pushes | MEDIUM | LOW-confidence specifics (adjacent-genre evidence, not territory-game-specific), but the pattern (greedy + risk-aware, not pure-random) is corroborated across multiple independent sources. |
| Tick/turn loop driving economy + AI + combat | Every example has some cadence (real-time tick or discrete turn) that advances income, AI decisions, and combat simultaneously | LOW–MEDIUM | Given The Marches' determinism discipline from v1.0, a simple fixed-tick loop (even if not full lockstep) is the natural carry-over habit — cheap to keep even though full lockstep is explicitly deferred. |
| Minimal UI: map view, realm info panel, attack/commit control | Without a way to see your gold/population and commit troops to a target, there's no game, just a screensaver | LOW–MEDIUM | Can be bare HTML/Canvas overlay; aesthetic polish is explicitly deferred (per milestone's "architecture skeleton" framing). |
| Session end condition (win/elimination/dominance threshold) | Conquest.io and FrontWars both use land-control thresholds (50-80%) for match end; without *some* end-state, playtesters have no way to judge "did this design work" | LOW | Doesn't need to be the final game's win condition — just needs to exist so playtests produce a legible outcome. |

### Differentiators (Slice 1 — nice to include early, safely deferrable if time-pressured)

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Cities/settlements as population-cap anchors (not just raw tile count) | Crownage's own 0.4.0 balance change made this matter — pure territorial conquest without founding cities became deliberately suboptimal. OpenFront confirms independently (cities = +pop cap). This is a validated, cross-game-confirmed insight, not a guess. | MEDIUM | **Recommend pulling this into slice 1 rather than deferring** — it's cheap (one more tile-type + a population-cap formula) and it's the single most load-bearing "is this fun / does conquest-only feel hollow" validation signal from the two reference games studied. |
| Terrain modifiers on attack speed/defense | OpenFront confirms (mountains: 25% slower capture, 30% more attacker casualties); adds tactical texture without unit micro | LOW–MEDIUM | Only valuable if the imported/generated grid has >1 terrain type; trivial to stub as a per-tile multiplier even if terrain variety is minimal in slice 1. |
| AI "attitude" shifting with sustained trade/non-aggression | Already studied in Crownage (hostile/neutral/friendly shifts from sustained trade) — cheap approximation: AI hostility score nudged by turns-without-conflict | LOW–MEDIUM | Foreshadows the vassalage/diplomacy layer without requiring it; purely a scalar on the AI decision function. |
| Basic automatic trade/income bonus between player's own cities | Crownage's fully-automatic caravan trade (no manual logistics) is validated and simple — an income multiplier for connected-city pairs | LOW | This is explicitly the "fake" abstraction the real Foxhole logistics layer will replace — keep it simple and swappable (see Anti-Features). |

### Anti-Features (Things that look like genre table-stakes but would be scope-creep or outright contradict the layering plan)

| Anti-Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|------------------|-------------|
| Unit-level tactical micro-combat (even simplified) | "Real" strategy games have unit control; tempting to add early for "depth" | Milestone explicitly scopes slice 1 as aggregate/abstract combat; the hybrid wargame+action tactical sub-map is an already-designed LATER layer with its own zoom/desfragmentation requirements — building it now duplicates the eventual real system | Keep combat resolution behind a single pluggable function (troops, border, terrain → outcome); add the tactical sub-map as its own later layer when validated |
| Multi-resource production chains / physical cart logistics | Feels more "real" and is already fully designed (Foxhole layer) | Building streaming logistics before the core expansion/combat/AI loop is validated means paying the most expensive already-designed system's cost before knowing if the cheap loop is even fun | Single abstract gold currency now; logistics is the natural slice-3/4 layer once fief buildings exist (see Layering Order) |
| Irregular Voronoi world topology | It's the "real" v1.0 design and visually distinctive | Milestone explicitly overrides this for v2.0 — square/hex grid only, to keep iteration fast; re-adding Voronoi math now defeats the entire point of the pivot | Square or hex tile grid; revisit Voronoi only if/when resuming v1.0 production architecture |
| Persistent multiplayer accounts / Home Anchoring / async offline AI roles | These are core to The Marches' long-term vision and already fully designed | Milestone explicitly descopes this to "single browser tab, one human player vs AI" — there are no other human players to be offline *from* yet; building Home Anchoring now has literally nothing to anchor against | Defer entirely; revisit only in a future milestone that reintroduces real multiplayer |
| DM/GM mode, asymmetric non-lord player roles (adventurer, artisan, soldier-of-the-line) | Rich, already-designed, feels like "the real game" | Both require either multiple concurrent human players or a populated NPC labor economy that doesn't exist yet in slice 1; building them now has no substrate to attach to | Defer until after vassalage + fief construction + priority matrix layers exist and (for DM mode / asymmetric roles) until real multiplayer returns |
| Polished art/shader work (heraldry shaders, normal maps, VFX) | The v1.0 design doc specifies these in detail | Pure production-architecture artifacts; irrelevant to validating *design*, which is the entire point of this milestone | Flat colored tiles/icons; defer all shader work |

## Feature Dependencies

```
[Tile grid + ownership model]
    └──requires──> [Architecture Decision #1: ownership-as-computed-field, not direct-mutation]

[Abstract front-based combat]
    └──requires──> [Architecture Decision #3: pluggable CombatResolver interface]
    └──enhances──> [Territory expansion]

[AI opponents]
    └──requires──> [Territory expansion] + [Abstract combat] (AI needs something to decide about)

[Cities as population anchors] (slice-1 differentiator)
    └──enhances──> [Single gold economy] (validated by Crownage 0.4.0 + OpenFront)

[Fief construction (AoE grid placement)] (slice 2, already designed)
    └──requires──> [Tile grid] (must exist first — reuses the same grid, adds a "buildable" layer)
    └──enables──> [Recruitment & veterancy] (needs barracks/villages to recruit from)
    └──enables──> [Streaming logistics] (needs production buildings + depots to move goods between)
    └──enables──> [Priority matrix] (needs individual NPC workers living inside a fief)

[Vassalage / feudal contracts] (slice 2/3, already designed)
    └──requires──> [Ruler/character entity, separate from Realm entity] (Architecture Decision #2)
    └──enables──> [Heraldry] (knighthood/rank needs a character+title concept to attach to)
    └──enables──> [Asymmetric mortality PK/CK] (dynastic succession needs character entities, not just realm entities)

[Streaming logistics (Foxhole)] (slice 3/4, already designed)
    └──requires──> [Fief construction] + [multi-resource production] (contradicts slice-1 single-gold economy by design — intentional replacement, not an extension)

[Priority matrix (RimWorld)] (slice 4/5, already designed)
    └──requires──> [Fief construction] + [individual NPC worker entities] (not realm-scalar population)

[Low-fantasy ritual magic] (slice 5+, already designed)
    └──requires──> [Ruler/character entity] + [generic tile/army StatusEffect system] (reusable primitive, also wanted by terrain/weather/siege)

[Hybrid tactical sub-map combat] (slice 5/6, already designed)
    └──requires──> [Pluggable CombatResolver interface] (slots in beside, not instead of, the abstract resolver)

[Home Anchoring / asymmetric non-lord roles / DM mode] (NOT a candidate layer for this milestone)
    └──requires──> real persistent multiplayer (explicitly out of scope for "single browser tab, one human player vs AI")

[Influence-map territorial borders] ──conflicts-if-retrofit-attempted──> [discrete flood-fill/border-attack ownership model]
```

### Dependency Notes

- **Tile grid requires Architecture Decision #1:** see below — this is the one piece of slice-1 plumbing that is expensive to change after the fact, because every other system (combat, AI targeting, cities, later influence-map borders) reads tile ownership.
- **Vassalage requires Ruler/character entity split:** vassalage is fundamentally a relationship *between named leaders*, not between abstract realms. If "realm" and "ruler" are the same object in slice 1 (likely, since slice-1 AI realms don't need named leaders), vassalage can still be bolted on *as long as* the realm object carries an extensible "owningCharacter" reference from day one — cheap now, expensive to retrofit once dozens of systems read `realm.owner` as if it were permanent and singular.
- **Streaming logistics conflicts with (replaces) the slice-1 economy:** this is deliberate, not a bug. Crownage's own validated baseline uses a single abstract currency; Foxhole-style physical-cart logistics is a different economic model, not a superset. Expect to swap, not extend, the economy module when this layer lands — which is exactly why the slice-1 economy code should sit behind a clean module boundary (see Architecture Decision #4).
- **Influence-map borders conflict with naive flood-fill ownership if retrofitted:** this is the single most important dependency flag in this document — see Architecture Decision #1.

## Architecture Decisions Slice 1 Must Get Right (flagged per the downstream brief)

### Decision #1 — Ownership as a *computed* field over an influence function, not a *directly mutated* flag (HIGH risk if deferred)

The Marches' already-designed territorial system uses influence maps: each castle/tower/army emits influence that decays radially; a tile's owner is whichever faction has the highest net influence there (allied minus enemy). This is the eventual system (see `.planning/reference/design.md` §10).

The naive genre-standard shortcut — direct tile-owner mutation driven by border-adjacent attack resolution (what Crownage, OpenFront, Conquest.io, and FrontWars all visibly do) — is NOT the same data model. It treats ownership as authoritative state that combat events flip directly, tile by tile.

**The two models look identical in a 2-4-realm, single-capital-per-realm slice-1 prototype** — a trivial influence function (one source per realm = capital, flat/linear decay, ties broken by first-claim) produces visually indistinguishable results from flood-fill border-attack. But:
- Building slice 1 on **direct-mutation ownership** and later adding multiple influence sources per realm (castles, towers, armies — the real design) means rewriting the entire ownership-authority model and the entire combat-to-territory feedback loop.
- Building slice 1 on **influence-as-computed-field from day one** means later layers (more sources, garrison-size-weighted power, army-in-the-field as a temporary source) are just *adding more inputs to the same function* — no rewrite.

**Recommendation:** implement the trivial single-source influence function now, even though it is barely more code than flood-fill. This is the highest-leverage slice-1 architecture decision in this document.

### Decision #2 — Model "Realm" (territory + economy + army) and "Ruler" (named leader/character) as separate, linked entities from the start (MEDIUM risk if deferred)

Slice-1 AI realms don't need a named ruler to function. But vassalage, heraldry, and PK/CK mortality are all fundamentally things that happen to *characters*, with realms as property characters hold. If slice 1 (and slice 2's fief layer) conflate "realm" and "player/AI account" into one object, dynastic succession (the mechanical core of CK) becomes a forced migration rather than a natural extension, because every system will have grown to assume `realm.owner` is a permanent 1:1 identity.

**Recommendation:** give `Realm` an `ownerCharacterId` field from the start, even if slice 1 only ever creates one trivial character per realm with no traits, no mortality, and no UI. The cost today is one extra ID field; the cost of retrofitting after vassalage/fiefs/recruitment all read `realm.owner` directly is a cross-cutting rewrite.

### Decision #3 — Combat resolution behind a single pluggable function, not inlined into the territory-expansion code (LOW-MEDIUM risk if deferred)

Both the abstract front-based resolution (slice 1) and the eventual hybrid tactical sub-map (much later layer) need to answer the same question — "given these two opposing forces and this terrain, what's the outcome?" — just at different fidelity. If slice 1 inlines troop-count-vs-border-length math directly into the tile-expansion loop, bolting on a tactical sub-map later means finding and extracting that logic out of code it's now entangled with.

**Recommendation:** write `resolveCombat(attacker, defender, terrain, tickBudget) -> outcome` as a standalone function/module from day one, called by the expansion loop but not merged into it. Trivial now, saves a refactor later.

### Decision #4 — Isolate the slice-1 economy behind a module boundary, because it will be *replaced*, not extended (LOW risk, cheap insurance)

The slice-1 single-gold economy and the eventual Foxhole-style multi-resource streaming logistics are different models of the same concern, not two tiers of the same system. Keeping all economy logic (income calculation, population growth, trade bonus) behind one module boundary — called by AI/UI but not scattered through them — means the eventual swap touches one module's internals, not every caller.

## MVP Definition

### Launch With (Slice 1 — v1 of the browser sandbox)

- [ ] Square/hex tile grid, generated or imported at small scale — the board itself
- [ ] Ownership computed via trivial single-source influence function (Decision #1) — looks like flood-fill, architected like the real thing
- [ ] 1 player realm + 2-4 AI realms with distinct colors
- [ ] Territory expansion by committing troops against adjacent neutral/enemy tiles
- [ ] Abstract front-based combat resolution behind a pluggable function (Decision #3) — troop count × border length × terrain modifier
- [ ] Single abstract gold currency, isolated behind a module boundary (Decision #4), accruing from territory
- [ ] Auto-growing population (no villager micro)
- [ ] Realm/ruler entity split even if ruler is a stub (Decision #2)
- [ ] AI opponents using a greedy-but-risk-aware border-scoring heuristic
- [ ] Tick loop driving economy + AI decisions + combat simultaneously
- [ ] Minimal UI: map, realm info panel, attack/troop-commit control
- [ ] A session end condition (dominance threshold or elimination)

### Add After Validation (Slice 1.x — still within slice 1, once the core loop proves fun)

- [ ] Cities/settlements as population-cap anchors (Crownage 0.4.0-validated insight — pull forward if time allows, defer only under real time pressure)
- [ ] Terrain modifiers on attack speed/defense
- [ ] AI "attitude" shifting with sustained non-aggression/trade
- [ ] Automatic trade-income bonus between own cities (explicitly the "fake" logistics stand-in, expected to be replaced wholesale by slice 3/4)

### Future Consideration (Already-designed deeper layers — slice 2 onward)

- [ ] **Slice 2:** Fief construction (AoE grid placement) + vassalage/feudal contracts (political layer, needs Decision #2's ruler entities) — these two can likely proceed in parallel since fief construction is a tile/building concern and vassalage is a relationship/diplomacy concern
- [ ] **Slice 3:** Recruitment & veteran progression (needs slice 2's fiefs/barracks) + heraldry (needs slice 2's ruler/rank concepts) + multi-resource production groundwork (prep for logistics)
- [ ] **Slice 4:** Streaming logistics economy (Foxhole-style, replaces the slice-1 gold model — defer until fiefs + production exist)
- [ ] **Slice 5:** Priority matrix (RimWorld-style, needs individual NPC worker entities inside fiefs — a bigger population-model change than anything before it)
- [ ] **Slice 6+:** Asymmetric PK/CK mortality + low-fantasy ritual magic (both need character entities with life-pools/corruption stats — natural pairing with each other) + hybrid tactical sub-map combat (slots beside the pluggable CombatResolver from Decision #3)
- [ ] **Not a candidate for this milestone at all:** Home Anchoring, asymmetric non-lord player roles (adventurer/artisan/soldier-of-the-line), DM/GM mode — all three presuppose real persistent multiplayer, which this milestone explicitly descopes ("single browser tab, one human player vs AI")

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Tile grid + computed ownership (Decision #1) | HIGH | LOW-MEDIUM | P1 |
| Territory expansion + abstract combat | HIGH | MEDIUM | P1 |
| AI opponents (greedy+risk-aware) | HIGH | MEDIUM | P1 |
| Single gold economy, module-isolated | HIGH | LOW | P1 |
| Auto population growth | MEDIUM | LOW | P1 |
| Realm/ruler entity split (Decision #2) | LOW now / HIGH later | LOW | P1 (cheap insurance) |
| Cities as population anchors | MEDIUM-HIGH | MEDIUM | P2 |
| Terrain modifiers | MEDIUM | LOW-MEDIUM | P2 |
| AI attitude shifts | LOW-MEDIUM | LOW-MEDIUM | P2 |
| Auto-trade income bonus | LOW-MEDIUM | LOW | P2 |
| Fief construction (slice 2) | HIGH (unlocks everything after) | HIGH | P3 |
| Vassalage/contracts (slice 2/3) | HIGH | MEDIUM-HIGH | P3 |
| Recruitment/veterancy (slice 3) | MEDIUM-HIGH | MEDIUM | P3 |
| Heraldry (slice 3) | LOW-MEDIUM (cosmetic) | LOW | P3 |
| Streaming logistics (slice 4) | HIGH (core pillar) | HIGH | P3 |
| Priority matrix (slice 5) | MEDIUM-HIGH | HIGH | P3 |
| PK/CK mortality + magic (slice 6+) | MEDIUM-HIGH | HIGH | P3 |
| Hybrid tactical sub-map (slice 6+) | HIGH (eventually) | VERY HIGH | P3 |
| Home Anchoring / asymmetric roles / DM mode | HIGH (long-term vision) | VERY HIGH + needs multiplayer | Not this milestone |

**Priority key:**
- P1: Must have for slice 1 to be a real, testable game
- P2: Should have in slice 1 if time allows — each is independently validated by the Crownage/OpenFront study
- P3: Already-designed deeper layer — sequenced for a later slice, not slice 1

## Competitor Feature Analysis

| Feature | Crownage (already studied) | OpenFront.io | The Marches slice-1 approach |
|---------|------------------------------|---------------|-------------------------------|
| Currency | Single gold | Gold from territory + port trade | Single gold, module-isolated so it can be fully replaced by slice 4 logistics |
| Territory ownership | Discrete per-tile/province, border-attack | Discrete per-tile, border-length-based attack speed | Computed via trivial single-source influence function — *looks* the same, architected for the real influence-map system |
| Combat | Broad-attack vs directed-offensive abstraction, no unit micro | Troop count × border length × terrain modifier | Same abstraction, behind a pluggable resolver function for future tactical sub-map |
| Population | Grows on its own; 0.4.0 made city-founding matter for population support | Cities give +pop cap | Auto-growth now; cities-as-anchors pulled forward as a slice-1 differentiator given both references independently validate it |
| AI diplomacy | Hostile/neutral/friendly shifts from sustained trade; roadmap hints at vassalization/coalition/alliance | Alliances cover a single shared border, not the whole map | Slice-1 differentiator: simple attitude scalar nudged by turns-without-conflict; real vassalage is an already-designed slice 2/3 layer |
| Logistics | Fully-automatic caravan trade (abstracted) | Trade ships at ports (abstracted) | Slice-1 differentiator: simple auto-trade bonus between own cities, explicitly a stand-in slated for full replacement by Foxhole-style logistics in slice 4 |

## Sources

- Milestone context (already settled per orchestrator brief): Crownage.io study — single gold currency, automatic caravan trade, broad-attack-vs-directed-offensive combat abstraction, population-grows-on-its-own, 0.4.0 balance change making city-founding matter, AI attitude shifts from sustained trade, roadmap hints at vassalization/coalition/alliance/trade-agreement diplomacy. Treated as settled design direction, not re-verified here.
- [OpenFront.io gameplay/strategy guides via search aggregation](https://www.mintlify.com/openfrontio/OpenFrontIO/guides/gameplay) — gold from territory + trade ships, attack speed = troops × border length, terrain modifiers (mountains: 25% slower, +30% attacker casualties), defense posts, alliances cover single borders, cities give +pop cap. MEDIUM confidence — aggregated across multiple third-party guides that partly disagree on exact numbers; directionally consistent, not Context7/official-doc verified.
- [OpenFrontIO GitHub repository](https://github.com/openfrontio/OpenFrontIO) — confirms deterministic engine architecture (`packages/engine`, `engine-api`, `engine-lib`) and project structure; did not surface internal ownership/combat algorithm detail from the README alone.
- Conquest.io / FrontWars (`.io` territory-conquest genre, found via search aggregation at crazygames.com and spacewavesgame.io) — confirms border-adjacent attack model and land-control win thresholds (50-80%) as a cross-game genre pattern, not Crownage/OpenFront-specific.
- Halite bot post-mortems and community AI design discussion ([Halite postmortem gitbook](https://shummie.gitbooks.io/halite-postmortem/content/final_bot_structure_overview.html), [latenode community thread](https://community.latenode.com/t/algorithm-to-identify-optimal-capture-zones-in-2d-territory-grid-for-computer-player/31735)) — LOW-MEDIUM confidence, adjacent-genre (not territory-strategy-specific) but corroborates a consistent "value/cost scoring + risk-aversion + border-tile-biased movement" pattern for simple grid-territory bot AI across independent sources.
- `C:\Users\felix\Documents\The Marches\Planning\design.md` (sections 2-10) — source of the already-designed deeper systems (vassalage §10, fief construction/logistics/recruitment §2, priority matrix §3, asymmetric roles §4, Home Anchoring §5, heraldry/mortality §6, magic §7, hybrid combat §8, influence-map borders §10). Treated as settled design direction; not re-litigated, only used to assess slice sequencing and architecture dependencies.
- `C:\Users\felix\Documents\The Marches\.planning\PROJECT.md` — current milestone scope, "Paused (v1.0 architecture)" requirements list, constraints override for v2.0.

---
*Feature research for: browser-based tile-grid territorial strategy (The Marches v2.0 Browser Sandbox slice 1)*
*Researched: 2026-11-29*
