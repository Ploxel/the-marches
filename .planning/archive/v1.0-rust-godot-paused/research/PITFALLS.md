# Pitfalls Research: The Marches

**Domain:** Massive-scale persistent feudal MMO simulator (Rust ECS distributed cluster, deterministic lockstep, Home Anchoring async play, top-down 2D)
**Researched:** 2026-05-27
**Confidence:** HIGH (architectural pitfalls verified against documented post-mortems and engine internals); MEDIUM (domain-specific game-design pitfalls cited from comparable shipped/failed titles); LOW where specifically flagged

---

## How To Read This File

Each pitfall is tagged with:

- **Severity:** CATASTROPHIC (project-killer) / MAJOR (months of rework) / NOTABLE (painful but recoverable)
- **Likelihood:** HIGH / MEDIUM / LOW (given current design choices)
- **Phase:** Maps to the 6-phase roadmap in the design doc: 1 (ECS Core), 2 (Net), 3 (Tactical), 4 (Territorial), 5 (Contracts/DM), 6 (Massification)

The first section ranks the top 5 project-killers. The rest are organized by domain.

---

## TOP 5 PROJECT-KILLERS (read these even if you read nothing else)

1. **Scope creep before vertical slice ships** (CATASTROPHIC / HIGH) — Chronicles of Elyria pattern. See Pitfall #1.
2. **Float / system-order determinism drift in lockstep network** (CATASTROPHIC / HIGH) — kills the entire networking model. See Pitfall #11.
3. **Authority-transfer ghost entities at Voronoi seams** (CATASTROPHIC / MEDIUM) — duplicated or lost entities under load. See Pitfall #13.
4. **Logistics burnout & alpha-clan dominance** (MAJOR / HIGH) — Foxhole-strike pattern empties the server. See Pitfall #17.
5. **Persistent-loss tragedy fatigue + Home Anchor exploit surfaces collide** (MAJOR / HIGH) — players either quit on first big loss or never have meaningful loss. See Pitfalls #19 and #22.

---

## Critical Pitfalls

### Pitfall 1: "Chronicles of Elyria Trajectory" — Scope Creep Before Vertical Slice

**Severity:** CATASTROPHIC | **Likelihood:** HIGH | **Phase:** 1 (prevention is gate-by-gate)

**What goes wrong:**
The design doc enumerates ~40 distinct systems (ECS core, ECW workers, Voronoi load balancer, Azgaar import, lockstep network, Home Anchoring, DM mode, Soul Corruption magic, hybrid combat, influence maps, vassalage contracts, dynastic CK, RimWorld priority matrix, organic recruitment, veteran progression, asymmetric mortality, shader heraldry, normal-map lighting, weather VFX, Markovian name generator, ...). Solo dev tries to build them all in parallel, ships nothing, runs out of motivation/funds after 1-3 years. Soulbound Studios raised $8M and 4 years before collapsing — the Marches has roughly $0 and one developer. The asymmetry is brutal.

**Why it happens:**
Each system in the design doc is genuinely interesting and reinforces the others. Cutting any one of them feels like betraying the vision. Worse, ECS architecture invites "just add a component" — every new feature looks cheap at the component layer until it has to integrate with the network, persistence, and client layers.

**How to avoid:**
- **Hard gate Phase 1 on a single measurable benchmark:** "1 million inert SoA entities ticking at 60Hz on dev hardware, deterministically, loaded from the Eryndor JSON, with a viewable 2D token client connected by lockstep network." No gameplay verbs. No combat. No magic. No politics. Until this works, *nothing else exists*.
- **Vertical-slice rule:** before adding system N+1, you must be able to demo system N end-to-end (server tick → network → client render → user input → server tick).
- **Out-of-Scope Charter:** PROJECT.md already has this section — guard it ruthlessly. Every new "what if we also..." idea goes there, not into Active.
- **No combat magic, no 3D, no voice chat, no mobile, no PvP for offline players** — these are already documented constraints; enforce them.
- **Pre-commit a kill criterion:** if Phase 1 benchmark is not met within N months on chosen hardware, the project pivots to a *single-server 1000-entity* design instead of millions. Decide N up front (suggest 6 months elapsed work or 200 dev-hours).

**Warning signs:**
- You have written design documents for systems in Phase 4-6 before Phase 1 benchmark passes.
- You start "exploring" a sister system because the current one is hard ("let me prototype the magic system while I think about the ECS").
- You have built a client UI for vassalage contracts before you have built network sync for a single token.
- The compile-time of the server crate grows >2 minutes — feature surface is too wide.

**Phase to address:** Phase 1 entirely. Phase 1's exit criterion *is* "scope creep was successfully resisted."

**Real-world examples:**
- **Chronicles of Elyria** — $8M raised, 4 years, then collapsed; dev now working solo unpaid. Promised aging, permadeath, dynasties, full destruction — never showed gameplay. ([MMORPG.com](https://www.mmorpg.com/editorials/kickstarted-and-abandoned-the-chronicles-of-elyria-recipe-for-disaster-opinion-2000134261))
- **Star Citizen** — $601M+ raised since 2012, still not released. Promises from 2012 unfulfilled. ([Old Timers Guild](https://forums.oldtimersguild.com/t/regarding-scope-creep/32490))
- **Dual Universe** — shipped, but design forces players into industrial work before the fun, small population, ended up pivoting to private servers at $35. ([Massively Overpowered](https://massivelyop.com/2024/07/29/dual-universe-unveils-a-standalone-version-that-lets-players-host-their-own-fully-customized-private-servers/))
- **Camelot Unchained** — funded 2013, still not launched. Long communication freezes. ([mein-mmo](https://mein-mmo.de/en/camelot-unchained/))

---

### Pitfall 2: "Massive" Defined As Aspiration Not Spec

**Severity:** CATASTROPHIC | **Likelihood:** HIGH | **Phase:** 1

**What goes wrong:**
"Millions of active entities" is repeated as a constraint but never quantified into a measurable benchmark: How many fully-simulated NPCs? How many AI-active? How many idle? How many simultaneous human players? At what tick rate? On what hardware? With what fidelity? Without numbers, the architecture is over-designed for fantasy load and under-designed for real load — and you can never declare any phase "done."

**Why it happens:**
"Millions" is an emotionally satisfying target that justifies aggressive ECS / ECW / Voronoi architecture. Specifying it would force the question "do we actually need that many?" which is uncomfortable.

**How to avoid:**
Define a stratified entity model BEFORE writing any worker code:
- **Hot-active entities** (full tick at 30-60Hz, all systems run): target N (e.g., 50k — armies in active combat, online players, garrisons in contested zones)
- **Warm-AI entities** (tick at 1-5Hz, simplified AI only): target M (e.g., 500k — offline player NPCs, peasant villagers, idle garrisons)
- **Cold-persisted entities** (DB row, ticked on demand or by cron): target K (e.g., several million — dead character archives, item entries, geographical metadata)

"Millions of active entities" probably means "millions of *persisted* entities, of which tens of thousands are simultaneously hot." That's a 100x easier engineering problem than what the literal reading implies. Write that down in PROJECT.md.

**Warning signs:** Architecture meetings discuss "how to scale the tick loop to a million hot entities" when the actual gameplay only needs thousands.

**Phase to address:** Phase 1 — define the stratification before designing the worker topology.

---

### Pitfall 3: Bevy ECS Archetype Migration Storm

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 1

**What goes wrong:**
Bevy (and most archetype-based ECS) physically moves an entity's component data to a new archetype every time you add/remove a component. The cost includes touching every column in both archetypes and updating EntityMeta for any entity in the old archetype that gets re-densified. Per the Bevy docs: "the cost quickly snowballs"; the engine "is not optimized for use in worlds with a very large number of archetypes"; empty archetypes are never cleaned up until world drop. If your gameplay frequently adds/removes components per-entity per-tick (status effects, ephemeral combat flags, "currently casting" markers, "is_offline" toggles), you can spend more time migrating archetypes than running game logic.

**Why it happens:**
ECS evangelism teaches "add a component" as the cheap default. Hot-add patterns ("`InCombat`", "`Casting`", "`StunnedFor(Duration)`", "`HomeAnchored`", "`OfflineMercantile`") are intuitive but trigger migration storms when toggled every tick on thousands of entities.

**How to avoid:**
- Prefer **sparse components** (in Bevy: `#[component(storage = "SparseSet")]`) for components that toggle frequently. Sparse storage avoids archetype migration for the toggle.
- Prefer **field-level flags inside a stable component** (`combat.is_active: bool`) over adding/removing an `InCombat` marker component.
- Reserve archetype design for genuinely structural distinctions: "Player vs NPC", "HasInventory vs not", "InTactical vs InMacro" — things that change rarely.
- Budget archetypes: keep total archetype count to low hundreds, not thousands. Each unique combination of components creates an archetype.
- Profile with `archetype_count` over time during stress tests.

**Warning signs:**
- Tick time grows over the course of a play session even without entity count growing — archetype churn.
- `Archetypes::len()` climbs into the thousands.
- Performance regresses when you add a single new marker component.

**Phase to address:** Phase 1 — establish archetype hygiene before adding gameplay systems. Phase 3 (tactical) will stress this the hardest.

**Source:** [Bevy archetype docs / Tainted Coders](https://taintedcoders.com/bevy/archetypes); GitHub issue [#17564](https://github.com/bevyengine/bevy/issues/17564) on archetype removal; [#4820](https://github.com/bevyengine/bevy/issues/4820) on ECS ID shrinking.

**Note (HIGH confidence):** The design doc says "Rust + SoA ECS" but doesn't commit to Bevy specifically. If using `hecs`, `legion`, or a hand-rolled SoA layout, the failure mode changes shape but the principle (don't churn structural identity per-tick) remains.

---

### Pitfall 4: Float Determinism Drift Kills Lockstep

**Severity:** CATASTROPHIC | **Likelihood:** HIGH | **Phase:** 2

**What goes wrong:**
The design mandates "deterministic lockstep, no float drift in critical paths." This is one of the hardest constraints in all of game networking. IEEE-754 float operations are *not* bit-identical across CPUs, compilers, optimization levels, instruction sets (x86 SSE vs AVX, ARM NEON), or even libc transcendental implementations. Within seconds, two clients executing "the same" simulation diverge. Lockstep then either desyncs (clients see different worlds) or forces a hard-resync (which costs bandwidth and stutter — undermining the entire architectural choice).

**Why it happens:**
"Use Rust" creates the illusion of safety. The borrow checker prevents data races; it does *not* prevent floating-point non-determinism. `sin()`, `cos()`, `sqrt()`, division order, fused-multiply-add, `f32::powf` — all sources of cross-platform drift. Compiler `-ffast-math`-equivalent flags can rearrange operations.

**How to avoid:**
- **Fixed-point math (`I32F32` or `I64F64` from `fixed` crate)** in *every* simulation calculation that affects authoritative state. Positions, velocities, HP, modifier accumulators — all integer-backed.
- Use deterministic transcendentals (`cordic` crate, lookup tables, or your own polynomial approximations).
- Floats may exist in the *client-side rendering layer only* (interpolation between authoritative snapshots) — never feed float output back into authoritative state.
- Use `#![deny(clippy::float_arithmetic)]` on the simulation crate to mechanically enforce the boundary.
- Build deterministic-replay testing into CI: run the same input log twice on two architectures (x86 + ARM via Docker emulation) and assert byte-identical world hashes every N ticks.

**Warning signs:**
- Replay tests pass on dev machine, fail on CI runner with different CPU.
- Floats anywhere in simulation `tick()` functions.
- Use of `rand::thread_rng()` — should be `SmallRng::seed_from_u64(tick_seed)` everywhere.
- HashMap iteration in simulation code (see Pitfall #5).

**Phase to address:** Phase 1 must establish fixed-point types and ban floats in simulation. Phase 2 must add desync-detection (world-state hash comparison every K ticks).

**Source:** [Gaffer On Games — Deterministic Lockstep](https://gafferongames.com/post/deterministic_lockstep/); [Bugnet — Multiplayer Desync](https://bugnet.io/blog/how-to-debug-multiplayer-desync-issues-in-games); [DaydreamSoft — Deterministic Simulation](https://www.daydreamsoft.com/blog/deterministic-simulation-for-lockstep-multiplayer-engines).

**Honest caveat:** [Mas Bandwidth](https://mas-bandwidth.com/choosing-the-right-network-model-for-your-multiplayer-game/) notes that **deterministic lockstep is rarely used for MMOs** because open-world streaming is hard to make deterministic. Most MMOs use authoritative-server + state replication. The Marches' lockstep choice is unusual and ambitious — if it cannot be made to hold, the architecture *must* fall back to authoritative-server snapshot replication, which has serious bandwidth implications at the design's scale claims. This should be a Phase 1 / Phase 2 risk gate.

---

### Pitfall 5: HashMap Iteration Order Determinism Trap

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 1-2

**What goes wrong:**
Rust's `HashMap` uses random seeds per-process by default. Iterating `HashMap` in simulation code produces different orderings on different machines → different update orders → different float/integer accumulations → drift. ECS query iteration order can have similar issues if not explicitly stable.

**Why it happens:**
`HashMap` is the natural data structure for "look up entity by ID" or "look up component by key." Devs reach for it without realizing iteration is non-deterministic.

**How to avoid:**
- Ban `HashMap` from simulation crates (`#[deny(...)]` via clippy or a custom lint). Use `BTreeMap`, `IndexMap`, or seeded `HashMap`s (`HashMap::with_hasher(FixedSeedHasher)`).
- All ECS queries that mutate state must iterate in stable entity-ID order, not archetype-storage order.
- All system execution order must be explicitly declared, not "whatever the scheduler picks." Use Bevy's `.before()`/`.after()`/`SystemSet` machinery or hand-rolled stage ordering.

**Warning signs:**
- Replay diverges only when entity count is large (small N happens to iterate in the same order by luck).
- Use of `for (k, v) in some_hashmap` inside `tick()` functions.
- Parallel system execution (rayon, bevy parallel scheduler) without explicit reduction order.

**Phase to address:** Phase 1 sets the rules; Phase 2 validates with replay tests.

---

### Pitfall 6: System-Order Parallelism Breaks Lockstep

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 1-2

**What goes wrong:**
The design touts "Rust's borrow checker enables parallel systems without locks." True — *but* if two systems both write to the same component (e.g., `Health`), the order they run in matters for determinism. Bevy's default scheduler picks an order that satisfies borrow constraints but is not always stable across runs/machines (e.g., when CPU core count differs).

**Why it happens:**
The Rust ECS sales pitch ("free parallelism") encourages devs to skip explicit ordering, then "it works on my 16-core machine" but desyncs on a 4-core server.

**How to avoid:**
- Declare explicit `SystemSet` order for *every* system that writes to authoritative state. No implicit ordering.
- For systems that read+write the same component, serialize them deterministically and document why.
- Test on multiple core counts in CI (single-threaded run vs multi-threaded run must produce identical world hashes).

**Warning signs:**
- Tests pass with `--test-threads=1` but fail with `--test-threads=4`.
- New developer adds a system without specifying `.after()`/`.before()`.

**Phase to address:** Phase 1 establishes the discipline; Phase 2 catches violations.

---

### Pitfall 7: ECW Worker Authority Transfer Race — "Ghost Entities" & "Black Hole Entities"

**Severity:** CATASTROPHIC | **Likelihood:** MEDIUM | **Phase:** 6 (but design from Phase 1)

**What goes wrong:**
When an entity crosses from worker A's Voronoi cell to worker B's, the authority handoff is a distributed-systems problem with three classic failure modes:
- **Ghost entity (duplication):** A finishes its tick believing it still owns the entity; B starts ticking it too. Both apply combat damage; entity gets killed twice; rewards duplicated; clients see two tokens.
- **Black hole entity (loss):** A hands off and stops ticking; B's "I now own this" message is dropped; the entity becomes inert (or worse, garbage-collected) until detected. Players see an army frozen on the border.
- **Inconsistent component state:** A had a pending damage event in its queue when handoff happened; B doesn't receive it; entity's HP rolls back.

Failures are silent under load — they only manifest at faction-border combat where Voronoi cells are densest and handoffs most frequent.

**Why it happens:**
"Seamless zoning" / "dynamic Voronoi" is described aspirationally in the design doc as if it solves the problem. It actually *creates* the problem: every entity at a cell boundary is a candidate for race conditions.

**How to avoid:**
- **Two-phase commit handoff:** A marks entity "frozen, awaiting B's ack"; B acks "yes I own it"; A deletes its copy. If B never acks, A retains and retries.
- **Generation tokens on entity IDs:** every handoff increments a generation counter. Stale messages reference old generations and are dropped.
- **Authority gossip:** every K ticks, workers broadcast "I own entities X..Y"; cross-checks detect duplicates and losses.
- **Hysteresis on Voronoi cell membership:** entity must be N units inside B's cell before handoff fires, preventing thrashing across cell boundary (which would cause repeated handoff races).
- **Replay determinism extends to authority transfer:** the handoff protocol must be part of the deterministic log.

**Warning signs:**
- Entity count diverges from `Σ(entities per worker)` over time.
- Duplicated combat log entries.
- "Frozen NPC" reports at faction borders.
- Tick-time spikes correlated with Voronoi rebalance events.

**Phase to address:** Designed in Phase 1 (entity-ID generation token), built skeletally in Phase 2 (single-worker is trivially safe), validated in Phase 6 (multi-worker stress). DO NOT defer the entity-ID generation system to Phase 6 — retrofitting it is brutal.

**Source:** [USPTO patent — Shadow agent projection](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10554498) (broadcast-projection alternative to full transfer); [Parallel and Distributed Simulation — arxiv 1105.0381](https://arxiv.org/pdf/1105.0381) on logical processes.

---

### Pitfall 8: Voronoi Edge-Overload Re-emerges Despite Dynamic Balancing

**Severity:** MAJOR | **Likelihood:** MEDIUM | **Phase:** 6

**What goes wrong:**
The architecture's *whole reason for adopting Voronoi over static zones* is to avoid edge-overload at faction borders. But Voronoi rebalancing has its own failure mode: when a major battle erupts at a chokepoint, the load-balancer aggressively shrinks the cell to redistribute load — which causes every entity in that cell to handoff to a neighboring worker — which causes a handoff storm — which spikes the very cell you were trying to relieve. Anti-thrashing logic (don't rebalance if recently rebalanced) prevents the cascade but means the original overload persists.

**Why it happens:**
Adaptive load balancing is a control system; under aggressive disturbance (a major siege concentrates 5000 entities in 100m²), control systems oscillate.

**How to avoid:**
- **Rate-limit Voronoi cell mutations:** at most one resize per cell per N seconds.
- **Cap per-worker entity count:** if a cell hits cap, *shed* low-priority entities (idle NPCs, decorative animals) before splitting.
- **Pre-allocate "siege workers":** dedicated standby workers that pick up overflow rather than dynamic split.
- **Bandwidth bounding:** clients in the siege get fewer authoritative updates per second; client-side prediction fills the gap.
- **Distance-based fidelity decay:** non-combatant entities far from the siege epicenter drop to 1Hz tick.

**Warning signs:**
- Tick rate of one worker drops below target during community events.
- Voronoi rebalance count spikes during sieges.
- Player reports of "rubber-banding" or "freeze" at large battles.

**Phase to address:** Phase 6, but the cap/shed logic must be designed in Phase 3 when tactical scale stress is first measurable.

---

### Pitfall 9: Persistence "Lost Updates" During Hot-Cold Sync

**Severity:** MAJOR | **Likelihood:** MEDIUM | **Phase:** 1 (foundation), 6 (stress)

**What goes wrong:**
Redis holds hot state, PostgreSQL holds cold. When does Redis flush to Postgres? Three failure shapes:
- **Crash before flush:** worker crashes, Redis hasn't flushed last 30s of state to Postgres → 30s of gameplay lost. Player completes a quest, kills a knight, gains heraldry — none of it persists.
- **Concurrent writer skew:** worker A flushes entity E based on its in-memory state; worker B (which now owns E after authority transfer) flushes a *different* state for E. Last-write-wins clobbers correct state.
- **Cache-stale reads:** offline player's data is in Postgres only. Worker boots, reads from Postgres, but Redis has a newer version from a different worker that hasn't flushed.

**Why it happens:**
"Hot/cold split" is described as architecturally elegant. The actual transactional protocol between them is not specified.

**How to avoid:**
- **Write-through, not write-back:** on critical events (knighthood, CK, gold transactions, contract creation), write to Postgres synchronously *before* updating Redis. Tick-rate state (positions, HP) stays Redis-only with periodic snapshot.
- **Event sourcing for high-stakes state:** append-only event log in Postgres (or Kafka), Redis is just a materialized view. Crash recovery replays events.
- **Single-writer per entity:** the worker owning an entity is the only writer for its persisted state. Authority transfer (Pitfall #7) includes a Postgres flush in the handoff protocol.
- **Schema versioning:** every persisted row has a generation/version. Conditional writes (`UPDATE ... WHERE version = expected`) detect skew.
- **Backup discipline:** WAL-shipping or pgBackRest, restored-from-backup tested monthly, not just configured.

**Warning signs:**
- Player report: "I logged in and my gold went down."
- Postgres row count doesn't grow when entities are created in Redis.
- Workers crash and the world "rewinds."

**Phase to address:** Phase 1 establishes the protocol; Phase 5 (contracts) stresses it (knighthood, contract negotiation are high-stakes); Phase 6 validates under load.

**Source:** [OneUptime — Syncing Redis and PostgreSQL](https://oneuptime.com/blog/post/2026-01-21-sync-data-redis-postgresql/view); [Hoop.dev — PostgreSQL Redis patterns](https://hoop.dev/blog/what-postgresql-redis-actually-does-and-when-to-use-it). Both note: "the moment you split operations across two systems, you lose strict consistency unless you implement 2PC or saga patterns."

---

### Pitfall 10: Distributed Lock Starvation / Deadlock

**Severity:** MAJOR | **Likelihood:** MEDIUM | **Phase:** 6

**What goes wrong:**
The design specifies "distributed blob storage with locks." Distributed locks (Redlock-style, or Postgres `pg_advisory_lock`) have classic failure modes:
- **Deadlock:** worker A holds lock on entity X, wants lock on Y; worker B holds Y, wants X. Both wait forever.
- **Starvation:** an entity in a high-traffic location (a capital city's market) is locked so frequently that no individual transaction can ever acquire it under contention.
- **Split-brain:** network partition; worker A thinks it holds the lock, worker B thinks it has expired and re-acquires; both write.
- **Clock skew:** lock TTL relies on clocks; if worker clocks drift, locks expire prematurely or persist after worker death.

**Why it happens:**
"Locks" is one word in the design doc but is the entirety of distributed-systems consistency.

**How to avoid:**
- **Order all lock acquisitions consistently** (always lock entities by ascending ID) — prevents A-locks-X-wants-Y / B-locks-Y-wants-X cycles.
- **Lock-free where possible:** prefer optimistic concurrency (CAS on version) over pessimistic locks.
- **Fencing tokens:** every lock issues a monotonically increasing token; writes include the token; storage rejects writes with stale tokens. Prevents split-brain double-writes.
- **NTP everywhere + tolerance margin:** lock TTL >> max expected clock skew + GC pause.
- **Watchdog timeouts:** acquired locks have application-level deadlines; if exceeded, abort + alert.

**Warning signs:**
- Periodic "transaction stuck" log entries.
- Mean time to acquire lock grows with player count.
- Diverging entity state across workers (split-brain).

**Phase to address:** Phase 6 explicitly. Use single-writer-per-entity discipline (Pitfall #9) to minimize lock surface.

---

## Game Design Pitfalls

### Pitfall 11: Foxhole Logistics Burnout / Strike

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 4-6

**What goes wrong:**
Foxhole players literally went on strike in 2022. Logistics is the unglamorous backbone — drive a truck, refill a stockpile, get team-killed by alpha-clan members hoarding resource nodes. Burnout is "extremely high." Frontline soldiers fight with pistols because nobody is making rifles. The Marches inherits this exact problem: "real streaming logistics economy" + "physical carts to move resources" = identical labor demand. Logistics players become an exploited underclass that quits, taking the entire war effort with them.

**Why it happens:**
Logistics work is necessary for the simulation to feel real (instant resource conversion = cheap-feeling MMO), but is intrinsically boring/repetitive in a way that combat isn't.

**How to avoid:**
- **NPC peasants do default logistics** (already in the design via the RimWorld priority matrix) — humans only do logistics when they choose to, for higher-value/specialized cargo.
- **Logistics is a *career*, not a chore:** Artisans/Traders role (already in design) makes the trader the *protagonist* of their own game loop. Reward systems must make a successful caravan run feel like a victory, not janitorial work.
- **Caravans need defenders:** logistics players hire combat players for escort, creating gameplay interaction. Don't let logistics be solo.
- **Anti-hoarding mechanics:** resource nodes can't be "owned" — they can be guarded, but a strong faction's continuous presence at every node is impossible. Caps on per-player extraction rates. Anti-team-kill enforcement at resource nodes.
- **No "logistics is mandatory for war effort":** the war can proceed with NPC supply at reduced efficiency. Player logistics is an *amplifier*, not a *bottleneck*.

**Warning signs:**
- Player surveys show "logistics players" reporting low satisfaction.
- Player count in logistics roles trends to zero in beta.
- "Frontline pistol fights" reports.

**Phase to address:** Phase 4 (economy emerges); Phase 5 (contracts can offset logistics burden via mercenary hire); Phase 6 (anti-hoarding scales).

**Source:** [Kotaku — Foxhole Logistics Strike](https://kotaku.com/foxhole-players-are-striking-over-increased-stress-and-1848370043); [Steam discussion — Logistics isn't fun](https://steamcommunity.com/app/505460/discussions/0/3164335241626298436/).

---

### Pitfall 12: Alpha-Clan Dominance Replicates EVE Nullsec Stagnation

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 4-6

**What goes wrong:**
EVE Online's nullsec is owned by a "clone army of ideologically-distinct but functionally-similar alliances." Newcomers can't break in: established powers won't allow security risks, and individual players can never compete with corporate logistics. The Marches' feudal model is *structurally* a coalition system — early successful coalitions snowball (more vassals → more levy → more conquest → more tax → more vassals).

**Why it happens:**
The vassalage system is rich in cooperative reward but lacks structural anti-monopoly. Influence-map territoriality compounds linearly with castle count, not sublinearly.

**How to avoid:**
- **Sublinear empire returns:** tyranny meter (already in design) penalizes large empires non-linearly. Beyond X vassals, every new contract increases internal stress proportionally.
- **Succession crisis as forced rotation:** CK / heir mechanics (already in design) periodically reset the political board. Ensure heir-acquires-throne moments are exploitable opportunities for new entrants.
- **DM intervention as kingmaker reset:** elected DMs (already in design) can inject barbarian hordes targeting tyrannical empires. Already aligned with design — make sure it's genuinely powerful.
- **"Marches" buff for frontier provinces:** the namesake! Newcomers in border provinces get logistic/economic bonuses that established core provinces don't. Encourages expansion-edge play.
- **Defection cost asymmetry:** a vassal leaving a tyrannical empire takes their levy with them. Imperial collapse must be plausible in 3-6 months of in-game time.

**Warning signs:**
- 80%+ of map controlled by one empire at month 3 of any server.
- New-player retention drops below 20% at the 30-day mark.
- "Nothing to do" reports from non-elite players.

**Phase to address:** Phase 5 (contracts), Phase 6 (DM as anti-monopoly tool).

**Source:** [TAGN — EVE Null Sec Alliance Map 2007-2022](https://tagn.wordpress.com/2023/04/15/eve-online-the-null-sec-alliance-influence-map-2007-2022/); [EVE Online dev blog on emergent sovereignty](https://www.eveonline.com/news/view/sovereignty-emergence-is-neat).

---

### Pitfall 13: Mount & Blade Veteran Loss = Quit Trigger

**Severity:** MAJOR | **Likelihood:** MEDIUM | **Phase:** 3 (tactical)

**What goes wrong:**
In single-player Mount & Blade, losing a 50-stack of veterans to a poor tactical decision causes a player to reload the save. In an MMO, there is no save — the player either accepts the loss or quits. Bannerlord players still complain bitterly about "losing men for no apparent reason" via desertion, capacity overflow, siege-engine deaths. In a persistent world, every loss is permanent. The marginal player loses a veteran knight stack and never logs in again.

**Why it happens:**
The game design *needs* veteran loss to feel weighty (Mount & Blade-style progression) but persistence amplifies the sting beyond what single-player tolerates.

**How to avoid:**
- **Asymmetric mortality is already in design** — PK on troops with respawn + reduced veterancy beats full death. Use it.
- **Field hospital / triage:** post-battle, a percentage of "dead" troops are wounded; they recover at low cost or can be evacuated.
- **Replacement training pipeline:** losing a knight doesn't end the dynasty's knight tradition — there's a queue of trainees a few weeks behind.
- **Tactical retreat must be viable:** if the only way out of a losing battle is total annihilation, players will rage-quit. Allow withdrawal at proportional cost.
- **Forecast tools:** before committing veterans, show the player a *probabilistic* outcome ("78% chance you lose 20% of stack, 22% chance you lose 60%"). Surprise losses are quit-triggers; forecast losses are accepted strategy.

**Warning signs:**
- Player session length collapses immediately after a major battle.
- Confessional player surveys: "I quit because I lost my best unit."

**Phase to address:** Phase 3 (combat resolution), Phase 5 (vassalage gives shared loss-distribution — your lord helps replace your veterans).

**Source:** [Steam — How to stop losing troops](https://steamcommunity.com/app/261550/discussions/0/3824159062920563677/); [Steam — Losing troops without dying](https://steamcommunity.com/app/261550/discussions/0/4233889679076013545/).

---

### Pitfall 14: Home Anchor Becomes an Exploit Surface

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 2 (initial impl), 6 (exploit catalog)

**What goes wrong:**
"Invulnerability while offline" is a hard constraint for retention. But every invulnerability rule is an exploit. Examples:
- **Offline merchant market manipulation:** I set price floor at 1 gold, my buddy buys at 1, I'm invulnerable while the trade clears. Repeat for laundering.
- **Tactical retreat to anchor:** about to lose a battle? "Voluntarily disconnect." Avatar teleports home invulnerable. Reconnect 1 minute later.
- **Auto-mercenary farming:** Set offline character as mercenary; another account hires them for free; they accumulate renown by AFK following. Botting two accounts.
- **Anchor-as-fortress:** every player anchors in the same enemy capital; if anchor cells are invulnerable, the enemy capital is permanently full of invulnerable opposing tokens, blocking pathing or visibility.
- **Strategic-information laundering:** log in, scout enemy positions, log out before any consequence applies.

**Why it happens:**
The invulnerability rule is designed for anti-griefing (correctly), but doesn't carve out edge cases.

**How to avoid:**
- **Disconnect-to-anchor must take real time:** "Tránsito Sincrónico" is already in design — make this slow (e.g., 30 minutes of in-game travel). Can be interrupted by combat; can't disconnect while engaged.
- **Cooldown on anchor protection:** if just logged out, anchor protection is granted after a delay (e.g., 5 minutes). Logout to escape combat doesn't work.
- **Offline-merchant has price bounds:** can't sell below 30% of regional market median; can't buy above 200%. Detect outlier transactions algorithmically.
- **Mercenary auto-renown is capped:** offline mercs accrue at 25% rate; require human-controlled completion of contracts for full reward.
- **Anchor must be inside friendly influence:** can't anchor inside an enemy capital. Or: anchors in hostile influence don't grant full invulnerability — only "non-aggressive entity, cannot be attacked, *can* be evicted by the regional lord."
- **Information amnesia (already in design via NLR):** extend to "scout-and-log-off" pattern. Recently-disconnected players' last 30 minutes of intel cannot be shared in-game.

**Warning signs:**
- Player reports of suspect behavior patterns.
- Statistical outliers in market prices, mercenary contract completion rates.
- Heat-map of anchor locations clusters suspiciously in enemy capitals.

**Phase to address:** Phase 2 (initial Home Anchoring); Phase 6 (exploit hardening as live-service ops mature).

---

### Pitfall 15: CK3 Contracts UI Is Unusable / Nobody Negotiates

**Severity:** NOTABLE | **Likelihood:** MEDIUM | **Phase:** 5

**What goes wrong:**
Real CK3 has feudal contracts — most players never adjust them because the UI is buried, the tradeoffs aren't legible, and the default contract is "good enough." If The Marches' contracts are similarly unfriendly, the *entire political layer* (vassalage, levies, taxes, mint rights, council, religion protection) collapses into "click accept default" and the emergent politics never emerge.

**Why it happens:**
Contract negotiation is mechanically rich but UI/UX hostile. Multidimensional sliders, opaque consequences, no preview of "what does my vassal think of this?"

**How to avoid:**
- **Templates not sliders:** five canonical contract archetypes (Generous Lord / Standard Feudal / Iron Fist / Frontier March / Religious Subject). Custom contracts only for power users.
- **Preview consequence panel:** "If you sign this, vassal happiness will be X, levy size Y, tax income Z, tyranny ΔT, time-to-rebellion estimate ~6 months." Show probabilistic outcomes.
- **Hooks system actually used in UI:** if you have a hook on the vassal, the UI surfaces it: "Use hook to insert clause without tyranny cost." Make it feel powerful, not buried.
- **Visible relationship state:** every contract has a public reputation score. "Lord X has a reputation for fair contracts" (or tyrannical, or extractive).

**Warning signs:**
- Beta telemetry: <5% of contracts deviate from default template.
- Player surveys: "I don't understand what my contract does."

**Phase to address:** Phase 5 entirely. Spend disproportionate UX effort here — this is the *politics* of the political simulator.

---

### Pitfall 16: Tyranny Meter Feedback Loop Punishes Active Play

**Severity:** NOTABLE | **Likelihood:** MEDIUM | **Phase:** 5

**What goes wrong:**
"Tyranny meter increases when you exercise lordly authority" — but lordly authority *is* the gameplay loop. Players who play actively (issue orders, modify contracts, levy troops) accumulate tyranny faster than passive lords. Tyranny triggers rebellion. Active players get rebellions, passive players (who barely log in) don't. Reward inverts: best strategy is to do nothing.

**Why it happens:**
"Tyranny as cost of unilateral action" is a CK3 design pattern but in CK3 there's no real-time opportunity cost; in an MMO, players who don't play don't accumulate tyranny *or* progress.

**How to avoid:**
- **Tyranny decays with time:** active play that "spends" tyranny on legitimate purposes (council-approved, hook-justified, war-time emergency) earns the tyranny back over weeks.
- **Tyranny accumulates from *injustice*, not from action:** levying troops in wartime is fine; levying troops for nothing is tyrannical. Contextualize.
- **Vassal-perceived tyranny vs absolute:** each vassal has different sensitivity. A "Tolerant" vassal forgives more; a "Vengeful" one rebels at 30%. Players manage their court composition.
- **Compensating mechanics for active play:** Renown, council favor, dynastic prestige all grow with active play and offset tyranny.

**Warning signs:**
- Beta data: most rebellions target active players, not absent ones.
- Veteran-player exit interviews: "I can't play optimally."

**Phase to address:** Phase 5.

---

### Pitfall 17: Async Time-Zone "Raid Window" Imbalance

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 4-6

**What goes wrong:**
Single persistent server means players from all time zones share one world. North American prime time differs from European, which differs from Asian. Foxhole, EVE, etc. all hit this: one coalition's "off hours" is another's "prime time" — coordinated attacks during enemy off-hours are uncontested. Home Anchoring + offline NPC control mitigates but doesn't eliminate: a real player commanding 1000 troops will always outperform an AI doing the same.

**Why it happens:**
Async-friendly design is in the doc but isn't fully solved by AI defenders alone.

**How to avoid:**
- **Sieges have minimum duration (e.g., 24 hours real-time):** can't conquer during a single off-hours window. Defender has time to log in and respond.
- **Declaration-of-war windows:** wars declare 48 hours in advance with publicly visible target. Defender can recall vassals.
- **Time-shifted casus belli:** "war can only be prosecuted in this 6-hour window each day" — sets when the defender is expected to be on. Defender picks the window at war declaration.
- **AI-commander competence scales with stakes:** when a lord is offline, AI gets bonus tactical resolution stats vs. live combatants, mitigating absence handicap.
- **Cross-server federation deferred:** don't try to solve "one global server" — solve "regional servers federated for trade and DM coordination, segregated for combat." (LOW confidence: this might violate the "single persistent server" constraint — but if time-zone imbalance kills retention, the constraint may need revisiting.)

**Warning signs:**
- Combat outcomes correlate strongly with time-of-day.
- One regional player community dominates the server scoreboard.
- Player surveys: "I can't compete because I'm in [time zone]."

**Phase to address:** Phase 4-6. Surfaces only when there are real player populations.

---

### Pitfall 18: DM/GM Power Abuse / Mary Sue NPC

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 5

**What goes wrong:**
Elected DMs eventually abuse power: inject quests favoring their friends, spawn hordes targeting enemies of their alliance, create NPC characters that interact with the world in ways player characters can't. Tabletop RPG history is full of "DM Mary Sue" and "DM cabal" — same patterns appear in MUSH/MUD/Roblox-style elected-moderator systems. The "Destiny Points" cost limits frequency but doesn't prevent bias.

**Why it happens:**
Power corrupts; oversight is hard; the same person who is competent enough to be elected DM is also competent enough to abuse the role.

**How to avoid:**
- **DM actions are publicly logged:** every DM intervention has a permanent on-server record visible to all players. Sunlight.
- **DMs cannot affect their own dynasty / alliance:** hardcoded — DM tools refuse to inject quests/hordes within N regions of the DM's lord's holdings.
- **Recall vote with low quorum:** any time, 20% of affected players can trigger a recall vote.
- **Multi-DM checks:** big actions (continent-wide event, kingdom-targeted horde) require 2-of-3 DM signatures.
- **DM rotation:** terms expire; new elections regularly.
- **No DM-created NPC heroes:** DMs spawn challenges, not protagonists. Antagonist NPCs are templated (bandit king, barbarian warlord); they don't have unique narrative powers.

**Warning signs:**
- DM action logs show pattern bias (targets always faction X; rewards always go to faction Y).
- Recall votes initiated frequently.
- Forum complaints about "DM cabal."

**Phase to address:** Phase 5 (initial DM tools); ongoing live ops moderation.

---

### Pitfall 19: Magic Soul Corruption Cost Calibration Failure

**Severity:** NOTABLE | **Likelihood:** MEDIUM | **Phase:** 5-6

**What goes wrong:**
Two failure modes:
- **Too punishing:** corruption cost permanently reduces CON/CHA and life expectancy. If even one cast is costly, players never cast → magic is decorative not functional → an entire system was built that nobody uses.
- **Too cheap:** if rituals are spammable, every siege has weather manipulation, every battlefield has fog, magic becomes meta-required → "no magic" players are second-class.

**Why it happens:**
Cost-balancing across a population of 10,000 players with different risk tolerances and time horizons is hard to do analytically. Easy to ship a too-extreme value.

**How to avoid:**
- **Tunable from data file, not code:** corruption cost, life-expectancy reduction, and ritual material costs all live in a hot-reloadable balance file. Live-service tuning.
- **Telemetry from day 1 of magic feature:** % of magic-capable characters who cast at all; mean casts per character; correlation between casters and CK rate.
- **Specialist magic class viability:** there should be a niche where a player invests in being a court magician — short life, high impact. If that niche is empty, costs are too high.
- **Per-ritual cost asymmetry:** information rituals cheap (everyone casts), logistical/weather rituals medium (specialists), structural blessings expensive. Tier the cost.

**Warning signs:**
- 0% of players cast rituals after Phase 5 ships.
- 90%+ of sieges have magic intervention.

**Phase to address:** Phase 5 ship; Phase 6 live-tune.

---

### Pitfall 20: Combat Hybrid Macro-Micro Handoff Is Jarring

**Severity:** MAJOR | **Likelihood:** MEDIUM | **Phase:** 3

**What goes wrong:**
At macro zoom, two armies are tokens with stat sheets. At micro zoom, they're 500 individual tokens with positions, vectors, AI. The handoff "desfragmentación dinámica" is described aesthetically (dispersion animation) but functionally must reconcile:
- **Where exactly does each soldier start?** Macro position is single coordinate; micro requires 500 positions. Procedurally placing 500 troops creates "spawned in the wrong place" feel.
- **What if two armies engage simultaneously, both zoom levels active for different players?** Player A is in micro on this battle; Player B is in macro of the broader region. Server must drive both representations — and they must agree on outcomes.
- **AI quality at micro:** if the tactical sub-map AI is dumb ("soldiers stand in a line and walk forward"), the carefully-built veteran progression feels meaningless because nobody plays well.
- **Blind tactical allocation feels like coin-flip:** without forecast/preview, "you committed your attack while opponent committed defense → you lose" feels random. Players who can't see the prediction quit.

**Why it happens:**
Hybrid combat is genuinely hard — Total War handles it; few others. Bannerlord struggles with auto-resolve fairness vs manual-fight effort.

**How to avoid:**
- **Single-source-of-truth for outcomes:** macro and micro both feed into the same authoritative state. Micro view *is* the authoritative simulation; macro is a summary.
- **Procedural placement uses pre-battle deployment:** lord places units on a 6x4 grid before battle starts — those positions translate to tactical sub-map spawn. Removes "spawned wrong" feel.
- **AI quality matters:** the tactical sub-map AI must execute basic tactics (skirmish, flank, hold-the-line, retreat). Phase 3 success criterion includes "AI playing visibly competent tactics."
- **Blind allocation has rock-paper-scissors structure with forecasting:** Aggressive beats Defensive's main attack but loses to Flank; preview shows "your enemy is *probably* posturing aggressively." Probabilistic, not deterministic; informed, not random.

**Warning signs:**
- 500v500 stress test (Phase 3 explicit target) reveals jank: AI bunching, pathfinding stuck, framerate drop.
- Player feedback: "I don't know why I lost."

**Phase to address:** Phase 3 entirely — this *is* Phase 3.

---

### Pitfall 21: Influence-Map "Tower Spam at the Border" Optimal Play

**Severity:** NOTABLE | **Likelihood:** HIGH | **Phase:** 4

**What goes wrong:**
The influence formula is `I_d = I_0 × max(0, 1 - d/R)`. Optimal counter-play: place many cheap towers near the border to maximize integrated influence per gold. Map becomes a fence of border towers; interior of the kingdom is empty because influence is wasted there. Politics reduces to spreadsheet optimization, not narrative.

**Why it happens:**
Linear decay function rewards distribution; if towers are cheap, you build many. Same pattern in Civilization-style border citadels.

**How to avoid:**
- **Non-linear cost scaling:** Nth tower costs N² gold or requires unique resource. Caps the spam strategy.
- **Maintenance burden:** towers require garrison; garrison requires food; food requires logistics from interior. Empty interior breaks supply.
- **Influence requires connection to capital:** towers cut off from capital (no contiguous friendly territory between tower and capital) emit ½ influence. Encourages depth not perimeter.
- **Capture-not-destroy:** captured towers become enemy infrastructure, not rubble. Spamming towers near enemy = donating towers when overrun.

**Warning signs:**
- Map heat map: every faction's border is a uniform line of structures.
- Power-user guides on forums titled "Tower spam optimal placement."

**Phase to address:** Phase 4.

---

### Pitfall 22: Permanent Death (CK) Triggers Account Abandonment

**Severity:** MAJOR | **Likelihood:** MEDIUM | **Phase:** 5

**What goes wrong:**
The CK design uses a life-pool with status-multiplier decay. "A King who makes grave mistakes loses his crown after 4-5 defeats." Intent: forced dynastic rotation. Risk: the King's player *also* potentially abandons the account. Dynastic inheritance (heir takes over) mitigates only if the heir feels like a satisfying continuation, not a punishment.

**Why it happens:**
Permanent character death in RPGs is universally divisive. Some players (hardcore roleplayers) love it; others quit.

**How to avoid:**
- **Heir progression is genuine, not a downgrade:** "Soul Memory" inheriting % of skills and renown is in design — make this percentage high enough that the heir is a *step sideways*, not a step backward.
- **Heir has agency before parent dies:** heir is a playable character before inheritance, has their own narrative, develops relationships. CK is "promotion" of an established character.
- **CK has narrative weight:** trigger should be storyworthy (gloried death in defense; assassination after long intrigue) not arbitrary (random battle, 4th defeat).
- **Opt-in hardcore mode:** maybe a softer CK is the default; "Iron King" mode disables Soul Memory for prestige. Let the players who love permadeath have it without forcing everyone.

**Warning signs:**
- Account creation rate >> account retention.
- Players announce "after CK I'm done" in chat.

**Phase to address:** Phase 5.

---

### Pitfall 23: Heraldry Moderation Crisis

**Severity:** NOTABLE | **Likelihood:** HIGH | **Phase:** 5

**What goes wrong:**
Player-designed heraldry will include:
- Swastikas and adjacent imagery (every game's player-symbol system experiences this within days).
- Trademark infringement (Coca-Cola logo as house arms).
- Phallic imagery.
- Hate symbols variants.

Each requires moderation, customer support, legal-team response.

**Why it happens:**
The heraldry designer has degrees of freedom (esmaltes × metals × particiones × figuras) that compose into millions of possible designs. Adversarial players will find every offensive composition.

**How to avoid:**
- **Constrained vocabulary, not pixel-paint:** heraldry must compose from a curated library of figures (lion, eagle, tower, sword, sun, oak) — no free-form drawing. This is already implied in the design ("combinaciones de esmaltes, metales, particiones y figuras") — enforce it.
- **No swastika risk:** geometric primitives carefully chosen to not support adjacent shapes (no four-armed cross-like figures, etc.).
- **Reporting + review queue:** report button on every heraldry; rapid takedown by community moderators or DMs.
- **Pre-launch profanity-check pass:** dedicated audit before each beta.
- **Forfeiture penalty:** misuse leads to loss of knighthood + heraldry — strong deterrent.

**Warning signs:**
- Report queue grows faster than review capacity.
- Forum posts complain about offensive heraldry on the map.

**Phase to address:** Phase 5 (heraldry shipping) and live ops.

---

### Pitfall 24: Visual Minimalism Reads as "Indie Programmer Art"

**Severity:** NOTABLE | **Likelihood:** MEDIUM | **Phase:** 3

**What goes wrong:**
"Minimalist 2D token aesthetic, RimWorld + tabletop wargame" is a deliberate stylistic choice. But unsigned, it reads as "the developer couldn't afford art." Players see flat circles with shader-stamped heraldry and judge the game unprofessional. First-impression failure pulls reviewers, streamers, and trailers down.

**Why it happens:**
Minimalism is *expensive*: the few visual elements that exist must be highly polished. "Cheap looking minimalism" is just cheap looking.

**How to avoid:**
- **Reference and benchmark:** explicitly cite RimWorld, Battle Brothers, Wargroove, Songs of Conquest as visual references. These prove minimalism can be premium.
- **Polish the atmosphere:** normal-map lighting, weather VFX, particle effects are in design — they are what *sell* the minimalism. Don't skimp on these.
- **Animation matters:** token movement, idle animations, hit reactions, banners flapping — small motion makes static art feel alive. Budget the time.
- **Trailer-quality screenshots from day 1 of public reveal:** if the first impression is poor, recovery is hard. Hire a 2D artist for hero shots even if the rest is dev art.
- **Zoom-level legibility:** test heraldry readability at every zoom level. If allied/enemy can't be distinguished at default zoom, the system fails.

**Warning signs:**
- "Looks indie/programmer-art" comments dominate early feedback.
- Streamers don't pick it up because thumbnails are unappealing.

**Phase to address:** Phase 3 (when tactical sub-map first looks like a real product).

---

### Pitfall 25: Live-Service Operating Cost Underestimate

**Severity:** MAJOR | **Likelihood:** HIGH | **Phase:** 6

**What goes wrong:**
Solo dev underestimates the *monthly* cost of running a live MMO server: hosting (Postgres, Redis, worker nodes), backups, monitoring, DDoS protection, customer support tickets, anti-cheat updates, balance patches, content moderation, legal compliance, payment processing. Realistic floor for a small persistent MMO: $500-$2000/month + dev's time for ops. Year 1 with low monetization: ~$10-25K just to keep the lights on. Indie MMO post-mortems consistently cite "couldn't afford to keep servers running" — even after shipping.

**Why it happens:**
Pre-launch focus on "the game" obscures post-launch ops. Solo dev imagines "build it, host it on a VPS, done."

**How to avoid:**
- **Estimate monthly burn early:** in Phase 1, prototype with cloud bill = ~$50/month dev environment. By Phase 6, realistic estimate is 10-40× depending on player count.
- **Monetization plan parallel to development:** subscription, founder pack, cosmetic-only — must be designed by Phase 4-5.
- **Federation-friendly architecture:** if a single global server costs too much, can the architecture support regional servers operated by community organizers? Even self-host?
- **Sustainable ops budget = sustainable team:** if you can afford to pay yourself, you can afford to fix bugs. If not, the project decays.
- **Free tier reality:** "free to play" only sustainable if monetization conversion is realistic — for a niche feudal MMO with 5k MAU, that's tight.

**Warning signs:**
- Pre-launch cash flow projection is wildly optimistic (assumes 100k players at $10/mo).
- Post-launch: hours/week spent on ops > hours/week on dev.

**Phase to address:** Phase 6 (mass launch); planning must start Phase 4-5.

**Source:** [Medium — Solo UE5 MMO Guide](https://medium.com/@Jamesroha/solo-ue5-mmo-development-guide-f70b9c46d8ac) notes a 20-100 player persistent world is feasible at "under $25/month hosting" — but emphasizes that "massive" must be redefined for solo dev.

---

### Pitfall 26: Tech Stack Regret — Bevy ECS API Churn

**Severity:** NOTABLE | **Likelihood:** MEDIUM | **Phase:** Throughout

**What goes wrong:**
Bevy is a fast-moving ECS framework; major API breaks happen at minor version bumps. A 2-year project upgrading from Bevy 0.12 → 0.16 may require rewriting dozens of systems. The design doc mentions Rust ECS but is non-specific. If you pick Bevy and stay on the bleeding edge, expect rework time. If you pin to an old version, you forgo bug fixes and miss the community.

**Why it happens:**
Modern Rust ECS frameworks are pre-1.0; the maintainers prioritize evolution over stability.

**How to avoid:**
- **Consider hand-rolled SoA ECS for the server.** Domain is narrow enough (custom scheduler, custom archetype rules for determinism) that the Bevy abstraction may not pay for itself.
- **If Bevy: pin a version, plan upgrade quarters.** Don't track main. Upgrade deliberately every 6 months in a dedicated branch.
- **Abstract over the ECS:** core game logic is testable without Bevy's runtime; only the scheduler integration is Bevy-coupled.

**Warning signs:**
- Significant time spent following Bevy migration guides instead of writing game code.
- Plugin ecosystem you depend on is incompatible across Bevy versions.

**Phase to address:** Phase 1 (decision); ongoing.

**Source:** [godot-rust compatibility](https://godot-rust.github.io/book/toolchain/compatibility.html) on similar pre-1.0 churn patterns.

---

### Pitfall 27: Godot 4 Client Maturity Gaps for MMO

**Severity:** NOTABLE | **Likelihood:** MEDIUM | **Phase:** 2

**What goes wrong:**
Godot 4 has documented MMO weaknesses:
- Scalability ceiling around 40 concurrent users per server (Godot's built-in multiplayer).
- No NAT traversal (no built-in solution to UDP-blocking routers).
- No client-side prediction or rollback.
- Manual encode/decode of complex data types.
- GDExtension stable *across* versions but ABI ties to a specific API version.

The Marches uses a custom Rust server, so Godot's networking is mostly bypassed — but the *client-side* lockstep prediction code must be hand-rolled. Underestimating this means months of network code on the client.

**Why it happens:**
"Godot has multiplayer" is technically true but means "small-scale couch coop multiplayer," not "deterministic lockstep MMO client."

**How to avoid:**
- **Phase 2 demo gates:** the lockstep client must be working between two clients + custom server before any gameplay layered in.
- **Roll your own networking layer in Rust (via gdext):** don't rely on Godot's high-level multiplayer. Use Rust+QUIC or Rust+ENet via a GDExtension.
- **Evaluate Unity URP as alternative:** explicitly named in design as "Godot 4.5 or Unity URP." Unity has more mature networking middleware (Fish-Net, Netcode for GameObjects). Trade-off: licensing, royalty terms.

**Warning signs:**
- Phase 2 milestone slips because client-side prediction is harder than expected.
- Bug reports of "rubber banding" persist through Phase 3.

**Phase to address:** Phase 2.

**Source:** [Ziva — Godot 4 Multiplayer Best Practices](https://ziva.sh/blogs/godot-multiplayer); [Godot Forum — CipSoft MMO Tech Demo](https://forum.godotengine.org/t/our-experience-building-an-mmo-tech-demo-with-godot-4-4-1-net-c/134348); [godot-rust compatibility](https://godot-rust.github.io/book/toolchain/compatibility.html).

---

### Pitfall 28: Async Build-Time Punishes Casuals

**Severity:** NOTABLE | **Likelihood:** MEDIUM | **Phase:** 4-6

**What goes wrong:**
Real-time-elapsing build times are an MMO standard for casual-friendly progression — but if build times are calibrated to high-frequency players ("upgrade castle = 7 days real-time"), casuals who play 4 hours/week feel like they're falling 168 hours behind every week. Conversely, calibrated to casuals (12 hours), high-frequency players blaze through the content.

**Why it happens:**
Linear time progression doesn't scale across player engagement levels.

**How to avoid:**
- **Activity-gated, not just time-gated:** build requires both time AND quest milestones / resource accumulation. High-frequency players hit resource caps; casual players accumulate slowly but consistently.
- **Time-debt rather than time-elapsing:** logging out *grants* "construction tokens" at 100% rate while offline; logging in lets you spend them at 4x rate. Active and casual players reach the same point.
- **Offline NPC peasants do work (already in design):** ensure they continue to make tangible progress for absent players.

**Warning signs:**
- Player engagement curve bifurcates: hardcores reach end-content in week 1, casuals stuck in tutorial at month 3.
- Casual surveys: "I can never catch up."

**Phase to address:** Phase 4.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Use `f32` "just for now" in simulation | Quick prototyping; familiar math | Determinism breaks → entire lockstep model invalid → catastrophic rewrite | NEVER in simulation crate; OK in rendering only |
| Skip authority-transfer protocol; "single worker for now" | Phase 1-3 ship faster | Adding it in Phase 6 means rewriting every system that touches entities | OK for Phase 1-2 only; design tokens in by Phase 3 |
| Defer Postgres persistence; "just Redis" | Faster iteration | First server crash → entire world lost | OK in pre-alpha; never past Phase 3 |
| Use `HashMap` in sim crate "I'll fix it later" | Familiar syntax | Replay tests fail in CI; trace becomes a nightmare | NEVER — set up `clippy::deny` from day 1 |
| Make all components dense storage | Single uniform decision | Toggle-heavy components storm archetypes | NEVER for ephemeral marker components; tier by usage |
| No system-order declarations; "scheduler figures it out" | Less ceremony | Multi-core machine produces different world state | NEVER in production code |
| Use Bevy main branch | Latest features | API breaks every PR | NEVER — pin a release version |
| Build the magic system before the network works | Feels like progress | Magic depends on net + determinism + persistence; rework everything | NEVER — Phase ordering is law |
| Ship without DDoS protection | Cheaper hosting | First public listing → bot army takes server down | OK for closed alpha only |
| One backup, never tested restore | Feels safer | First real corruption → restore-fail → world lost | NEVER past Phase 5 |

---

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| Azgaar FMG JSON ingest | Assuming JSON schema stable across versions | Pin Azgaar version; version-tag the imported world; document schema diffs |
| PostgreSQL | Default `READ COMMITTED` isolation | Use `SERIALIZABLE` for high-stakes transactions (contracts, CK, knighthood); `READ COMMITTED` for cosmetic state |
| Redis | Single-instance, no replica | Production needs Redis Sentinel or Cluster; data-loss on instance crash is total |
| Godot gdext | Linking against API version mismatch | Pin extension API version to client Godot version; rebuild on engine upgrade |
| Bevy plugins | Random crates.io plugin | Vet for compatibility with current Bevy version + determinism (no internal `HashMap` use, no `rand::thread_rng()`) |
| ENet / QUIC for lockstep | Default settings allow packet reordering | Configure for in-order delivery; lockstep cannot tolerate reordering |
| TLS / payment processing | Roll your own | Stripe / paid third-party; do not handle PAN |
| Anti-cheat | None until needed | Server-authoritative tick + replay validation; reject impossible inputs |

---

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Archetype migration storm | Tick time grows over session | Sparse storage for toggle components; field flags over markers | ~10k entities with frequent toggles |
| HashMap in sim | Replay diverges on CI | Ban via clippy; use `BTreeMap` / `IndexMap` | Any scale; symptom may hide until N is large |
| Cross-worker chatter | Worker network saturated | Shadow projection vs full transfer; locality-aware load balance | ~5 workers under sustained load |
| Lock contention on hot entities | Mean lock acquisition climbs | Single-writer-per-entity; CAS not pessimistic | Any popular entity (capital market, royal court) |
| Postgres write-through bottleneck | DB CPU pegs; sim tick stalls | Batch writes; async with consistency guarantees; partition tables | Mid-thousands of players |
| Redis hot key | One key gets all traffic | Sharded keys (suffix with shard id); cluster mode | Capital city under load |
| Pathfinding per-soldier in tactical sub-map | Tick drops below 30Hz at 500v500 | Flow fields (already in design Phase 3) | 500v500 stress test |
| Influence-map recompute every tick | CPU pegs | Decay-only updates + dirty regions; only recompute changed cells | 100+ structures emitting influence |
| Snapshot transmission to clients | Client bandwidth saturated | Delta encoding + area-of-interest filter | Player in dense city |
| Idle NPC tick at full rate | Wasted CPU on inactive entities | Tier hot/warm/cold; idle NPCs at 1Hz | 100k+ persisted NPCs |
| Compile time | Build > 2 min, dev velocity drops | Workspace splitting; minimal `Cargo.toml` features | ~50k LOC server |

---

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Client-authoritative state | Trivial cheat: edit local state, server accepts | Server-authoritative for all impact-bearing state; client predicts but server validates |
| Trust client tick number | Replay attack: send old inputs with new tick | Sign inputs server-side; reject if input tick out of order |
| Trust client's "I disconnected" for Home Anchoring | Combat retreat exploit | Server-driven disconnect transition; in-combat = transition blocked |
| Unrestricted username | Impersonation; profanity bypass via Unicode lookalikes | Curated alphabet (Markov + filter is in design); normalize Unicode; block confusable scripts |
| Unbounded chat input | Spam, sql injection (if naïvely persisted), XSS in client | Length cap; sanitize; rate-limit |
| Plaintext credentials in config | Repo leak = total compromise | Env vars + secrets manager; never commit `.env` |
| Open Postgres / Redis ports | Direct read of world state | Network segmentation; only worker nodes can reach DBs |
| Unsigned game patches | MitM injects malicious client | Sign client binaries; client verifies signature |
| Auto-mod with no human review | False positives ban legitimate players | Tiered: auto-flag → human review → action |
| No rate limit on account creation | Bot armies | Captcha + email verification + per-IP cap |
| Single-key Stripe usage | Refund/dispute fraud | Idempotency keys; webhook verification; reconciliation jobs |

---

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Contract UI is sliders, no preview | Nobody negotiates; political layer dies | Templates + preview-consequence panel + hooks-in-UI |
| Token heraldry illegible at default zoom | Players can't tell allies from enemies | Test at every zoom; primary color must dominate; high-contrast borders |
| Macro-micro zoom transition jarring | Disorientation; lost track of own units | Animated zoom; persistent token highlight across zoom; "your units" filter |
| Tyranny meter opaque | Players don't know why they're getting rebellions | Visible breakdown: "+5 from levying without council", "+3 from violating treaty" |
| Build time elapsed-real-time-only | Casuals fall hopelessly behind | Activity-gated + offline-tokens (Pitfall #28) |
| Combat outcome surprises | Quit-trigger after first major loss | Pre-battle forecast + post-battle breakdown ("you lost because X") |
| Permadeath surprise | Catastrophic disengagement | Heir established as playable companion before CK; CK foreshadowed |
| Translation gaps | Spanish-source design but English artifacts → mismatched terminology | Glossary in repo; auditing for consistency |
| No tutorial for political layer | Players play "Age of Empires" subset only | Tiered tutorial: Phase 1 fief management → Phase 2 vassalage → Phase 3 contracts |
| Asymmetric role unclear | Players don't know they can be merchant/mercenary/soldier | Character creation explicitly offers role tracks |

---

## "Looks Done But Isn't" Checklist

- [ ] **ECS core works**: Often missing deterministic system order across cores — verify same world hash on 1, 2, 4, 8 threads on identical input.
- [ ] **Lockstep network**: Often missing cross-architecture determinism — verify x86 + ARM produce identical state.
- [ ] **Voronoi load balance**: Often missing handoff protocol — verify no entity duplication under load + crash a worker mid-handoff, observe recovery.
- [ ] **Hot/cold persistence**: Often missing crash recovery — kill the server mid-tick, restart, verify no state loss beyond N seconds.
- [ ] **Home Anchoring**: Often missing transition-blocked-while-in-combat — verify cannot escape by disconnecting.
- [ ] **Heraldry shader**: Often missing legibility at all zoom levels — verify allies/enemies distinguishable at min/default/max zoom.
- [ ] **Contracts UI**: Often missing consequence preview — verify player can see expected impact before signing.
- [ ] **Combat resolution**: Often missing forecast — verify player knows the odds before committing veterans.
- [ ] **Magic system**: Often missing telemetry — verify cast-rate, corruption-curve, CK-correlation tracked from day 1.
- [ ] **DM tools**: Often missing audit log — verify every DM action is publicly retrievable and timestamped.
- [ ] **Asymmetric mortality**: Often missing soft-CK ramp — verify status multiplier formula tunable from data, not hardcoded.
- [ ] **Map import**: Often missing version pinning — verify reimporting same Azgaar JSON twice produces identical world.
- [ ] **Tactical sub-map AI**: Often missing competence baseline — verify AI executes flank, hold-line, retreat without getting stuck.
- [ ] **Influence map**: Often missing connectivity rule — verify isolated towers don't project full influence.
- [ ] **Backup**: Often missing restore test — verify backup can be restored to a working server, not just "the file exists."
- [ ] **Anti-cheat**: Often missing input validation — verify impossible inputs (negative time, out-of-bounds positions) rejected.
- [ ] **Profanity filter**: Often missing Unicode normalization — verify "𝓯𝓾𝓬𝓴" blocked same as "fuck."
- [ ] **Naming**: Often missing decoupled UUID — verify two players can both display "Arthur" without collision.

---

## Recovery Strategies

When pitfalls occur despite prevention.

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Scope creep noticed at Phase 3 | HIGH | Stop. Re-read Out of Scope. Cut everything not in current phase. Demote Phase 5-6 features to Active. Restart phase. |
| Float determinism drift discovered late | VERY HIGH | Audit every sim-crate function for float ops; convert all to fixed-point; rewrite tests; rerun replay corpus. Months of work. |
| Archetype storm in production | MEDIUM | Profile; identify churning components; convert to sparse storage or field flags; iterative; days-weeks. |
| Worker ghost entities | HIGH | Add generation tokens retroactively requires schema migration; add two-phase commit; replay logs to find corrupt entities; manual cleanup. |
| Hot/cold sync data loss | HIGH | If event-sourced: replay from event log. If not: explain to players; rollback to last clean Postgres snapshot; restore from backup. |
| Logistics burnout in beta | MEDIUM | Buff NPC peasant automation; cap player labor cost; add rewards for logistics roles; spec out trader gameplay loop. |
| Alpha clan monopoly | MEDIUM-HIGH | DM intervention (barbarian hordes); buff frontier provinces; ease defection cost; iterate. |
| Tyranny meter punishes activity | LOW-MEDIUM | Tune values (data file). Add decay-over-time. Add anti-tyranny mechanics for council-approved actions. |
| Magic too punishing | LOW | Tune (data file) corruption cost down; observe; re-tune. |
| Heraldry abuse | LOW | Constrain vocabulary further; ban offending player; update moderation flow. |
| Time-zone imbalance | HIGH | Add siege duration floor; declaration-of-war windows; potentially shard servers regionally (architectural). |
| Live-service can't afford ops | CRITICAL | Add monetization (founder pack, subscription); reduce server count; community-hosted servers; in worst case: sunset. |
| Godot scaling ceiling hit | HIGH | Switch to Unity URP (months of port) or implement custom network layer in Rust via gdext. |

---

## Pitfall-to-Phase Mapping

How roadmap phases should address pitfalls.

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| #1 Scope creep | Phase 1 (and every phase gate) | Out-of-Scope list audited at phase transition; vertical-slice demo required |
| #2 "Massive" unquantified | Phase 1 | Hot/warm/cold entity targets in PROJECT.md |
| #3 Archetype migration storm | Phase 1 | `Archetypes::len()` stable in stress test |
| #4 Float determinism | Phase 1-2 | Fixed-point types in sim crate; cross-arch replay test |
| #5 HashMap iteration | Phase 1 | `clippy::deny`; replay tests pass with `--test-threads=4` |
| #6 System order parallelism | Phase 1-2 | Explicit `SystemSet`; multi-core CI tests |
| #7 Ghost entities | Phase 1 (token design), Phase 6 (stress) | Crash-a-worker test; entity count conservation |
| #8 Voronoi edge re-overload | Phase 3 (cap design), Phase 6 | Sustained 500v500 doesn't trigger rebalance storm |
| #9 Lost updates | Phase 1 (foundation), Phase 5-6 | Crash recovery test; event-source replay |
| #10 Lock starvation | Phase 6 | Lock acquisition latency under load; chaos engineering |
| #11 Logistics burnout | Phase 4-6 | Beta telemetry on logistics-role retention |
| #12 Alpha-clan dominance | Phase 5-6 | Map-share distribution metric over server age |
| #13 Veteran loss quit | Phase 3, Phase 5 | Post-battle retention metric |
| #14 Home Anchor exploits | Phase 2, Phase 6 | Exploit catalog reviewed each release |
| #15 Contracts UI failure | Phase 5 | Contract-customization rate in beta |
| #16 Tyranny feedback loop | Phase 5 | Active-vs-passive rebellion rate |
| #17 Time-zone imbalance | Phase 4-6 | Combat-outcome correlation with time-of-day |
| #18 DM abuse | Phase 5 | DM audit log review; recall vote frequency |
| #19 Magic miscalibration | Phase 5-6 | Cast-rate and CK correlation telemetry |
| #20 Combat handoff jarring | Phase 3 | 500v500 with subjective playtest |
| #21 Tower spam | Phase 4 | Map heat map analysis; structural diversity metric |
| #22 CK abandonment | Phase 5 | Account retention across CK events |
| #23 Heraldry abuse | Phase 5 | Report rate; moderation queue depth |
| #24 Visual minimalism reads cheap | Phase 3 | Trailer-quality screenshots; user-test first impressions |
| #25 Live-service cost | Phase 6 (planning Phase 4-5) | Monthly burn projection; monetization conversion plan |
| #26 Bevy churn | All phases | Bevy version pinned; quarterly upgrade plan |
| #27 Godot maturity | Phase 2 | Custom network layer working end-to-end |
| #28 Build-time imbalance | Phase 4 | Engagement curve doesn't bifurcate |

---

## Solo / Small-Team Execution Risk (Special Emphasis)

This project is *the most architecturally ambitious thing* a solo developer can attempt. The combination of:

- Custom Rust ECS server (with deterministic constraints not in any off-the-shelf engine)
- Distributed worker cluster with dynamic Voronoi load balancing
- Lockstep deterministic networking
- Hybrid macro/micro combat
- CK3-depth politics + Foxhole-depth logistics + AoE-depth construction + Mount & Blade-depth recruitment
- Live-service operations 24/7

...is greater in scope than projects like Chronicles of Elyria attempted with $8M and a team. The honest assessment: **building this in literal form as a solo developer is not feasible.**

What *is* feasible, in priority order:

1. **A scaled-down vertical slice (Phase 1-2):** Single-node Rust server + Godot client + deterministic lockstep + 10k entities + Azgaar import + 2-player coop walking around a token-rendered world. This is hard but achievable in 6-12 months solo. It proves the technical core.

2. **A small-server feudal game (Phase 1-4):** 50-200 concurrent players on a single-node server with full ECS + Voronoi-internal partitioning (not multi-worker) + politics + construction + simplified combat. Achievable in 18-36 months solo. Sells as an Early Access "feudal RimWorld MMO-lite."

3. **The full vision (all six phases, millions of entities, ECW cluster):** Requires team scaling — at minimum 3-5 people for 3+ years, more realistically 8-15 people for 5+ years, before any meaningful launch. This is venture-capital scale.

**The roadmap should explicitly mark Phase 6 (Massification) as conditional on Phase 1-5 success AND team scaling.** Otherwise you are designing for an outcome you cannot solo-deliver, and Phases 1-5 are quietly designed to support a Phase 6 that never arrives — meaning you over-engineer foundations and under-deliver gameplay.

**Honest reframe:** The Marches should be marketed and scoped as a small-server, deeply-simulated feudal sandbox that *can scale* if successful, not as a millions-of-entities-out-of-the-gate MMO. The architecture choices (Rust ECS, fixed-point, lockstep, ECW design *on paper*) preserve the option to scale — but the *shipped game* targets dozens-to-hundreds.

This is not a downgrade — it's how Foxhole, Eco, Wurm Online, and other niche persistent worlds reached release. None of them started "millions of entities." They started small and scaled.

---

## Sources

- [Chronicles of Elyria — Recipe for Disaster (MMORPG.com)](https://www.mmorpg.com/editorials/kickstarted-and-abandoned-the-chronicles-of-elyria-recipe-for-disaster-opinion-2000134261)
- [Chronicles of Elyria — Cancelled / Studio Closed (MMOs.com)](https://mmos.com/news/chronicles-of-elyria-canceled-studio-fires-all-staff)
- [Chronicles of Elyria 2025 status — solo dev unpaid (Mein-MMO)](https://mein-mmo.de/en/chronicles-of-elyria-status-quo-plaene-2026,1544435/)
- [Star Citizen scope creep (Old Timers Guild)](https://forums.oldtimersguild.com/t/regarding-scope-creep/32490)
- [Avoiding Scope Creep — Laura Lian](https://www.lauralian.com/post/avoiding-scope-creep-and-embracing-your-core-competency)
- [Dual Universe — private servers pivot (Massively Overpowered)](https://massivelyop.com/2024/07/29/dual-universe-unveils-a-standalone-version-that-lets-players-host-their-own-fully-customized-private-servers/)
- [Dual Universe — Flawed Ambition review (MMORPG.com)](https://www.mmorpg.com/reviews/dual-universe-review-flawed-ambition-2000126634)
- [Camelot Unchained — 2026 status (Mein-MMO)](https://mein-mmo.de/en/camelot-unchained/)
- [Foxhole Logistics Strike (Kotaku)](https://kotaku.com/foxhole-players-are-striking-over-increased-stress-and-1848370043)
- [Foxhole — Logistics isn't fun (Steam Discussions)](https://steamcommunity.com/app/505460/discussions/0/3164335241626298436/)
- [EVE Online — Null Sec Alliance Map 2007-2022 (TAGN)](https://tagn.wordpress.com/2023/04/15/eve-online-the-null-sec-alliance-influence-map-2007-2022/)
- [EVE Online — Sovereignty Emergence (dev blog)](https://www.eveonline.com/news/view/sovereignty-emergence-is-neat)
- [Bevy Archetypes (Tainted Coders)](https://taintedcoders.com/bevy/archetypes)
- [Bevy ECS (Tainted Coders)](https://taintedcoders.com/bevy/ecs)
- [Bevy — archetype removal issue #17564](https://github.com/bevyengine/bevy/issues/17564)
- [Bevy — ECS ID shrinking issue #4820](https://github.com/bevyengine/bevy/issues/4820)
- [Gaffer On Games — Deterministic Lockstep](https://gafferongames.com/post/deterministic_lockstep/)
- [DaydreamSoft — Deterministic Simulation for Lockstep](https://www.daydreamsoft.com/blog/deterministic-simulation-for-lockstep-multiplayer-engines)
- [Bugnet — Debug Multiplayer Desync](https://bugnet.io/blog/how-to-debug-multiplayer-desync-issues-in-games)
- [Mas Bandwidth — Choosing the right network model](https://mas-bandwidth.com/choosing-the-right-network-model-for-your-multiplayer-game/)
- [Snapnet — Netcode Architectures Part 1 Lockstep](https://www.snapnet.dev/blog/netcode-architectures-part-1-lockstep/)
- [Gamedeveloper — Minimizing Pain of Lockstep Multiplayer](https://www.gamedeveloper.com/programming/minimizing-the-pain-of-lockstep-multiplayer)
- [OneUptime — Syncing Redis and PostgreSQL (Jan 2026)](https://oneuptime.com/blog/post/2026-01-21-sync-data-redis-postgresql/view)
- [OneUptime — Sync Redis Cache with PostgreSQL Changes (Mar 2026)](https://oneuptime.com/blog/post/2026-03-31-redis-how-to-sync-redis-cache-with-postgresql-changes/view)
- [Hoop.dev — PostgreSQL Redis patterns](https://hoop.dev/blog/what-postgresql-redis-actually-does-and-when-to-use-it)
- [Ziva — Godot 4 Multiplayer Best Practices (2026)](https://ziva.sh/blogs/godot-multiplayer)
- [Godot Forum — CipSoft MMO Tech Demo (Godot 4.4.1)](https://forum.godotengine.org/t/our-experience-building-an-mmo-tech-demo-with-godot-4-4-1-net-c/134348)
- [godot-rust — Compatibility and stability](https://godot-rust.github.io/book/toolchain/compatibility.html)
- [Medium — Solo UE5 MMO Development Guide (James Roha)](https://medium.com/@Jamesroha/solo-ue5-mmo-development-guide-f70b9c46d8ac)
- [Medium — Building a small-scale MMO solo (James Roha)](https://medium.com/@Jamesroha/building-a-small-scale-mmo-in-unreal-engine-5-the-solo-developers-practical-guide-e7c7ab17eaae)
- [Mount & Blade II — Troop loss discussions (Steam)](https://steamcommunity.com/app/261550/discussions/0/3824159062920563677/)
- [Bannerlord — Losing troops without dying (Steam)](https://steamcommunity.com/app/261550/discussions/0/4233889679076013545/)
- [Shadow agent projection for distributed simulation (USPTO patent)](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10554498)
- [Parallel and Distributed Simulation — arxiv 1105.0381](https://arxiv.org/pdf/1105.0381)

---
*Pitfalls research for: massive-scale persistent feudal MMO simulator (The Marches)*
*Researched: 2026-05-27*
