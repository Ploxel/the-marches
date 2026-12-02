# Economy, resources and races — decisions (user, 2026-12-01)

## Resources
- **One natural resource per casilla** (some have none), balanced overall. What you build adds production
  (e.g. an orchard plus an extra of grain), so a casilla can end up with several outputs. Taking a town takes its
  farms — the ones not burned.
- **Top bar**: Gold, Food, Materials, Mana (and Population alone if useful). Each bar expands to show every resource
  in it, each with its own market price. **Valuables are economy-only** (shown in the economy window, not the bar).
  **Levies** move to the army window; **population** lives in each town's window and the realm window.
- **Coin metals** (copper, silver, gold) are minted into gold: each mint adds coin and a share of inflation.
  Inflation hurts the monthly balance (not prices of everything); it falls slowly with time, events and (later)
  council decisions. Gold stays the single currency — no deep monetary sim.
- **Mines deplete** by vein size *and* extraction rate; prospecting (an action with a cost, mostly in hills and
  mountains) can find new veins. Mining without minting is a way to bank gold without inflation.
- **Discovery**: in the exploration scenario resources appear as land is explored; the fog covers the map until you
  explore it or open diplomatic relations with its owner. Multiplayer starts on an almost fully settled world.
- **Unequal but balanced**: whole regions lack some resources, so trade with outsiders matters.
- Improvements (orchard, vineyard, fishery…) are limited by climate/biome.
- Valuables give prestige as well as trade income.

### Resource list (icons being drawn by the user)
- **Food** (one bar): grain, rice, livestock, sheep & goats, fish, game, fruit & olives, vines, honey, deep mushrooms.
- **Materials**: timber, stone, clay, iron, tin & lead, hemp & flax, pitch & resin, leather.
- **Coin**: copper, silver, gold.
- **Valuables**: salt, wool, wax, furs, dyes, spices, incense, silk, amber, pearls, gems, marble, ivory, horses.
- **Fantasy**: mithril, star iron, mana crystals, elderwood, moonsilver, runestone, spirit herbs, obsidian &
  deepglass, beast remains (scales, dragonbone). *(Griffin/wyvern eggs dropped.)*

## Markets and food
- **Several markets (EU5 model)**, each centred on a great city; regions drawn from geography; the centre passes
  to the next great city or to whoever conquers it. Start with routes, grow into EU5 markets (needed once
  valuables trade).
- **Food in 3 layers** (town granary → regional store → market). **Built 2026-12-02** (`food.ts`, `markets.ts`):
  the "regional" layer is the realm's stores; a unit of food feeds a person for a month; food grown = people ×
  1.15 × harvest/weather/levies, capped by what the land holds (×1.3) so burned fields starve a full town;
  granary 3 months (+1/level), realm stores 1.5 months; surplus sold at 70 % of the market price, shortfall bought
  at +30 %; famine kills 12 %/month of the unfed. Markets: ~18 regions (spacing √(land/14)), prices
  √(region's share of buyers / share of supply) softened, clamped 0.4–2.5; food price from eaten/grown (6-month
  average)^1.5. **Market profit by influence** (user 2026-12-02): 15 % of a market's trade is split by influence
  shares (people in the region, towns ×2, development; the market town's holder +50 % of the others') — 80 %
  influence takes 80 % of the profit; shown as a bar. Next: caravans between markets, mints, depletion.

## Expenses (user 2026-12-02, later)
- More running costs as the game deepens: fortress upkeep rising with level (castles already cost 1.5/month,
  +50 % per level above 1), roads cost upkeep but bring trade (net effect to watch), garrisons, court, buildings.
  Balance once the economy is played: costs should make choices bite, not just drain gold.

## Population limits (user 2026-12-02, to do later — realistic, after Malthus)
- Today hunger comes only from war, sieges and cold winters. Later: **Malthusian checks** — growth presses on
  food; crowding, poor harvests and trade links breed **disease and plague** (worse in dense, hungry, connected
  towns; plague travels along trade routes and armies); "preventive checks" (later marriage, fewer births) when
  food per head falls. Study Malthus's *Essay on the Principle of Population* and economic history of famines
  (crop failures, prices, hoarding, war requisitions) before designing it. Revisit when the world is fuller.
- **Armies** carry supply wagons with their own stock, refilled along supply routes from your towns; foraging in
  enemy land is allowed and devastates it. Weapons are paid in gold (simulated purchase), not resources.
- **Estates**: peasants, burghers, clergy, nobles, with needs that feed revolts (race-specific estates later).
- Produced goods in towns (iron → weapons, wool → cloth): later — on the roadmap.

## Expansion
- Settlers, conquest and passive town spread are enough. Passive spread takes only free land; pressure on others'
  land waits for cultures. Voluntary vassalage already exists.

## Weather visuals
- Realistic drifting clouds; animated rain and lightning; snow that settles on the land; big weather events
  (blizzards closing passes, floods, droughts) with warnings.

## World and scenarios
- **Start year 100** of a new era named after a cataclysm (name + abbreviation to choose).
- **Two scenarios**: *Exploration* (little settled, fog and discovery) and *Kingdoms* (settled world, fixed realms
  with the user's lore — "coming soon" in the new-game screen for now).
- Lore by the user; new continents generated by the user in Azgaar.

## Races
- **Population by race and faith** (user 2026-12-02, later — mostly for multiplayer): the population chart of a
  town or realm splits by race and religion. Some races can have children together: half-elves, half-orcs,
  half-halflings and so on — each mix with its own name and some abilities of its own. Design with the lore.
- **Humans** (standard), **Elves**, **Dwarves** (also the engineers and inventors — there are no gnomes),
  **Orcs & Goblins** (one origin, usually allied: a "zerg rush" — few settlements, huge populations, living off
  plunder; hard to play and hard to live next to), **Halflings**, **Drow** (dark elves).
- Later or lore-only: **Undead** (isolated, lore first), **Infernals** (if a hell biome comes).
- Not in this world: gnomes, beastfolk, lizardfolk, merfolk; giants/ogres not for now.
