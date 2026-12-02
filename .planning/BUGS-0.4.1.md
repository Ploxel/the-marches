# Debug session — 2026-12-02 — bugs for 0.4.1, plan for 0.4.2

Branch `ccr-f3e2828c-qrt4h4` at `7102baf`. **v0.4.1 = everything built after v0.4.0 (food, markets, caravans, supply, coin, AI, windows, names — see `CHANGELOG.md` [Unreleased]) + the fixes below** (user, 2026-12-02).

## How this was checked

| Check | How | Result |
|---|---|---|
| State consistency | `tools/debug/invariants.debug.test.ts`: 4 seeds × 8 years, ~40 checks every month (NaN / negatives, cached totals vs real, capitals, dead realms in wars / pacts / titles / occupations, orphan regiments and commanders, market shares, battles, armies) | **1 failing check** (B1); everything else clean |
| Save / load | `tools/debug/savelong.debug.test.ts`: 2 seeds, save at 3 years, load, play both on for a year and compare every subsystem every day | **Identical** — no divergence |
| Data growth | `tools/debug/growth.debug.test.ts`: 10 years | Save 4.9 → 5.1 MB, flat; no runaway lists |
| Edge cases | `tools/debug/edge.debug.test.ts` | Kingdom cap (B5); dead realms leave nothing behind |
| Browser | Playwright: spawn by click, 3 years, every rail window (15), every map mode (13), 68 cell windows × 4 tabs, 40 realm windows, diplomacy, raise army, men-at-arms, outliner, speed 3/4/5, zoom, game menu | **0 page errors**; speed below label (B4) |

Run the debug tools with: `npx vitest run --config vitest.debug.config.ts [file]` (they are not part of `npm test`).

Severity: **High** wrong results players will see · **Medium** wrong in some cases or invisible but unsound · **Low** cosmetic, rare or housekeeping.

---

## Bugs (fix in 0.4.1) — **fixed in v0.4.1** except B5 (v0.4.2)

### B1 — High — Army size goes stale when regiments reinforce in the field
- **Seen:** the invariant "army size = levies + regiments" failed ~200 times per 8-year run, on every seed. Example: army size 374, but levies 254 + regiments 139 = 393.
- **Cause:** `militaryTick` (`src/sim/game/actions.ts`) refills regiments that march with an army (half pace on own land) but never calls `recountArmy`.
- **Effect:** everything that reads `army.size` is wrong after reinforcement: the number on the map and outliner, supply limit and attrition, food eaten, upkeep, the AI's strength estimates (attack / avoid), assault and siege checks. Battles use the real regiment sizes, so a fight can go differently from what the player and the AI expected.
- **Fix:** call `recountArmy` for each army whose regiments grew (once per army per day). Add the invariant as a regular test.

### B2 — Medium — A town counts as besieged by any foreign army, even at peace
- **Where:** `foodTick` in `src/sim/game/food.ts` — `besieged` takes every army standing in a town it doesn't own, with no war check.
- **Seen:** 1 of 160 checks in a 10-year run. Rare now, but allies, armies crossing with access and the liege's armies in a vassal's town all count.
- **Effect:** that town is "cut off" for the month: it lives on its granary only (25 % harvest), no realm stores, no market; it can starve.
- **Fix:** only armies at war with the town's owner (and not routed) besiege.

### B3 — Medium — `npm test` runs the probe files
- **Where:** `vitest.config.ts` includes `tests/**/*.test.ts`, so the nine committed `tests/sim/*.local.test.ts` probes run too, some for minutes.
- **Effect:** the suite takes ~100 s+ and 60 s timeouts fired under load (holdings, diplomacy) during this session.
- **Fix:** exclude `**/*.local.test.ts` in the config, delete the stale probes (`probe*.local`, `findshort`, `namesample`, `namespace`; keep `names.local` as the samples writer, or move it to `tools/debug`).

### B4 — Medium — Speed 5 is a third of what its label says; the simulation is heavy
- **Seen (headless Chromium, software GL):** speed 3 = 0.13 days/s (label: 0.33), speed 4 = 1.2 days/s (label: 3), speed 5 = 10 days/s (label: ~30). Must be re-measured on real hardware; it may be the renderer.
- **Sim profile (Node, 6 years, seed 5):** total 26 s; economy 7.5 s (income and upkeep parts recomputed every day for every realm), bots 9 s, migration 2.4 s, navy 2 s.
- **Fix:** compute income / upkeep breakdowns weekly (or when something changes) and cache; profile the browser frame at speed 5; make the labels match what runs.

### B5 — Medium (blocks 0.4.2) — No more than 10 kingdoms
- **Seen:** `createGame(…, { kingdoms: 20 })` gives 10 kingdoms: the loop stops at the end of the fixed name list. `minors` has no cap (300 works).
- **Fix:** see the 0.4.2 plan (generated names and colours).

### B6 — Low — The interface writes into the simulation
- **Where:** the cell window's resource row calls `veinLeft`, which creates the vein's entry in `state.veins` the first time it is looked at.
- **Effect:** none on results (the value is the same hash either way), but what ends up in a save depends on which cells the player opened, and the UI should never write state.
- **Fix:** a read-only `veinPeek` for the UI.

### B7 — Low — AI "no way there" memory is only tidied by chance
- **Where:** `moveTo` in `src/sim/game/bots.ts` clears old entries of `state.aiNoWay` only when a march fails on a day divisible by 90.
- **Seen:** 4 entries after 10 years — harmless today, unbounded in principle.
- **Fix:** tidy it in the weekly tick.

### B8 — Low — Army provisions are paid a month late
- **Where:** `supply.ts` buys food while `gold > 0` and adds it to a running monthly average that is paid with upkeep.
- **Effect:** a realm can keep buying while solvent and land in debt weeks later; the debt alert does not name provisions as the cause.
- **Fix:** pay provisions on purchase (and keep the average only for display), or block buying below a reserve.

### B9 — Low — Armies draw on a besieged or occupied capital's granary
- **Where:** `draw()` in `supply.ts` takes from the capital's granary with no check.
- **Fix:** skip it when the capital is occupied or besieged.

---

## Design gaps found (not bugs — decide)

- **D1 — Wilderness campaigns starve.** Foraging needs enemy land; supply lines reach 5 cells. With wars now reaching 10 cells across wild land, an army 6–10 cells out has only its 60 days of wagons. Option: forage unclaimed land at a low yield (hunting), or extend supply lines along roads.
- **D2 — Characters never age.** 516 of 516 characters alive after 10 years; they die only in battle, so succession almost never runs.
- **D3 — A passive player hoards gold.** About +360 gold a year with nothing built; new upkeep only bites when you expand.
- **D4 — Kingdoms rarely fight each other.** After 10 years only 13 % of the land is owned; kingdoms are 15+ cells apart, so their wars are mostly against minor lords. More kingdoms (0.4.2) and the Kingdoms scenario address this.

## Not covered in this session

Real GPU performance and the tablet build; playing by hand (right-click marches, drag, keyboard); battles and the battle view in the UI; navy; runs longer than 10 years; several wars at once for the player.

---

## 0.4.2 — choose how many kingdoms and minor lords

**Already there:** `GameOptions` has `kingdoms` (default 8) and `minors` (default 140); the new-game screen does not expose them.

1. **New-game screen:** two sliders — *Kingdoms* 0–24 and *Minor lords* 0–400 — with presets *Empty* (2 / 30), *Normal* (8 / 140), *Crowded* (16 / 300); optionally a seed field. Show a warning when the world gets crowded (start spots too close).
2. **Names and colours for any number:** use `src/sim/names` (`realmName`, with a culture per kingdom) for kingdoms past the hand-made list, and minor names from the same generators; colours spread by golden-ratio hue, kept away from the player's banner and from each other.
3. **Placement:** the minimum distance between kingdom starts shrinks with the count; minors keep ringing kingdoms (3 each) and the rest scatter; if no spot is left, place fewer and say so.
4. **Scale:** the AI's per-realm work (reach search, war scoring, roads) grows with the number of realms — profile with 24 / 400 before release; cap or stagger thinking if needed.
5. **Saves:** store the options with the match (and show them on the load screen).
6. **Tests:** 0, 1 and 24 kingdoms; 0 and 400 minors; start → 1 year without errors; save/load with non-default options.
