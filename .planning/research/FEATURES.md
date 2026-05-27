# Feature Research — The Marches

**Domain:** Massive-scale persistent feudal MMO simulator (top-down 2D, CK3 + AoE + Foxhole + M&B fusion with RimWorld automation and async play)
**Researched:** 2026-05-27
**Confidence:** HIGH for genre conventions and known anti-features (multiple shipped competitors as evidence); MEDIUM for novel design fusions where The Marches is breaking new ground (no direct precedent for Home Anchoring + dynastic CK + ritual-only magic at MMO scale).

---

## Methodology

Classifications below are grounded in observed behavior of existing genre titles — **Foxhole** (persistent war MMO; streaming logistics), **EVE Online** (persistent geopolitics; player-driven economy; onboarding gauntlet), **Crusader Kings 3** (feudal contracts; vassalage; dynasty), **Mount & Blade II: Bannerlord** (organic recruitment; veterancy), **RimWorld** (priority matrix automation), **Wurm Online / Life is Feudal / Mortal Online 2** (cautionary tales for offline griefing), and **Albion Online** (token-style MMO; player housing).

Reference legend used throughout:
- **FH** = Foxhole · **EVE** = EVE Online · **CK3** = Crusader Kings 3 · **MB** = Mount & Blade II · **RW** = RimWorld · **WO** = Wurm Online · **LiF** = Life is Feudal · **MO2** = Mortal Online 2 · **DF** = Dwarf Fortress

Complexity scale: **LOW** (well-trodden, < 2 dev-weeks at this team size) · **MEDIUM** (genre-standard but custom integration needed) · **HIGH** (significant engineering; multi-month) · **EXTREME** (research-grade; foundational risk).

---

## Feature Landscape

### Table Stakes (Users Expect These — Missing = Genre Audience Walks)

#### World & Map

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Hand-authored / curated world geometry (not pure procgen) | CK3, EVE, FH all ship with hand-tuned maps. Pure procgen feels unmoored; players bond to named places. | MEDIUM | Azgaar import pipeline already constrained as source-of-truth in PROJECT.md — this is solved at design level. |
| Biome system (forest / plain / mountain / desert / coast) affecting movement and resources | AoE/CK3/MB baseline. Without biomes, terrain is wallpaper. | LOW | Azgaar exports biome assignments per cell; ingest directly. |
| Day/night cycle with gameplay effect | Even minimalist top-downs (RW) have it. Affects ambush, patrol, lighting drama. | LOW | Already specified — 2D normal maps light torches at night. |
| Weather as ambience minimum (rain, fog, snow) | Atmospheric expectation in 2026. | LOW | Perlin-noise postprocess shader already specified. |
| Named regions / provinces with persistent identity | Foundational for politics, contracts, claims. | LOW | Azgaar provides this. |

#### Combat

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Macro army-as-token strategic view | CK3/Total War baseline. Cannot manage a feudal war one soldier at a time. | MEDIUM | Already specified; sprite-token consolidation. |
| Some form of tactical resolution beyond pure number-crunch | EVE/CK3 are tolerated for abstract combat *because* they have other depth; a feudal MMO marketed on "Mount & Blade DNA" cannot ship pure-abstract. | HIGH | The zoom-triggered sub-map IS the differentiator; see below. |
| Unit type rock-paper-scissors (cavalry / pike / archer / shield) | MB/AoE/Total War universal. | LOW | Stat-driven; modifier system handles it. |
| Sieges (walls, breach, fall) | Without sieges, feudal MMO is incomplete. Castles must be conquerable. | HIGH | Influence-map territorial sovereignty needs explicit siege resolution layer on top. |
| Visible casualties / wounded / dead | Combat must feel weighty. Persistent body counts feed the dynasty/mortality system. | LOW | Falls out of PK/CK mortality model. |

#### Economy

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Persistent inventories survive logoff | Any MMO ever. | LOW | Postgres cold state. |
| Resource extraction → processing → consumption chain | AoE/FH/MB minimum. | MEDIUM | Falls out of the streaming-logistics system. |
| Player-to-player trade | EVE/FH/MMO baseline. | LOW | Inventory swap + currency. |
| Caravans / overland transport | FH/MB norm; required for streaming logistics. | MEDIUM | Caravan = NPC entourage that pathfinds with cargo; vulnerable to ambush. |
| Marketplaces / order books in towns | EVE's standout — players expect *some* trading post UI in 2026. | MEDIUM | Local market order book per town; price discovery emergent. |

#### Politics

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Player-to-player alliance / hostility declarations | EVE/CK3 baseline. | LOW | Diplomatic state machine. |
| Claims on territory | EVE sovereignty / CK3 de jure claim baseline. | LOW | Influence-map already covers. |
| Some form of inheritance / succession | CK3 entirely about it; expected from a "feudal" pitch. | MEDIUM | Dynastic heir mechanic from PROJECT.md. |
| Tax/levy obligations to a liege | CK3 baseline; required if marketing as "feudal." | MEDIUM | Already in active scope. |

#### Characters

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Character creation with cosmetic + meaningful stat choice | RPG/MMO baseline. | LOW | Already in active scope (D&D stat sheet + 3 personality traits). |
| Skill / experience progression | MB/EVE/MMO baseline. | LOW | Stat modifier system handles passive growth. |
| Persistent character identity across sessions | MMO baseline. | LOW | UUID decoupling already specified. |
| Equipment slots and visible loadout | MMO/RPG baseline. | LOW | Tokens show via heraldry shader + small silhouette differentiation. |
| Inventory & encumbrance | MMO baseline. | LOW | Derived attribute from STR/CON. |

#### Mortality & Persistence

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Death has *some* meaning (penalty, loss, setback) | Without consequence, conflict is theater. | MEDIUM | PK system (gold loss, durability, life-pool tick) covers this. |
| Recoverable death for most situations | MO2/LiF wash out players who CK from any defeat; PK/CK split is genre-validated. | MEDIUM | Asymmetric mortality already in scope. |
| Some path to permanent loss for high stakes | CK3 dynasty deaths drive narrative; full immortality kills tension. | MEDIUM | CK rule via life-pool exhaustion or backdown breach. |

#### Heraldry & Identity

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Visible faction colors on units | Total War / RTS / wargame universal. Cannot read battles otherwise. | LOW | Shader stamping already specified. |
| Player nameplates / titles | MMO baseline. | LOW | UUID-decoupled with culture-Markov generator covers it. |

#### Magic

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| *Some* supernatural/magical/divine layer | "Low-fantasy" expectation in feudal medieval. Pure historical-realist is a narrower (and smaller) market. | MEDIUM | Ritual-only magic system already in scope; satisfies this. |

#### Async Play

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Logoff doesn't permanently disadvantage you | MO2/LiF's biggest churn driver is offline raids. Adult audience non-negotiable. | HIGH | Home Anchoring invulnerability is THE retention play. |
| World continues advancing when you're offline | EVE/FH/CK3-MP minimum. | MEDIUM | Falls out of persistent ECS server. |

#### UI & Accessibility

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Keybind remapping | Universal 2026. | LOW | Engine-provided (Godot/Unity). |
| UI scaling for high-DPI displays | Universal 2026. | LOW | Engine-provided. |
| Colorblind-safe palettes | Industry standard 2026; especially critical here — heraldry shader stamps colors, faction recognition depends on color. | MEDIUM | Need second visual channel (pattern overlay or icon) for colorblind players to read faction allegiance. **Flag for accessibility-first design**. |
| Tutorial / new-player guidance | EVE's biggest historical retention failure; learn from it. | MEDIUM | See onboarding section. |
| Chat (regional, party, guild text) | MMO baseline. PROJECT.md explicitly drops voice — that's fine. Text chat is mandatory. | LOW | Bubbles + channel list. |
| Spectator-friendly battle visualization | Streaming/community is a retention multiplier in 2026; battles must be readable from outside. | MEDIUM | Falls out of clear macro/micro view. |

#### Server Health

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Anti-cheat / server authority | MMO non-negotiable. | HIGH | ECW server-authoritative; deterministic lockstep aids verification. |
| Player report and moderation pipeline | 2026 expectation; especially with DM/GM authority above players. | MEDIUM | Report API + ticketing for elected moderators. |
| Persistence resilience (no rollback on disconnect) | MMO baseline. | HIGH | Falls out of Postgres + Redis + transactional locks. |
| Server status / queue / outage transparency | EVE baseline. | LOW | Status page + login queue. |

---

### Differentiators (Competitive Advantage — The Marches' Wedge)

These are features that *no* current competitor combines, and where The Marches earns its identity. Most appear in the active requirements list in PROJECT.md; this research validates them as genuine differentiation rather than table stakes.

#### Core Identity Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **Home Anchoring with offline AI-roleplay** | No competitor has solved offline griefing AND kept the offline character economically useful. Foxhole forces logoff = absence. MO2 forces logoff = vulnerability. CK3 isn't multiplayer-realtime. This is the single biggest moat. | EXTREME | Invulnerability + AI behavior templates (shopkeeper / garrison commander / quest-giver / mercenary). Anti-griefing AND content-generation in one mechanic. |
| **Asymmetric mortality (PK ≠ CK)** | MO2/LiF/WO are too punishing; CK3 is single-player. This middle path — recoverable tactical defeat + dynastic permadeath ceiling — is a fresh contract with the player. | HIGH | Life-pool decay with status multiplier; New Life Rule amnesia; dynastic reincarnation via heir. |
| **Asymmetric roles (Lord / Adventurer / Artisan / Soldier of the Line)** | EVE has player-driven economy roles emergently; The Marches *designs* role asymmetry so a player who hates governance can still be central. Reduces "everyone must be a lord" gravity. | HIGH | Distinct gameplay loops per role; matchmaking via contracts and renown. |
| **Knighthood as visual privilege threshold** | All MMOs let everyone customize. By gating heraldry/surname behind knighthood, visual progression *means* something at the macro zoom. Also scales beautifully — peasants are gray dots, lords are unique. | MEDIUM | Heraldry designer behind achievement gate; commoner sprites use neutral gray. |
| **Ritual-only magic with permanent cost (Soul Corruption)** | Differentiates from high-fantasy MMOs; aligns with adult/strategic tone. Avoids combat-fireball-spam balance hell. Magic becomes a geopolitical *weapon* (weather, sieges, intel) not a DPS tool. | HIGH | Real resource sacrifices; Backlash on interruption; permanent CON/CHA penalties. |
| **DM/GM mode for elected moderators (Destiny Points API)** | Tabletop-style dynamic content scales community storytelling that pre-authored quests cannot. EVE has Live Events; The Marches *productizes* community DMing. | HIGH | Resource-gated API, not raw console — prevents abuse while enabling drama injection. |
| **Zoom-triggered macro↔micro combat transition** | CK3 has zero tactical combat. Total War isn't an MMO. FH is all-micro. This zoom-defrag is genuinely novel at MMO scale. | EXTREME | Sprite consolidation/dispersion; server hands off authority on zoom. **Highest-risk technical differentiator.** |
| **Streaming logistics + AoE-style fief building** | FH has logistics but no land ownership. AoE has building but no shared world. The fusion *is* the wedge. | HIGH | Grid-based fief layer + physical caravans + Voronoi territorial influence. |
| **CK3-style feudal contracts in real time multiplayer** | CK3 vassal contracts are turn-based single-player. Negotiable real-time contracts between *human* lords is unprecedented. | HIGH | Liege/vassal UI for terms (levy %, tax %, council rights, mint rights, religion); tyranny meter for unilateral changes. |
| **RimWorld-style priority matrix for NPC peasant labor at fief level** | No MMO uses this. Solves the "delegation fatigue" problem CK3 introduces at scale. | MEDIUM | 1-9 priority columns × labor types × NPCs; left-to-right tiebreak. |

#### Mechanical / System Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **Tick-based initiative tactical sub-map** | Inspired by classic CRPGs (BG3 surrogate at MMO scale). Lets adult/low-APM audience play tactically without twitch demands. | HIGH | Initiative bar; per-action tick costs derived from DEX/CON. |
| **Blind tactical resource allocation in melee exchanges** | Wargame psychology — Diplomacy / Twilight Imperium-style commit-then-reveal. Adds drama without APM. | MEDIUM | Each side commits ALL-IN / DEFEND / FEINT each exchange; simultaneous reveal. |
| **Markovian per-culture name generator (UUID-decoupled)** | Solves the "Xx_destroyer_xX" immersion break AND the "name taken" friction in one mechanic. | LOW | Markov chains per culture; UUID for network identity. Already in scope. |
| **D&D-style stat sheets compressed into ECS SoA components** | Adult/strategy audience expects depth-of-fiction without runtime cost. | MEDIUM | STR/DEX/CON/INT/WIS/CHA as plain arrays; derived attributes via formulas. |
| **3-trait personality matrix → 7-axis behavior** | CK3-inspired; drives offline AI determinism (critical for Home Anchoring) AND a Stress system that punishes RP-violating play. | MEDIUM | Already in scope. |
| **Heraldry shader propagation to NPC livery** | Visual lore: when a duke swaps liege, his entire garrison's colors update with zero asset cost. Sells the simulation at a glance. | MEDIUM | Grayscale mask + RGB color uniforms per regiment. |
| **Status-multiplier life-pool decay** | Forces dynastic rotation among rulers without forcing it on commoners. Brilliant systemic answer to "why do kings stay kings forever?" | MEDIUM | k_status scaling factor (×5 for emperor, ×1 for serf); life ticks faster for the powerful. |

#### Community Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **Heraldry sharing / borrowing for chivalric orders** | "I serve the Order of the Black Stag" creates community brand; players display borrowed heraldry. | LOW | Public heraldry library; opt-in adoption. |
| **Player-authored quest templates** | Foundational scalable content; FH doesn't have it, EVE has it indirectly via contracts. | MEDIUM | Quest editor: objective + reward + escrow; cf. EVE contract system. |
| **Weekly server-wide cooperation events** | "Rebuild the Lighthouse of Eryndor" — cross-faction logistics goals that transcend war. | MEDIUM | DM-injected or scheduled; ties to Destiny Points API. |
| **Async battle scheduling / queue-ahead operations** | Adult audience benefit. Schedule a siege for Saturday 20:00; the game ticks toward it whether you're there or not. | HIGH | Persistent action queue per player; CK3-like pause-able orders. |

---

### Anti-Features (Things to Deliberately NOT Build, With Reasoning)

These are features that surface-feel like "of course an MMO has X" but actively harm the project. Each has the genre-validated alternative.

| Anti-Feature | Why Players / Investors Request It | Why Problematic | What to Build Instead |
|--------------|------------------------------------|-----------------|------------------------|
| **3D rendering / hyperrealistic graphics** | "2D looks cheap"; visual flex bias. | Kills the simulation scale target — millions of entities are not achievable with 3D draw calls on a solo dev's hardware budget. RW/DF prove 2D scales further both technically and creatively. | Top-down 2D tokens + shader-driven heraldry + 2D normal maps. Already locked in PROJECT.md. |
| **Real-time combat magic (fireballs, lightning, AoE blasts)** | High-fantasy MMO conditioning. | Balance hell at scale; trivializes ritual-magic flavor; contradicts the low-fantasy adult tone. Network sync cost for VFX is non-trivial at MMO scale. | Ritual-only utility/weather/structural magic with permanent costs. |
| **Instant resource conversion ("queue spearmen in barracks → spawn 30s later")** | RTS reflex. AoE/Starcraft conditioning. | Eliminates the entire streaming logistics differentiator. FH proves logistics-as-gameplay is sticky. | Physical caravan transport, multi-stage processing chains, distance-dependent supply. |
| **Free-form heraldry for everyone from level 1** | Player-expression equity argument. | Destroys the macro-zoom legibility AND removes the most-valuable progression signal in the game. WoW guild tabards become noise — The Marches must avoid that. | Heraldry as knighthood unlock; commoner tokens use neutral palette. |
| **Open-PvP / full-loot for offline players** | "Hardcore" / Mortal Online appeal. | MO2/LiF/WO retention data is conclusive — offline griefing is the #1 churn driver. Adult audience walks. | Home Anchoring invulnerability; tactical (PK) world for online players only. |
| **Always-online presence required to defend property** | "Realism" / dedication argument. | Excludes the entire target audience (adults with jobs). Foxhole partially handles this with persistent fortifications; The Marches handles it via Home Anchoring + AI garrison commanders. | Offline-AI garrison defense; async siege scheduling. |
| **Voice chat / proximity voice** | MMO modernity expectation. | Out of phase 1-6 scope (PROJECT.md). Voice attracts toxicity disproportionately; adult/strategy audiences tolerate text. | Text chat with bubbles + regional / guild / party channels. Re-evaluate post-launch. |
| **Mobile client at launch** | Cross-platform growth argument. | Splits dev focus from the technical proof-of-concept; UI density is wrong for touch. | Desktop-only. Reconsider mobile *companion* (read-only state viewer) post-launch. |
| **Class-locked character progression** | RPG convention. | Restricts the asymmetric-role design where players fluidly shift between lord/adventurer/artisan. | Skill-based progression by use; class is initial archetype template only. |
| **Continuous position replication for all entities** | "Just make it work like every other MMO" instinct. | Bandwidth implodes at million-entity scale. Forbidden in PROJECT.md. | Deterministic lockstep; transmit actions not coordinates. |
| **OOP class hierarchies on the server** | Engineering familiarity. | Pointer chasing destroys cache locality; cannot reach scale target. Forbidden in PROJECT.md. | ECS + SoA + Rust borrow-checker parallelism. |
| **Single-server architecture** | Operational simplicity. | Cannot host millions of entities on one node. Forbidden in PROJECT.md. | ECW distributed worker cluster with adaptive Voronoi load balancing. |
| **Static-boundary zone servers** | EverQuest-era zone-line convention. | Faction borders create deterministic load spikes exactly at zone edges. Players gather there because that's where the war is. | Seamless dynamic Voronoi partitioning. |
| **PvP "kill on sight" with no consequences** | Classic Western MMO PK convention. | Adult retention killer; creates toxic culture. | PK incapacitation + life-pool tick; CK only for declared/agreed conflicts. |
| **Loot drops from killed players** | RPG/MMO convention. | Accelerates griefing motive. | Partial gold loss + durability loss; equipment stays bound. Backdown surrender allows negotiated tribute. |
| **Pay-to-win cash shop (gold, levies, fast travel)** | F2P revenue convention. | Annihilates a geopolitical-simulation MMO's social contract. EVE's PLEX is the closest tolerable model and even that is contested. | Subscription or one-time purchase. Cosmetic-only heraldry packs at most. |
| **Twitch-aimed combat (FPS-like targeting, dodge rolls)** | Action-MMO bleed. | Excludes the low-APM adult target. Mismatches top-down 2D. | Tick-based initiative + tactical commands + autonomous unit AI under macro orders. |
| **Real-money trading (RMT) acceptance / market** | Korean MMO convention. | Destroys feudal economic narrative; legal/operational liability. | Strict server-authoritative economy; bans for RMT. |
| **Combat-pet menageries / mount collections / fashion gacha** | F2P MMO retention pattern. | Tone-shatters the simulation seriousness; targets the wrong audience. | Heraldry / order / dynastic crest cosmetics only. |
| **Forced PvE quest treadmill ("kill 10 wolves")** | Themepark MMO convention. | Disrespects strategic audience; competes with sandbox emergence for player attention. | Player-authored and DM-injected quests with real political/economic stakes. |
| **Auto-resolution of all combat** | CK3-pure-abstract convention; lower technical risk. | Throws away the Mount & Blade DNA. The zoom-to-tactical is THE wedge. | Optional auto-resolve at macro zoom; opt-in tactical sub-map for engagements you care about. |
| **Instanced battles separated from world** | "Solve sync problems" instinct. | Breaks persistence narrative; battles should affect the world. | World-located tactical sub-map; casualties persist; terrain damage persists. |
| **NPC kingdoms / AI factions as gameplay equals to players** | "Always have something to fight" convention. | Competes with player-driven politics; muddies the geopolitical narrative. | NPCs are subjects, garrisons, peasants, bandits, monsters — never lords. Player politics fills the strategic layer. |
| **Daily login rewards / FOMO timed events** | Mobile/F2P retention convention. | Mismatches async-friendly adult positioning. | Persistent world is its own reward; weekly cooperation events run on real-world weekly cadence. |
| **"Hard reset" wipes / seasonal servers** | FH war-cycle / Path of Exile / Diablo convention. | Erases the dynastic-persistence promise. CK persistent identity must survive. | Single eternal world. Possibly *historical phases* (era progression) instead of wipes. |
| **First-person/over-the-shoulder camera modes** | "Immersion" requests. | Mismatches engine, asset pipeline, and design philosophy. | Top-down 2D only with smooth zoom. |
| **Player-built skyboxes / climate modding** | Sandbox creativity request. | Out of scope; opens cheating surface. | DM Destiny Points cover localized environmental events. |
| **Achievement/badge meta-game** | MMO convention. | Distracts from emergent dynastic narrative. | Renown, titles, and recorded historical events serve this role intrinsically. |

---

## Feature Dependencies

```
TECHNICAL FOUNDATION (must come first)
[Rust ECS + SoA] ──required-by──> [millions-entity scale]
[Azgaar import pipeline] ──required-by──> [World & map] ──required-by──> [Influence maps]
                                                       ──required-by──> [Fief construction grid]
[Postgres + Redis + locks] ──required-by──> [Persistent inventories]
                                          ──required-by──> [Async play, Home Anchoring]
[Deterministic lockstep network] ──required-by──> [Macro combat sync]
                                              ──required-by──> [Anti-cheat verification]
[ECW distributed workers] ──required-by──> [Scale target]
                        ──required-by──> [Dynamic load balancing at borders]

IDENTITY LAYER
[D&D stat sheet ECS components] ──required-by──> [Modifier system]
                                              ──required-by──> [Derived attributes (HP, carry, init)]
[3-trait personality matrix] ──required-by──> [Offline AI determinism]
                            ──required-by──> [Stress system]
                            ──required-by──> [Diplomatic dialogue modifiers]
[Culture-Markov name generator] ──required-by──> [Character creation]
[UUID-decoupled identity] ──required-by──> [Character creation]
                         ──required-by──> [Chat / trade / siege addressing]

VISUAL LAYER
[Top-down 2D tokens] ──required-by──> [Macro zoom legibility]
[Heraldry shader (grayscale mask + RGB enamels)] ──required-by──> [Heraldry designer]
                                                 ──required-by──> [NPC livery propagation]
[Heraldry designer] ──requires──> [Knighthood rank achievement]
                   ──requires──> [Dynastic surname unlock]
[2D normal maps] ──required-by──> [Dynamic torch/fire lighting]
[Postprocess VFX shaders] ──required-by──> [Weather/magic/atmosphere]

COMBAT LAYER
[Zoom-defrag sprite consolidation] ──required-by──> [Macro/micro hybrid]
[Tick-based initiative] ──required-by──> [Tactical sub-map combat]
[Blind tactical allocation] ──required-by──> [Tactical sub-map combat]
[Flow fields + boids] ──required-by──> [Mass tactical movement]
[Tactical sub-map] ──required-by──> [Sieges (any depth beyond auto-resolve)]
[Macro army-as-token] ──required-by──> [Strategic-layer warfare]

ECONOMY LAYER
[Streaming logistics (physical transport)] ──required-by──> [Trade caravans]
                                          ──required-by──> [Frontier supply / attrition]
                                          ──required-by──> [Fief building (raw → processed)]
[RimWorld priority matrix] ──required-by──> [Fief NPC labor automation]
                          ──requires──> [Fief construction grid]
                          ──requires──> [NPC peasant entities with skills/passions]
[Markets / order books] ──required-by──> [Artisan/Trader role viability]
[Workshop rental] ──required-by──> [Artisan/Trader role in lord-owned cities]

POLITICAL LAYER
[Influence map territorial sovereignty] ──required-by──> [Territory claim]
                                       ──required-by──> [Faction borders]
[Influence map] ──requires──> [Castle/tower entities as influence sources]
[Feudal contracts] ──required-by──> [Vassalage]
                  ──requires──> [Player-to-player diplomacy state machine]
[Tyranny meter] ──required-by──> [Contract unilateral changes]
               ──required-by──> [Rebellion faction formation]
[Hooks / intrigue] ──required-by──> [Contract changes without tyranny]
[Council rights / mint rights] ──required-by──> [Contract negotiation depth]
[Dynastic inheritance] ──requires──> [Heir designation]
                      ──requires──> [Heraldry/surname (knighthood)]

MORTALITY LAYER
[PK incapacitation] ──requires──> [Home Anchoring respawn point]
[New Life Rule amnesia] ──required-by──> [PK info hygiene]
[Status-multiplier life-pool] ──required-by──> [Dynastic rotation]
                              ──requires──> [Status/title system]
[CK permanent death] ──required-by──> [Dynastic reincarnation via heir]
[Backdown breach] ──requires──> [Surrender / tribute contracts]
                  ──requires──> [Feudal contract system]

MAGIC LAYER
[Ritual magic] ──requires──> [Soul Corruption stat on character]
              ──requires──> [Real resource sacrifice (silver/grain/relics/NPCs)]
[Backlash on interruption] ──requires──> [Tactical sub-map (interrupt detection)]
[Weather/structural/utility spells] ──requires──> [Influence map (regional bind)]
                                    ──requires──> [Weather shader controllable from server]

ASYNC LAYER (THE FRANCHISE-DEFINING SYSTEM)
[Home Anchoring invulnerability] ──requires──> [Anchor-point entity (rented room, owned home, fief residence)]
                                ──requires──> [Persistent identity]
[Offline AI roles] ──requires──> [Personality matrix (deterministic behavior)]
                  ──requires──> [Role templates (shopkeeper / garrison / quest-giver / mercenary)]
[Template-driven quest generation] ──requires──> [Quest system with escrow]
                                  ──requires──> [Server-side objective validation]
[Async battle scheduling] ──requires──> [Persistent action queue]

ROLE LAYER (asymmetric players)
[Lord role] ──requires──> [Fief grid + priority matrix + feudal contracts + influence map]
[Adventurer/Mercenary role] ──requires──> [Contract / quest system + tactical combat + renown stat]
[Artisan/Trader role] ──requires──> [Workshop rental + caravan system + markets + streaming logistics]
[Soldier of the Line role] ──requires──> [Sworn-service contract subtype + standing army payroll]

COMMUNITY/META LAYER
[DM/GM mode] ──requires──> [Destiny Points resource economy]
            ──requires──> [Quest injection API]
            ──requires──> [Environmental event hooks (weather, plague, winter)]
            ──requires──> [NPC horde pathing using existing flow fields]
            ──requires──> [Elected/appointed moderator status]
[Weekly cooperation events] ──requires──> [Server-wide goal tracking]
                            ──requires──> [DM API or scheduled scripts]
[Player-authored quest tools] ──requires──> [Quest editor UI + escrow + validation]
[Heraldry sharing] ──requires──> [Heraldry designer + public library + adoption opt-in]
```

### Key Dependency Notes

- **Home Anchoring depends on persistent identity AND personality matrix AND role templates AND anchor-point entities.** It is the single most cross-cutting differentiator and cannot be parallel-built; it must come after identity, persistence, and basic AI.
- **Heraldry designer depends on the knighthood rank trigger and the shader pipeline.** Implies the rank/title progression system is a prerequisite.
- **Tactical sub-map enables far more than combat**: it gates magic Backlash detection (need interrupt resolution), sieges (need wall topology), and proper Mount & Blade-feel combat. The entire competitive wedge against CK3 routes through this.
- **Streaming logistics is upstream of every economic role.** Without physical transport, Artisan/Trader is just a menu UI.
- **Influence maps are upstream of all territorial politics.** Without them, claims and borders are paperwork. Required before contracts have geographical meaning.
- **Personality matrix is upstream of offline AI determinism.** Home Anchoring's "your character keeps trading" promise depends on personality-driven decision logic.
- **The Knighthood threshold is a *progression* gate, not a system.** It produces no code on its own, but UI and entitlement checks branch on it throughout heraldry, succession, and contract eligibility.

---

## MVP Definition

The roadmap in `Planning/design.md` already prescribes a 6-phase progression. This MVP scoping mirrors that but explicitly classifies what's *user-facing valuable* at each step versus pure tech proof.

### Phase 1-2 (Technical MVP — Not Public)

Not user-facing. Establishes the technical possibility.

- [x] Rust ECS + SoA + archetype storage
- [x] Azgaar import pipeline
- [x] Postgres + Redis + locks
- [x] Deterministic lockstep network
- [x] Spatial partitioning (flat grid + quadtree + Voronoi)
- [x] ECW topology proof-of-concept

**Validation:** can simulate N entities at target tick rate. No game yet.

### Phase 3-4 (Alpha — First Playable)

User-facing minimum viable game. Focus: prove the combat differentiator and territorial loop.

- [ ] Top-down 2D client with token rendering — **table stakes**
- [ ] Character creation (Markov name + 3 traits + 6 stats) — **table stakes**
- [ ] Zoom-defrag macro↔micro combat — **differentiator**
- [ ] Tick-based initiative + blind allocation — **differentiator**
- [ ] Flow fields + boids tactical movement — **table stakes (mass combat)**
- [ ] Influence-map territorial control — **differentiator**
- [ ] RimWorld priority matrix (basic 4-5 labor types) — **differentiator**
- [ ] Fief grid building (basic — granary, barracks, wall, lumber) — **table stakes**
- [ ] PK incapacitation + Home Anchor respawn — **table stakes**
- [ ] Heraldry shader + designer (commoner = gray, knight = colored) — **differentiator**
- [ ] Basic chat (regional + party text) — **table stakes**
- [ ] Tutorial / new-player guidance — **table stakes**

**Validation:** 50v50 micro-tactical battles run smoothly; territory changes hands; players come back next day.

### Phase 5 (Beta — Political Layer)

Differentiation layer goes live.

- [ ] Vassalage / feudal contract system — **differentiator**
- [ ] Tyranny meter + rebellion factions — **differentiator**
- [ ] Status-multiplier life-pool + CK + dynastic heir — **differentiator**
- [ ] Streaming logistics (physical caravans, processed-good chains) — **differentiator**
- [ ] Markets / order books in towns — **table stakes**
- [ ] Asymmetric roles (Lord / Adventurer / Artisan / Soldier of the Line) — **differentiator**
- [ ] Offline AI roles (shopkeeper / garrison / quest-giver / mercenary) — **differentiator (the moat)**
- [ ] Hooks / intrigue subsystem — **differentiator**
- [ ] DM/GM mode with Destiny Points — **differentiator**
- [ ] Player-authored quest templates — **differentiator**
- [ ] Stress system + personality-driven AI decisions — **differentiator**
- [ ] Player report / moderation pipeline — **table stakes**
- [ ] Colorblind palette / accessibility pass — **table stakes**

**Validation:** Real players form real vassalage chains; a dynasty falls and an heir succeeds; the economy has price discovery; an offline player's shop sells things.

### Phase 6 (Launch — Scale + Ritual + Polish)

Final layer. All systems live. Massification proven.

- [ ] Ritual magic system (Soul Corruption + sacrifices + Backlash) — **differentiator**
- [ ] Weekly cross-faction cooperation events — **differentiator**
- [ ] Async battle scheduling / queue-ahead operations — **differentiator**
- [ ] Heraldry sharing / chivalric orders — **differentiator**
- [ ] Sieges with full wall topology and breach mechanics — **table stakes (full feature)**
- [ ] Naval (if any rivers/coast meaningful in Eryndor) — **table stakes (deferred OK if landlocked)**
- [ ] Weather/day-night gameplay effects fully wired — **table stakes**
- [ ] Spectator mode / battle replay — **table stakes (retention multiplier)**
- [ ] ECW horizontal scale to launch target — **table stakes**

### Add After Validation (v1.x)

- [ ] Advanced intrigue (assassination plots, double agents) — depth, not breadth
- [ ] Religious systems / heresy / pilgrimage — adds CK3-style narrative depth
- [ ] Trade companies / merchant guild charters — formalize Artisan/Trader collectives
- [ ] Mercenary company brands — formalize Adventurer collectives
- [ ] Era progression / historical phases — alternative to wipes
- [ ] Mod support / modding API — community longevity

### Future Consideration (v2+ or never)

- [ ] Mobile companion app (read-only world viewer) — only if community demands
- [ ] Voice chat (only if community demands AND moderation tooling matures)
- [ ] Naval combat depth (if a map with significant water is added)
- [ ] Second world server / shard (only if one server saturates)

---

## Feature Prioritization Matrix

P1 = launch-critical; P2 = should-have, post-Phase-6; P3 = nice-to-have, future.

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Home Anchoring + offline AI roles | HIGH | EXTREME | **P1** (the moat) |
| Zoom-defrag macro↔micro combat | HIGH | EXTREME | **P1** (the wedge) |
| Streaming logistics economy | HIGH | HIGH | **P1** |
| Feudal contract / vassalage system | HIGH | HIGH | **P1** |
| Influence-map territorial sovereignty | HIGH | MEDIUM | **P1** |
| RimWorld priority matrix | HIGH | MEDIUM | **P1** |
| Heraldry shader + designer + knighthood gate | HIGH | MEDIUM | **P1** |
| Asymmetric mortality (PK/CK + life-pool) | HIGH | HIGH | **P1** |
| Asymmetric roles (4 archetypes) | HIGH | HIGH | **P1** |
| Ritual magic system | MEDIUM | HIGH | **P1** (defines tone) |
| DM/GM mode | MEDIUM | HIGH | **P1** (content scalability) |
| Character creation (Markov + traits + stats) | HIGH | LOW | **P1** |
| Tick-based initiative tactical combat | HIGH | HIGH | **P1** |
| Blind tactical allocation | MEDIUM | MEDIUM | **P1** |
| Persistence + anti-rollback | HIGH | HIGH | **P1** |
| Anti-cheat / server authority | HIGH | HIGH | **P1** |
| Tutorial / onboarding | HIGH | MEDIUM | **P1** (EVE lesson) |
| Colorblind / accessibility | MEDIUM | MEDIUM | **P1** |
| Text chat (regional/party/guild) | HIGH | LOW | **P1** |
| Player report / moderation | HIGH | MEDIUM | **P1** |
| Markets / order books | HIGH | MEDIUM | **P1** |
| Weekly cooperation events | MEDIUM | MEDIUM | **P1** |
| Async battle scheduling | HIGH | HIGH | **P1** |
| Player-authored quest templates | MEDIUM | MEDIUM | **P1** |
| Spectator / replay mode | MEDIUM | MEDIUM | **P2** |
| Heraldry sharing / orders | MEDIUM | LOW | **P2** |
| Mentorship / referral system | MEDIUM | LOW | **P2** |
| Advanced intrigue (assassinations etc.) | MEDIUM | HIGH | **P2** |
| Religious / heresy systems | MEDIUM | HIGH | **P2** |
| Trade company / merchant guild formalization | MEDIUM | MEDIUM | **P2** |
| Mod support / modding API | MEDIUM | HIGH | **P2** |
| Naval combat depth | LOW (depends on map) | HIGH | **P3** |
| Voice chat | LOW | MEDIUM | **P3** |
| Mobile companion app | LOW | HIGH | **P3** |
| Era progression / historical phases | MEDIUM | EXTREME | **P3** |

---

## Competitor Feature Analysis

This matrix shows where The Marches' positioning sits relative to nearest neighbors. The pattern is: each competitor solves one or two of these brilliantly, none solve the combination.

| Feature | Foxhole | EVE Online | CK3 | M&B II | RimWorld | Wurm / LiF / MO2 | **The Marches** |
|---------|---------|------------|-----|--------|----------|------------------|-----------------|
| Persistent shared world | Yes (war-cycles) | Yes (eternal) | No (single-player) | No (single-player) | No | Yes | **Yes (eternal, dynastic)** |
| Real streaming logistics | **Yes (gold standard)** | No (instant warp) | No (abstract) | No (abstract caravans) | Local only | Partial | **Yes** |
| Feudal vassalage contracts | No | No (corp/alliance only) | **Yes (gold standard, single-player)** | Light | No | No | **Yes (multiplayer real-time)** |
| Tactical zoom-in combat | No (always tactical) | No (abstract) | No (abstract) | **Yes (gold standard, single-player)** | Local only | Real-time PvP | **Yes (zoom-defrag from macro)** |
| Mount & Blade-style recruitment | No (everyone is a soldier) | No | Light | **Yes (gold standard)** | No | Local hire | **Yes** |
| RimWorld-style priority matrix | No | No | Light (council) | No | **Yes (gold standard)** | No | **Yes (fief scale)** |
| Offline-safe play | No (war never stops) | Partial (skill training only) | N/A (paused) | N/A (paused) | N/A | **No (biggest weakness)** | **Yes (Home Anchoring — differentiator)** |
| Offline character as NPC | No | No | No | No | No | No | **Yes (unique)** |
| Heraldry as gameplay privilege | No | No (corp logos free) | Yes (cosmetic) | Light | No | No | **Yes (knighthood gated)** |
| Dynastic permadeath + heir | No | No (clone resurrection) | **Yes** | No | No | No | **Yes (status-multiplier)** |
| New Life Rule / amnesia | No | No | N/A | N/A | N/A | Some servers | **Yes (PK only)** |
| Ritual-only magic | No (no magic) | No (no magic) | Light (faith/witchcraft DLC) | No | No | Varies | **Yes (low-fantasy ritual)** |
| Asymmetric player roles | Light (logi vs frontline) | **Yes (gold standard, emergent)** | No | No | N/A | Partial | **Yes (designed)** |
| Async battle scheduling | War cycle is the schedule | No | N/A | N/A | N/A | No | **Yes (per-siege)** |
| DM/GM live content | No (CCP-only events) | CCP Live Events | No | No | No | No | **Yes (community DM elected)** |
| Influence-map sovereignty | Cell capture | Sovereignty system | De jure provinces | No | No | Claims | **Yes (radial decay)** |
| Anti-griefing for offline | N/A (no offline) | Asset Safety | N/A | N/A | N/A | **Major failing** | **Solved (Home Anchoring)** |
| Top-down 2D / token aesthetic | No (3D iso) | No (3D space) | 3D map | 3D | **Yes (similar)** | 3D | **Yes (board-game tokens)** |
| Magic-as-DPS combat | N/A | N/A | N/A | N/A | N/A | Some yes | **Deliberately NO** |
| Pay-to-win | No | Contested (PLEX) | DLC | No | No | Skin/server fees | **Deliberately NO** |
| Mobile client | No | Yes (limited) | No | No | No | No | **Deliberately NO (post-launch)** |
| Voice chat | Third-party | Third-party | N/A | N/A | N/A | Third-party | **Deliberately NO (Phase 1-6)** |

### Strategic Position Summary

The Marches is positioned in the gap between **CK3 (great single-player feudal sim, no real-time multiplayer)** and **EVE Online (great multiplayer geopolitics, no feudal granularity)**, while borrowing **Foxhole's logistics gravity**, **M&B's tactical recruitment / progression**, and **RimWorld's UI for delegation**. The Home Anchoring + asymmetric mortality combo solves the *single most cited* weakness in the existing sandbox-MMO category (Wurm/LiF/MO2's offline griefing problem). No competitor occupies this combined position.

---

## Risk Flags for Roadmap

Categories where the research surfaced concerns the roadmap should respect:

1. **Home Anchoring offline AI is the biggest unsolved technical-design problem** in the project. No competitor has shipped it. Personality-matrix-driven AI for thousands of concurrent offline players is research-grade. Recommend explicit prototype milestone in Phase 5 with kill-switch criteria. **EXTREME complexity.**

2. **Zoom-defrag combat is the most novel technical bet.** Macro-token to micro-soldier transition with authoritative server handoff has no clean precedent at MMO scale. Recommend Phase 3 (per design.md) get a dedicated risk-reduction spike before declared complete. **EXTREME complexity.**

3. **Asymmetric role viability requires economic balance loops** the team has never tested. If Lord is more fun than Artisan, the role design collapses. Recommend Phase 5 include a real-money-equivalent rate-of-return analysis per role and tuning iteration. **HIGH complexity, HIGH design risk.**

4. **DM/GM mode invites abuse.** Even with Destiny Points, elected moderators in EVE/online communities have damaged trust before. Recommend explicit audit log + rollback authority + community appeal process. **HIGH complexity, HIGH moderation risk.**

5. **Tactical sub-map performance at 500v500 (PROJECT.md target).** Even with flow fields and SoA, micro-tactical with 1000+ unit AI per battlefront, while macro-world continues, is GPU-and-CPU intensive. Recommend dedicated stress-test milestone with hard fallback to lower unit caps. **HIGH complexity.**

6. **CK3 vassal-contract pattern is single-player turn-based.** Real-time multiplayer negotiation UX is a fresh design problem. Recommend prototype with 3-5 players in alpha before committing to UI. **MEDIUM-HIGH complexity.**

7. **Magic as Backlash-on-interrupt** requires interruption detection on the tactical sub-map. Dependency is real and binds magic ritual scope to Phase 6 or later, depending on tactical layer maturity. Note in roadmap.

8. **Colorblind accessibility** for heraldry must be designed in from the start of the shader system, not bolted on. Adding a pattern channel (stripes/quarters/charges) to the grayscale mask later is harder than designing it in upfront.

9. **New player onboarding is the EVE-lesson chasm.** A feudal MMO with 9+ interlocking systems CAN feel impossible to new players. Recommend tutorial design start during Phase 4 (not Phase 6), and consider an AI-guided onboarding (per EVE's 2026 Aura Guidance approach).

10. **Server wipe vs eternal world** decision should be made *before* Phase 5 dynasty mechanics ship. Switching later is destructive to player trust. Recommend "eternal world with era transitions" as the design contract.

---

## Confidence Assessment

| Area | Confidence | Reason |
|------|------------|--------|
| Table stakes classifications | HIGH | All verified against multiple shipped competitor titles. |
| Anti-feature classifications | HIGH | Cautionary tales (MO2/LiF/Wurm offline griefing) are well documented in player forums and reviews. |
| Differentiator viability | MEDIUM | Several differentiators (Home Anchoring offline AI, zoom-defrag combat at MMO scale, DM Destiny Points) have no shipped precedent. They are *plausible* but not *proven*. |
| Dependency mapping | HIGH | Derived directly from PROJECT.md and design.md; cross-checked against feature definitions. |
| MVP scoping | MEDIUM | Phase mapping follows design.md roadmap; minor adjustments may emerge once Phase 1 reveals actual implementation velocity. |
| Complexity ratings | MEDIUM | Estimates calibrated to "solo/small team" per PROJECT.md; actual costs depend on Rust ECS familiarity and shader expertise. |
| Competitive analysis | HIGH | Each competitor verified via web search and personal knowledge cross-check. |
| Accessibility flags | HIGH | Industry-standard 2026 expectations; colorblind support specifically critical due to heraldry-color-as-faction-signal. |

---

## Sources

- [Foxhole: Persistent War MMO — PC Gamer 2024-2025 Airborne update coverage](https://www.pcgamer.com/games/mmo/foxhole-the-brilliant-mmo-that-simulates-a-persistent-war-gears-up-to-add-airplanes-in-2025/)
- [Foxhole 1.0 launch retrospective — Games Press](https://www.gamespress.com/en-US/After-5-Years-Massively-Multiplayer-War-Game-Foxhole-Launches-Into-10)
- [Official Foxhole Wiki](https://foxhole.wiki.gg/)
- [Mortal Online 2 offline protection community thread](https://mortalonline2.com/forums/threads/lack-of-offline-protection-will-cost-the-game.1149/page-2)
- [Mortal Online 2 review — MMORPG.com](https://www.mmorpg.com/editorials/mortal-online-2-review-in-progress-2000124176)
- [Wurm Unlimited griefing discussion — Steam](https://steamcommunity.com/app/366220/discussions/0/483368526568011497/)
- [Wurm vs Life is Feudal PvE comparison — twoloversgaming](https://twoloversgaming.wordpress.com/2020/03/09/wurm-versus-life-is-feudal-pve-style/)
- [CK3 Feudal Contract & Vassals Guide — GameWatcher](https://www.gamewatcher.com/news/crusader-kings-3-feudal-contract-vassals)
- [CK3 Vassal Contract modification guide — Game Rant](https://gamerant.com/crusader-kings-3-how-to-modify-vassal-contracts-guide/)
- [CK3 Subjects mechanics — Paradox Wiki](https://ck3.paradoxwikis.com/Subjects)
- [Teaching Paradox: CK3 Rascally Vassals — ACOUP](https://acoup.blog/2022/09/23/collections-teaching-paradox-crusader-kings-iii-part-iia-rascally-vassals/)
- [EVE Online onboarding update — VentureBeat 2021](https://venturebeat.com/2021/09/14/eve-online-emphasizes-new-player-accessibility-with-newest-update/)
- [EVE Online Aura Guidance new-player AI — Massively Overpowered 2026-02](https://massivelyop.com/2026/02/17/eve-online-has-begun-testing-an-optional-ai-driven-guidance-system-to-help-newbie-retention/)
- [EVE Online new player retention analysis — The Ancient Gaming Noob](https://tagn.wordpress.com/2019/06/23/is-new-player-retention-fixable-in-eve-online/)
- [Mount & Blade II Bannerlord recruitment guide — Green Man Gaming](https://www.greenmangaming.com/intel-feature/taleworlds/bannerlord-army-management/)
- [Bannerlord Veterans Respect perk — Fextralife](https://mountandblade2bannerlord.wiki.fextralife.com/Veterans+Respect)
- [Bannerlord troops & upgrade guide — Fextralife](https://mountandblade2bannerlord.wiki.fextralife.com/Troops)
- C:\Users\felix\Documents\The Marches\.planning\PROJECT.md (project vision and active requirements)
- C:\Users\felix\Documents\The Marches\Planning\design.md (full 372-line design document covering 13 system areas)

---

*Feature research for: The Marches — massive feudal MMO simulator*
*Researched: 2026-05-27*
