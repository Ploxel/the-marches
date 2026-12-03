# v0.6 "Realm Life" — Plan

Created 2026-12-03 (user, after playing the 534 scenario: "hay muchas cosas que me están echando para atrás… necesitas
echarle un buen vistazo de cómo diseñarlo para que no sea una puta basura"). Autonomous multi-hour run.

## Problem (measured, 534 scenario, Solaria, one year)

| Symptom | Cause |
|---|---|
| Nothing happens to an empire: ~450 vassals sit still | vassal opinion is ~+10..+25 for everyone, revolt needs < −25; no factions, no demands |
| Gold piles up (16K in a year, nothing to buy) | income ~1.4K/mo vs upkeep ~0.1K; no sinks at realm scale |
| The world is quiet (~60 events/year, the player sees 2) | no event system; only war/peace/settlement notices |
| Rulers never change | characters have no age; they die only in battle |
| Vassals' opinion does not matter | levies, tribute and loyalty ignore it |

## Design pillars

1. **Every vassal is a lever with a cost.** Keeping them happy costs gold, land or power; squeezing them pays but builds
   pressure that, past a threshold, becomes a faction and then a war. The player trades among these, never "maxes" them.
2. **Pressure is visible before it bites.** Opinion with a breakdown, faction power vs. the crown, a countdown before an
   ultimatum. No surprise civil wars.
3. **Time changes things on its own.** Rulers age and die; heirs can be children; a new reign is fragile.
4. **Gold buys stability or might, not nothing.** Gifts, feasts, mercenaries, buildings — each with a clear return.
5. **Events have choices, the AI takes the same ones.** One event engine for player (modal) and AI (weighted pick).
6. **Simulation stays deterministic and cheap.** All randomness through `state.rng`; monthly cadence; no per-day scans
   of 450 realms beyond what exists.

## Phases (each: sim + tests + UI + build + commit + publish)

### R1 — Lives: age, death, heirs, succession
- `Character`: `born` (tick), `house` (dynasty name), `heir?` link via `parent`. Optional fields (old saves load).
- Ages at start: rulers 20–60, knights 18–45. Mortality per month from a CK3-like curve (≈1 %/yr at 30, 5 % at 60,
  15 % at 75). Battle deaths unchanged.
- Each ruler gets 0–3 children over time (birth chance by age 18–45); the eldest is the heir (primogeniture).
- Death of a ruler: heir takes over (child → **regency**: stewardship halved until 16). No heir → best knight; none → new.
- **New reign**: every vassal −15 opinion "New ruler", fading over 5 years; that alone makes successions dangerous.
- Events: "X dies at 63. Y succeeds." for the player's bloc and great realms (feed `great`).
- UI: ruler age/heir in the realm window; portrait card shows age.

### R2 — Vassal opinion that matters
- New factors: **New ruler** (R1), **Gifts** (decaying memory), **Feast** (realm-wide, decaying), **Culture**
  (scenario: different culture −10), **Ambition** (big vassals, ≥ ¼ of the liege's strength: −10 … −25),
  **Crown at war and losing** (−10), **Liege's renown** (from wars won: +0..+15), base personality ±10 (stable per vassal).
- Opinion scales levies sent (CK3): share × clamp(0.5 + opinion/100, 0.25, 1.25) and tribute paid
  (≤ −30: tribute halved, "withholding").
- Interactions (player and AI): **Send gift** (gold ∝ vassal size → +opinion memory), **Hold feast**
  (gold ∝ realm size, +opinion to all vassals, once/yr), existing grant/revoke/obligation/absorb.

### R3 — Factions and civil war
- Monthly: each vassal with opinion < 0 may join a faction against its top liege:
  - **Independence** (leave the realm), **Lower obligations** (all members to Low), later **Claimant**.
- Faction power = Σ members' strength / liege's own strength. Over 80 % → **ultimatum** with a 3-month countdown.
- Player ultimatum: modal (Accept → demands applied; Refuse → civil war: all members on one side, independence or
  contract CB). AI liege: accepts if weaker, refuses otherwise.
- Peace outcomes: members freed / obligations lowered; crown wins → members' tyranny reset, ringleader loses a county.
- UI: Vassals window lists factions with power bar, members, countdown; alert when a faction ≥ 60 %.

### R4 — Event engine
- `events/` catalogue: id, scope (realm / county / ruler), weight(state, target), options with effects and AI weights.
  Fired monthly per realm at a low rate; player events open a modal (pauses), AI auto-picks.
- First set (12–16): plague outbreak (spreads along roads, kills, ends), bandits (rebel band in a poor county),
  peasant uprising (famine/unrest), bumper harvest, bad omen/comet, mine collapse, merchant loan offer (gold now, debt
  later), mercenary company offer, tournament (gold → renown + knight), vassal border dispute, heir education, ruler
  illness, pilgrims, wandering scholar (development), dragon/ogre sighting (lore flavour, harmless or costly).
- Chronicle shows world events of note; player events go to the modal and the log.

### R5 — Gold sinks at realm scale
- **Mercenary companies** (hire for gold up front + monthly; strong; disband at peace).
- **Court upkeep** grows with vassal count and rank (a kingdom's court costs).
- Gifts and feasts (R2); event costs (R4); AI crowns spend surplus on these instead of hoarding.

### R6 — Polish and speed
- Sim speed at 5×: profile and cut (target ≥ 40 days/s on the 534 map).
- Review pass with screenshots; fix what looks wrong.

## Progress (2026-12-03)
- R1 lives, R2 opinion: done (commit 0aeca1b and earlier).
- R3 factions + R4 events (13 events, shared choice engine): done (dbc1a2c).
- R5: done. Free companies (`mercs.ts`): a world pool (crowns/2, 4–12 bands, 1,000–2,500 men), hire = 4 months'
  upkeep, upkeep ×2 (no half pay in camp), outside the regiment cap and manpower, no reinforcement while hired, leave
  after a month unpaid, refill 5 %/month when free. AI crowns at war hire when gold > hire + 3 months + 150, join the
  army on their land (no extra army slot), dismiss at peace. Court +0.4/month per direct vassal.
  Measured (534, 2 years): AI crowns already spend income on armies (gold ~100–500); 3–4 bands hired at a time; the
  player's idle surplus is ~+500/month (Vellmar) — sinks are now choices (mercs, feasts, gifts, buildings), not taxes.
- R6 speed: 80 → 45 ms per sim day on 534 (12 → 22 days/s, pure sim; speed 5 asks 30). Vassal tax base cached
  monthly, vassal pass memo, one-pass blocOf + inBloc, stamp arrays in field searches. Bench: `perf534.local.test.ts`.
  Still heavy: weekly growth/tax over 33k cells (cap parts), AI pathing (commandArmies), migration, food.
- R6 world population (audit `pop534.local.test.ts`): the world lost ~5 %/year. Causes found and fixed:
  1. a vassal freed by independence became a "tribal" minor (cap ×0.2, growth ×0.35) → ~500K over cap died off;
     now only realms never sworn to a liege count as tribal (`Realm.sworn`, old saves: `vassalSince > 0`);
  2. vassal counts grew at the tribal rate (×0.35) — fixed by the same rule;
  3. excess over cap died at 1 %/day; now 0.3 %/day (about as fast as devastation heals);
  4. AI wars never ended (5 of 10 ran past 2 years at ±25..70): war weariness — after 1 year a lead ≥ 40 settles,
     after 18 months |ws| < 40 ends white, nothing outlasts 3 years; a crown rests 1 year after a war; a scenario
     opens with 120 days of calm.
  Result (2 years, full sim): people + levies 2.98M → 2.91M, flat after year 1; concurrent wars 16 → 6.
- Known, not fixed: scenario crowns start over their regiment cap (Vellmar 23/11), so Buy is disabled at start.

## Out of scope this run
Marriages/alliances by marriage, religions, culture conversion, claimant factions with pretenders' armies, council.

## Decisions log
- D-R1: primogeniture only for now (partition would shatter the scenario's realms on the first death).
- D-R2: opinion stays the single number; new factors plug into `vassalFactors`.
- D-R3: factions target the **top liege** only; dukes' own counts don't faction against dukes yet.
