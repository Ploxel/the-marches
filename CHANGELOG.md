# Changelog

All notable changes to the web prototype. Versions follow `.planning/VERSIONS-WEB.md`.

## [0.5.0] — 2026-12-02 — improvements on the land, and weather with consequences

### Added

- **Improve the land**: on a worked cell of yours (a town's own cell or its fields), build an **orchard, vineyard, fishery, pasture, lumber camp, quarry, mine, apiary or hunting lodge** (*Orders* tab, 50–140 gold, 45–120 days), each where the land suits it — terrain, climate, forest, coast or river. Built on its own resource it **works it 60 % harder** (a mine digs its vein faster too); built where the resource is something else, it **adds a second output** of its own kind (fish, fruit, timber, stone…), so a cell can yield two goods. Food improvements feed their town 15 % more. Each costs 0.4 gold/month (*Buildings* upkeep) and can be burned in a war. The AI improves its land too (about 60 improvements across the world after six years). Second outputs count in markets, prices and caravans.
- **Droughts**: some summers a broad region gets little rain — fronts there bring less of it, the land turns ochre on the map, and **harvests fall by up to half**. Wetlands and rainforests are spared; dry lands suffer most. Measured: 1–15 % of the settled land in drought in a given summer. An alert warns when your towns are in one.
- **Passes closed by snow**: a blizzard, or deep snow in bitter cold, shuts the way into and out of mountain cells; armies wait until it clears (roads don't open a pass).
- **Rivers in flood**: a storm or heavy rain above freezing floods a river or ford crossing; armies wait on the bank — unless a road's bridge carries them over.
- The army panel says when and why an army is held up; an alert lists your armies held by snow or floods, and the chronicle tells you when it happens.
- **Lightning** flashes in storms; zoomed in, signs mark closed passes, flooded crossings and towns in drought (one per patch of the map, so a storm doesn't bury it in icons).

## [0.4.2] — 2026-12-02 — your world, your size

### Added

- **Choose the size of your world** on the new-game screen: **Kingdoms 0–24** and **Minor lords 0–400** with two sliders, or the presets *Empty* (2 / 30), *Normal* (8 / 140) and *Crowded* (16 / 300). A note says what to expect (a quiet or a crowded continent; large worlds run slower). Your choice is remembered for the next game, and saved with the match.
- Kingdoms past the ten hand-made ones take **generated names** (from the name generators, a different culture for each) and **colours** spread around the colour wheel, away from your banner and from each other. Minor lords take generated names when the old name pieces run out.

### Fixed

- No more than 10 kingdoms could exist (the name list ran out) (B5).
- Minor lords left out when the good sites ran out: they now settle any open land, so all of them appear (even in a normal world about 20 used to be missing).
- A world set up with no kingdoms ended at once in a "victory".
- A crowded world was slowed by every war's score being worked out every day; it is checked every three days. Measured: 24 kingdoms and 400 lords run about 3× slower than a normal world.

## [0.4.1] — 2026-12-02 — food, markets, caravans, army supply, coin, a bolder AI, new windows and names, plus bug fixes

> Everything built after v0.4.0 ships here (user, 2026-12-02), with the fixes from the debug session (`.planning/BUGS-0.4.1.md`).

### Added

- **Name generators of our own** (`src/sim/names/`, not wired into the game yet): **23 naming languages** — twelve human cultures (Marcher, Northfolk, Southron, Steppe riders, Highlanders, Fenfolk, Ruskar, Old Imperials, Sandborn, Saltborn, Woodfolk, Cragfolk; working names), High, Wood and Sea Elves, Drow, Deep and Hill Dwarves, Orc warbands and Ash-tribes, Goblins, Hill and River halflings — each with its own sounds, endings, familiar names, place pieces with meanings, geography templates, family-name style (of, compound, clan, house, patronymic, surname, particle), rank titles, realm styles, epithets, mottos and gods. Generators for given and family names, towns, 15 kinds of geography, realms, regions, seas, ranks, epithets, gods, saints, faiths, knightly orders, mercenary companies, guilds, taverns, ships, named weapons, battles, festivals, mottos and **coats of arms** (blazons that keep the rule of tincture). Given names are mostly **two-element names** (Aethel+red, Vladi+mir, Thor+gaut) from each culture's own element lists, plus hybrids and sound-built names; families follow **several weighted patterns per culture** (of a place, place-like, trade, patronymic, compound, clan, house, particle, sound-built, byname); **mottos** come from the culture's own sayings, a shared grammar of about 75 templates, or a saying in the people's own tongue with its meaning. A **sound model per culture** (letter trigrams trained on its own good names) throws back built names that don't sound native, and repeated syllables or stray letters; mottos use slots with fitting meanings (noble beasts, verbs that work with "does not…"). Measured per culture: roughly 8–17k men's names, 6–13k women's, 10–30k families and 36k mottos in 150–300k draws — fewer than the unfiltered generator, but far fewer clumsy ones. Deterministic by seed. Samples and variety counts in `.planning/NAMES.md`.

- **Diplomacy, Realm and War windows redesigned** with the same hierarchy as the others and your icons. *Diplomacy*: wars and vassals as big numbers, your pacts by kind, a donut of the settled land by realm (yours outlined), your wars, vassals (restless ones marked) and realms with their pact icons; links to Vassals and Military at the bottom. *Realm*: their **opinion of you** as the big number with what makes it (green against red), strength side by side, allies and vassals, then pacts as three icon buttons, offer vassalage, break pacts, and the casus belli folded under *Declare war*. *War*: **warscore** with its line over the months, where it comes from, both sides' strength and men in the field, how much of the war goal is occupied, and peace offers at the bottom.

- **A more ambitious AI**: realms can now make war on land up to **10 cells away across unclaimed land**, not only on their direct neighbours (in a world where only a few % of the land is settled, kingdoms almost never touched). The AI weighs a stronger ambition, and **opportunism**: a rival already at war (its levies count half), in debt or starving is a better target; far land is a little less tempting. It won't start a war in debt, and an army starving or cut off far from home falls back to refill. Measured: 5–8 wars and 16–29 vassals in six years across three seeds (was 0–3 wars and 6–7 vassals). Your casus belli reach the same 10 cells.
- **Coin and mines**: copper, silver and gold are no longer sold with your other goods — they pile up as **bullion**. In the Economy window you **mint** it (×1.5 its worth in gold, but inflation rises: about +2 % for each month's income minted) or **sell** it at the market (its worth, no inflation). **Inflation** costs that share of your income every month and fades slowly (about a third every year and a half). AI rulers mint while inflation is low and sell after.
- **Veins run out**: every mine (iron, tin, copper, silver, gold, gems and the arcane ores) works a vein of 80–240 units (about 7–20 years). The resource row shows what is left, in red under three years; when it is worked out the resource is gone.
- **Prospecting**: in your hills and mountains with no resource, *Prospect for ore* (60 gold, 45 days) finds a new vein about 40 % of the time — what the rock and the region hold. AI kingdoms prospect too.

- **Army supply**: every army carries wagons with about **60 days of food**. On your land they refill from the town it stands in, your stores and the capital's granary — food your people then lack — or with food **bought at the market** when the stores are empty (shown as *Army provisions* in upkeep). Within **5 cells of your land**, through land with no enemy army, a **supply line** refills them at half pace; an enemy army across the line cuts it. In **enemy land** an army low on food **forages**: it feeds itself but **burns the land** (devastation), and burned land feeds less, so it must move on. With empty wagons it **starves**: 1.5 % of its men a day and morale fall. The army panel shows food, days left and how it is fed; an alert warns when an army is low or starving.
- **New upkeep that follows your choices**: a **court** by rank (count 2, duke 5, king 12, emperor 24 gold/month, plus 0.05 per cell), **garrisons** for every town by its fort level (castle, walls, capital), and the **keep of buildings** (0.3 per district level, 0.6 per settlement level above the first). AI realms now spend about a third of their income on upkeep.

- **Food in three layers**: each month a town's land (its own cell and the fields it works) grows food — a little more than its people eat, more at harvest, less in winter, bad weather, war damage and while levies are away — and its people eat it. A surplus fills the town's **granary** (3 months, +1 per settlement level), then the **realm's stores** (1.5 months for all your people), and the rest is **sold at the market**. A shortfall is taken back the same way, then **bought** while you have gold. What is still missing is **famine**: 12 % of the unfed die each month and the town stops growing (a warning in the chronicle). A **besieged town is cut off**: it lives on its granary (this replaces the flat 1 %/week siege hunger).
- **Markets**: the land is split into ~18 market regions around the greatest towns, by travel distance over land and sea. **Prices follow scarcity**: a good the region lacks is dear there (up to ×2.5), one it is full of is cheap (down to ×0.4); food is dear where the region eats more than it grows. Your goods sell at your market's price, and **15 % of all its trade is profit shared by influence**: 80 % of a market's influence takes 80 % of its profit. Influence comes from your people in the region (towns count double) and development; the holder of the market town gets +50 % of everyone else's. The Markets window shows the shares as a pie chart.
- **Top bar: Gold, Population, Food, Materials, Mana** — food in store and last month's net (red in famine), materials and mana made each month, each with its breakdown. Levies moved to the Military window.
- **Markets window** (left rail): your market, who holds it, trade, the food price and every good's price, with what you make. The **town window** shows its granary, last month's food and its market; the **Economy window** a food summary.
- **Design pass**: the cell window keeps the essentials on top (holder, population, granary, market) and folds the rest into sections — Land, Titles, Settlement, Life, Roads and shipyard, Orders — that open and close with a click and stay as you left them. Market influence is a **pie chart** with a legend; long explanations moved into ⓘ tooltips.
- **Trade needs dealings, and wears its own roads**: a trade route between two markets opens only while the rulers of their market towns deal with each other — the same realm, or any pact between them — and never across a war. New pact: **trade agreement** (easy to get: opinion −25 or better), in the Diplomacy window beside non-aggression and alliance. The AI seeks trade agreements with the rulers at the other end of its routes. **Caravans follow real roads**: each month trade wears level-1 tracks (free of upkeep) along each town's way to its market town and along busy routes between market towns, from both ends, so even long roads between great towns get built; wagons travel a way only once it is a road end to end. The Markets window says why a route is closed (no trade agreement, or war).
- **Manpower reworked**: three in ten of your people can serve; manpower is that reserve less the men already in your regiments — it grows with the population, not on a timer. **Buying a regiment needs gold only**: it is formed at once and fills from manpower over a few weeks (those men are paid for); losses are replaced from manpower too, at a cost in gold.
- **Regiment levels**: a regiment can be raised from level 1 to 5 (100, 200, 300… men for most types; 50 per level for knights), each level paid in gold and filled from manpower. Men-at-arms window: a fill bar and an upgrade button per regiment.
- **Click by map mode**: in the Markets map mode a click opens that market's window (prices, influence, caravans); in the data modes it opens the cell's overview.
- **Expansion marks bigger and wider**: the dots grow as you zoom in and show from further out (political and land modes); towns now reach three cells for passive spread.
- Fixed a stale cache (migration) that made a loaded game drift from the original after road upgrades.
- **Combat fixes** (armies no longer vanish): a side that breaks early — even before the lines close — now retreats and is pursued instead of being wiped out; only a side left with less than a tenth of the victors' men is destroyed. Pursuit losses are per hour now (they were a day's worth each hour): a rout costs a few to a fifth of the army, more with horsemen chasing. A fleeing army caught by an enemy loses a share of its men (20–50 %), not all of them, and not again for a week. The battle report says when an army broke early.
- **Reparations are paid in full**: the beaten attacker pays them even with an empty treasury, going into debt (they used to be capped at the gold it had, often nothing).
- **Chronicle fixed**: ordinary entries were being squashed into a tiny circle (a style clash with the new ⓘ tooltips) and piled on top of each other; they read normally again.
- **Your name is your highest title**: the realm's first county is the County of <your realm>; form a duchy, kingdom or empire and the realm takes that title's name (you are Duke of Stonehelm, or whatever you call it). Renaming the realm renames its main title and the other way round. New duchies and kingdoms are named after the realm unless you name them.
- **Passive spread you can see**: each town draws in one free cell within three cells of it at a time — a cell every two to three months, faster for bigger, higher-level towns. On the map (political mode, zoomed in) a small green dot with a filling ring marks the cell being drawn in, and small yellow dots the free land your towns could take next; the cell window shows the progress. **Fewer settlers**: 2 at a time, +1 per three towns, up to 5.
- **The AI builds roads between its towns** (one stretch at a time along the way through its land, then improves the capital's roads) instead of in empty country, and **expands compactly** — land touching much of its own, near its capital — instead of in scattered strands.
- The chronicle panel is opaque, so map labels underneath no longer show through it.
- **104 more painted icons** (by the user): the speed buttons, game menu, moon phases and season by the date, weather in every weather line, crowns and coronets on titles, close and rename buttons, ships in the shipyard, ruler and knights' skills and traits with a portrait frame, music on/off, save, load and settings, and the alerts (starvation, siege, occupation, crowns). Diplomacy, war-event and navy icons are in place for the windows that come next.
- **Caravans by land and sea**: neighbouring markets trade along **land routes** (overland between the two market towns — roads first, never across open water) and, separately, **sea routes** between their ports. Each month goods go from the market where they are cheap to the one where they are dear — evening out prices without flipping them — and grain goes to markets short of food. The trade counts for both markets, so market profits rise. War closes a route while an army at war or an occupation stands on the way. **On the map, zoomed in**, the trade is traffic: carts (seen from above) set out from every town to its market town and back, and between market towns that trade by land; ships sail between ports through open water. They come and go with game time, as many as the trade supports; nothing is drawn from far away. The Markets window lists your market's routes — land or sea, what leaves, what comes, their value.
- **Alerts**: round icons under the top bar tell you what needs you — famine, sieges, enemies in your land, debt, gold or food running out, a war with no army, being over the domain limit (red pulses = act now, amber = watch) — and what you could do now (green): proclaim a kingdom or empire, form a duchy, clear fields. Hover for why; click to go there.
- **Windows redesigned around one hierarchy**: the big number first with its monthly change and a line of the last months (treasury, food in store, people), then the parts as charts — income and expenses as stacked bars, levies, manpower and regiments as meters — with explanations in tooltips, details in folding sections and the actions at the bottom (Realm, Economy, Military).
- **Cell window in tabs**: Overview (holder, people, granary, market, land, life), Settlement, Titles and Orders (roads, shipyard, grants) — far less crowded.
- **Armies are banners**: each army is its realm's standard (the banner of the realm card) instead of a sword chit.
- **Fold away the outliner, map modes and chronicle** (– / ◂ buttons; remembered). The top bar hugs the left and its numbers no longer shift the layout.
- **Lighter title marks**: the county you open is outlined; cells you don't hold get a thin red outline (no more gold and red circles). Minor lords' capitals are no longer ringed from afar.
- **Fewer goats**: sheep and goats are about 60 % rarer.
- **Resource icons on the map**: in the Resources map mode, zooming in shows each cell's resource icon (faded where unworked); far out, the colours alone.
- **Map modes: Markets** (each region in its colour, market towns in gold) and **Food** (months of food in each town's granary: green full, amber low, red famine).
- **Kingdoms and empires**: two title tiers above the duchy. An independent ruler proclaims a kingdom from two or more duchies held by them or their vassals (400 gold), and an empire from two or more kingdoms (1,000 gold), under a name of their choosing; both can be renamed. A ruler's **rank** is their highest title — Count, Duke, King or Emperor — and shows on the realm card and in the realm window. AI kingdoms start as kings; duchies formed inside a kingdom join it. A title lapses when its holder falls or loses most of its duchies (kingdoms), and can then be taken up. +5 % tax on the holder's own land for a kingdom, +10 % for an empire.
- **Vassals on the map**: far out, vassal land wears its liege's colour; zooming in, each vassal shows its own colour and borders.
- **Settings**: music on/off and volume, interface scale (80–140 %), pan at the screen edge, starting speed, and **autosave** (every 1, 3, 6 or 12 months, kept in this browser) with **Continue** on the main menu.
- **Debug mode** (Settings, for testing; will be removed): +1000 gold, full manpower, finish buildings, peace with all, skip a year, play as the realm of the open cell, make it your vassal.
- **Main menu**: the map fills the screen and drifts slowly from side to side.

### Changed

- Names: the world (the whole planet) is **Astrenne**; the current map is its first continent, **Sundermark**. More continents will follow. The map's smallest unit is now called a **cell** (was "casilla").
- Icons: the magenta left by the sheet is gone from colours, edges and glows.
- **Population grows slowly**: births over deaths give at most ~10 % a year on empty land (a frontier boom, compressed for play), slowing to nothing as the land fills — no more towns filling in months. A new town arrives with 150 settlers from the realm's other towns; the rest come by migration. After 20 years AI realms hold 1.5–2.5× their starting people.
- **War leaves scars**: occupied land is plundered — burned fields (80 % war damage on worked land, 50 % on a town, 30 % on wild land) feed far fewer people and pay less, healing over about a year of peace. Of the people lost, half die and half flee to the nearest free town of their lord. A besieged town loses 1 % of its people a week to hunger.
- **Why your population changes**: the population tooltip now splits births over deaths, migration and refugees (last week) and war damage, under "People the land feeds".
- **Resources per cell**: every cell holds at most one natural resource — food (grain, rice, livestock, sheep and goats, fish, game, fruit and olives, vines, honey, deep mushrooms), materials (timber, stone, clay, iron, tin and lead, hemp and flax, pitch and resin), coin metals (copper, silver, gold), valuables (salt, furs, dyes, spices, incense, silk, amber, pearls, gems, marble, ivory, horses) and arcane goods (mithril, star iron, mana crystals, elderwood, moonsilver, runestone, spirit herbs, obsidian). Drawn from biome, terrain, coast and rivers, with broad regions where each is common and others where it is absent; metals and valuables are hidden until the cell is settled. Worked food land feeds its town 30 % more; other goods are sold to traders at 60 % of their price until markets exist (income "Trade goods"); sheep also give wool, livestock leather, honey wax. **Resources map mode**, and the resource with its icon in the cell window (icons by the user).
- **Painted icons** (by the user, 134 more): the left rail windows, map-mode buttons, gold/population/levies in the top bar, settlement tabs and the settlement picture (by kind and level), district slots and the district picker. Army, unit, building, economy and holding icons are in place for the windows that come next.
- **Music**: the menu theme, a peace playlist and a war playlist that follow your realm, and a lament if it falls — with crossfades (tracks by the user).
- **The calendar starts in 100 AS — After the Starfall.**
- **What's new** and **Roadmap**: the changelog and a visual roadmap can be read in the game (main menu and game menu).
- **A realm left without a town is annexed whole**: when a peace takes a realm's last town or temple (its centre of organisation), the victor takes all its remaining land for free.
- **Towns spread on their own**: each month a town has a 1-in-4 chance to add one free cell within 2 steps of it to its lord's realm (no settlers needed).
- **More settler bands**: 3 at a time, +1 per two towns, up to 8 (was 2).
- **Map modes Soil and Sites** replace the gold diamonds on the map: soil richness for every cell, and the good sites by what they offer (harbour, river, ore, rich soil).
- Far out, only kingdoms are named on the map; minor lords' names appear as you zoom in.
- **Land use map mode** (Land): towns, castles, worked fields, fields being cleared, unworked land, unclaimed.

### Fixed

- **Army size went stale** when its regiments reinforced in the field: the map, outliner, supply, upkeep and the AI's strength estimates counted fewer men than the army had (B1).
- **A town counted as besieged by any foreign army**, even an ally or one at peace passing through: it lost its realm's stores and the market and could starve. Only an enemy at war besieges now (B2).
- **Army provisions** are paid when the food is bought, not a month later with the upkeep (a realm could keep buying and fall into debt weeks after) (B8).
- Armies no longer draw grain from a **capital that is occupied or under siege** (B9).
- The cell window no longer writes a mine's vein into the game state when you look at it (B6); the AI's memory of unreachable targets is tidied every week (B7).
- Declaring a war for frontier land with no county (*march* claims) sent a broken claim and did nothing.
- A men-at-arms regiment bought with no manpower to fill it (0 men) was deleted at once; it now waits for its recruits.
- **Speed**: the simulation runs about **twice as fast** (6 years: 26 s → 14 s in tests). AI realms work out their income and upkeep weekly instead of daily (yours stays daily), and AI marches use a quicker path search that gives up on unreachable targets instead of searching the whole map (a failed search cost ~120 ms); a failed march is not retried for 60 days (B4).
- `npm test` no longer runs the long probe files (B3). Debug tools (consistency checks over years, long save/load, data growth, profiling) live in `tools/debug/` (`npx vitest run --config vitest.debug.config.ts`), and a two-year consistency test runs with the suite.

### Known

- The kingdom count is still capped at 10 by the list of names (B5) — lifted in v0.4.2.
- The economy is now much smaller than in v0.4.0 (AI income ~100–300 gold/month after 20 years instead of ~3,000): it needs playing to tune.

## [0.4.0] — 2026-12-01 — cells, settlements and the army rework

### Territory (cells)

### Changed

- **Expanding only moves your borders**: settlers (and conquest) add cells to your realm, but they stay empty — no village appears and nobody moves there. You found towns, temples and castles inside your borders by hand.
- **Worked land is cleared by hand**: "Clear fields" (40 gold, 60 days) on your land within 2 cells of one of your towns; the fields feed that town (a town grows on its own cell plus the fields it works). Each town works up to 1 + its level fields (+1 at the capital). Unworked land holds nobody and pays only a little. Starting towns begin with their best neighbouring fields. After 20 years about a third of the AI's land is worked and half of it is empty.
- **Taking a holding takes its land**: when a town falls, its fields (the cells next to it) fall with it; when a castle falls, every cell it shielded goes too — unless another standing castle still shields it. Liberating the holding frees them again. Castles of level 3+ shield 3 cells around them instead of 2.
- The clock panel has a fixed width, so the speed buttons no longer move as the date changes.
- **Where towns go**: a city or temple can be founded on any cell you hold, as long as no other town or temple is within 2 cells; each costs more than the last and counts toward the domain limit. **Sites** — the best spot around with a river, a harbour, rich soil or ore (3,876 in the world) — are not required, but a town there holds more people; the cell window shows them, and zoomed in the map marks free sites with a gold diamond.
- **Castles are a cost, not a town**: 150 gold and 1.5 gold/month upkeep (more per level), anywhere you hold — even beside a town — but never next to another castle; few people live there and they don't count toward the domain limit. **A standing castle shields your cells within 2 steps**: enemies can't occupy or besiege them until it falls. Starting seats are now walled towns; the AI raises castles on exposed borders (about one per 30 cells).
- **People live in settlements**: a town feeds on its own cell and the fields it works (plus river, harbour, development, level, farmland); fields hold a few farmsteads; the rest is wild land with nobody (and only a sixth of the land tax). After 20 years ~85 % of the people live in towns.
- **Migration along connections**: each week people move from fuller settlements to emptier ones within 4 cells by land (a road step counts half), across borders with allies and neutrals, never between realms at war. A new town far from the others grows only from its own few settlers.
- **Cells**: the unit of land is now one Azgaar cell (~16 km, ~265 km², one biome) — 33,024 cells instead of 1,777 counties. Ownership, settling, sieges, levies, taxes and armies all work per cell; armies step cell to cell.
- **Counties are born with towns** (replacing the pre-drawn county titles): when a town or temple stands, its county takes the town's cell and every cell within 2 steps that no other county has. Its holder is whoever holds the town (+5 % tax). Land near no town is unorganised frontier. The cell window shows a pip per cell of the county — gold yours, red not — and the map outlines it.
- **Duchies are formed by rulers**: hold 4+ neighbouring counties outside any duchy and form one (up to 8 counties) under a name you choose (150 gold, +10 % tax, +1 domain limit). It lapses if you lose most of its counties; whoever then holds most can take it up. Nothing is drawn in advance: the map shows the counties and duchies that exist.
- **Rename any title you hold** — county, duchy, or your realm (✎ in the cell window; "Rename your realm" in the realm window).
- **Wars take whole counties**: the border casus belli claims every cell of a county the enemy holds; on unorganised frontier, a war for the marches takes up to 8 linked cells. Open country (no settlement) is occupied in ~3 days; only settlements are besieged.
- **One settlement per cell**, never in a neighbouring cell; founding goes straight onto the cell.
- **Starts**: you begin with your seat and the cells around it (its county follows); AI kingdoms with ~30; 140 minor lords, three of them close to each kingdom so the first wars come within a few years. Expansion is far slower in area (kingdoms reach ~150–230 cells in 20 years).
- Borders by level: cell lines (zoomed in), county-title lines, duchy lines, realm lines. Sea routes and duchy generation rebuilt for 33k units (match setup ~1 s).
- Rescaled for cells: population per cell, settling cost (grows every 3 cells), regiment cap (one per 12 cells), armies (one per 40), AI spending (saves for settlements and a standing force instead of only settling).
- Saves from v0.4 or older can't be opened (different map).

### Known

- On open grassland an equal number of knights now beats spearmen (they still lose a quarter of their men); on the old mixed-terrain counties the spears used to hold.
- Kingdom-against-kingdom wars are rare in the first decades: kingdoms start far apart in a much bigger world.

### Army, navy and war

### Added

- **Settlement window**: the county window shows the holder (portrait, control, development; opinion, culture and faith as placeholders), a **tab per settlement** (castle/city/temple icons, “+” to found another), the selected settlement's picture — it grows with its level and flies your banner — and its numbers (tax, levies, loot*, supply, garrison, fort level).
- **Holding levels 1–4** (castle: motte and bailey → great fortress; city: market village → great city; temple: chapel → cathedral precinct). Each level above the first: +15 % tax and levies in the county, castles +1 fort level, and lets districts rise to that level. Needs the settlement to have grown (village / small town / big town).
- **Districts with levels** replace the three county building slots: farmland, barracks, walls, market and stables are built *in a settlement*, each up to level 4 but never above the settlement's level. **Slots grow with the settlement**: 1 + half its size (up to 6), +1 at the capital seat; locked slots say what size opens them. One project at a time per settlement. Harbour, guild quarter, religious community, manor houses and mines show as “coming soon”. Old saves move their buildings onto the principal settlement.
- The AI builds and raises districts with spare gold instead of hoarding for its next claim.
- **Navy**: ships are built in the shipyard of any port (a coastal county with a settlement and sea routes) — **galleys** (cheap; strong in the shallows, weak on the open sea), **cogs** (fast, carry 150), **warships** (the line of battle) and **transports** (carry 400, helpless in a fight). Fleets sail port to port along the sea routes at their slowest ship (60–90 km/day). **Armies board** a fleet of yours in their port (army panel: Board fleet) and land on their own when it arrives. **Naval battles**: hostile fleets in one port fight; the beaten one flees home; men aboard sunk ships drown. **Blockade**: an enemy fleet in your port cuts its tax by a quarter. Fleets cost upkeep. Fleet panel, fleet tokens with their course, Fleets in the outliner, Shipyard in the county window. AI crowns with a port capital keep a small fleet there.
- **Hired ships** stay for realms without a fleet, but are slower (5 days to board) and dearer (×3 upkeep).
- **Castles and temples look like what they are**: a castle holding is a fortress — curtain wall with towers and a gatehouse, moat on dry ground, bailey with stables and barracks, a keep with turrets and its banner — with a village at its gate; a temple holding is a walled precinct with a cross-shaped church, a cloister and gardens. Cities stay towns.
- **Unit catalogue** (`src/sim/game/unitCatalog.ts`): some forty units by culture and race — humans by culture, elves, dwarves, orcs, goblins, halflings, giantkin, beastfolk, war beasts and magic — and **mythic beasts** that will roam the map on their own (an elder dragon nobody owns, trolls, a kraken…). Design data: almost all are placeholders until cultures and races exist.

- **Battles in hours, and visible**: the simulation now steps hour by hour; battles are fought in hours (manoeuvre 3 h, the main fight until a side breaks, pursuit 3 h — a field battle lasts hours to a day or two) while everything else keeps its daily and weekly rhythm. Up close, a battle is two formations facing each other: round levies, square foot, diamond horse (gold-edged knights), archers in the rear ranks; the line bends toward the side losing heart, sparks fly where they meet, and the beaten side scatters in the pursuit. Marks thin as men fall.
- **Stackwipes**: a side broken before the lines close, or left with under 15 % of the victors' strength, is wiped out instead of fleeing; a routed army caught by an enemy host is cut down.

### Changed

- **AI fights only with a chance**: minor realms no longer throw 25-man levies at invaders (they stay behind their walls unless they can field half the invader's strength); kingdoms answer threats and pick targets by strength — men × quality × morale — and never march into a stronger host. No more stream of hopeless battles followed by retreats.
- **Quality over numbers**: only as many men fight at once as the field is wide (2,400 on open ground, ×0.7 in forests and hills, ×0.45 in mountains, ×0.85 across a river); the rest wait behind and step in as the front falls. Armour and spears take the front, then horse, then levies; archers shoot from behind the line.
- **Discipline**: trained troops strike harder and lose heart slower; levies fight at 75 % efficiency with −20 % discipline. **Experience** (0–100 %): regiments learn in battle (+5 % per victory); up to −50 % damage taken and +20 % dealt; fresh recruits dilute it.
- **Knights**: noble lances of 50, each knight worth five or six levies; one lance per castle you hold. Mounted Sergeants for armoured horse of common birth.
- **Cavalry charge**: shock to the enemy's morale in the first days, blunted by spears. **Counters** hit harder (spears against horse, heavy foot against spears, horse against archers). **Flanking**: a much wider front wraps around a narrow one (+50 % damage, morale loss).
- **Tuned for realism, not heroics**: a knight is worth about five or six levies, a spearman two or three; professionals pay for their gold but levies are still an army. 3,000 knights beat 10,000 levies losing ~10 % (the levies ~40 %); 1,500 knights against 10,000 levies goes to whoever defends; 1,000 knights lose to 5,000 levies; spearmen and knights of equal number: the defender wins, both bleed. Levies lose heart sooner (discipline), charges shake them for a few days.
- **Manpower**: 3 % of your people can be trained as soldiers; recruiting men-at-arms and replacing their losses draws on it, and it refills over about two years. Top bar, Military and Men-at-arms windows show it.
- **Levies leave their fields**: raising levies takes the men out of their counties' population, and only survivors come home when you disband; deserters walk home. While a county's men are away its harvest is 20 % lower (shown in the tax tooltip).
- **Expandable regiment limit**: 2 + one per 4 counties + one per barracks + one per duchy title, with a breakdown tooltip.
- **Men-at-arms window**: damage, toughness, discipline and speed per type, manpower and gold costs, knights per castle, experience of each regiment.
- **Sieges**: fort levels (castle 2, city/temple 1, walls +2, capital +1) set the time needed; daily progress grows with men above the garrison and with **siege engines** (new regiment, 25-man crews, 12 km/day); big forts without engines barely notice a siege. Every 20 days a siege event: stalemate, desertion, starvation, disease (the last two speed the siege) or — only with engines — a breach. Walled places (fort 2+) can be stormed only once breached. The army panel shows fort, walls and a breakdown of the daily progress.
- **Reinforcement**: regiments refill at home and, at half pace, in the field on their own land; each man replaced costs manpower and half his recruiting price in gold. **Army quality** in the army panel: Peasant host, Militia, Seasoned, Professional, Elite.
- **March speeds by troop**: levies 18 km/day, foot 18–20, knights 26, sergeants 28, light horse 34; an army moves at its slowest troop. Roads now ×1.1–×1.4 (a royal road ≈ a Roman road).

## [0.3.0] — 2026-11-30

### Added

- **Map modes**: political, terrain, population, wealth, development and control, from a bar at the bottom left with a legend; M / Shift+M cycle.
- **Chronicle**: the event log shows four lines and expands (click or L) into a dated, scrolling log; it can show your realm or all realms.
- **Time**: new speeds — 1 h per second at speed 1, 3 h/s, a day every 3 s, 3 days/s, a month per second at speed 5. The sim still steps once per game day; between days the clock runs minute by minute and armies glide along their road.
- **Day and night**: the land darkens to moonlit blue at night with warm dawns and dusks; local solar time follows longitude (the east sees the sun ~4 h before the west). Shown at speeds 1–3, faded out at 4–5 so fast play doesn't flicker.
- **Weekly cycle**: population, control, development, levies, building works and the treasury settle once a week; movement, battles and sieges stay daily.
- **Seasons and dynamic weather** (`src/sim/world/weather.ts`, a pure function of place and day): temperature from each biome's climate, altitude, the season and week-long spells; rain fronts drifting east. Clear, fog, rain, storm, snow, blizzard and heat.
- **What the weather does** (`src/sim/game/climate.ts`): each climate (temperate, cold, arid, tropical, wetland) has its own farming year (harvest peaks in Reaping and Harvestmoon; cold lands crowd it into summer) and its own welcome and unwelcome weather (rain helps dry land, floods a wetland; heat withers temperate fields). Cold winters slow growth. Foul weather slows marches (roads less so; mud in the thaw), sieges and supply; attackers lose advantage in rain, storm, snow and blizzard, gain it in fog; blizzards, deep cold and heat kill men by exposure. Armies used to the climate of their capital suffer half and fight better in it. Shown in the county panel, the hover card, the army panel and the tax tooltip.
- **Weather on the map**: snow where it freezes hard, autumn colours on broadleaf forests, dry gold on grasslands in summer, fresh green in spring; clouds drift with the fronts, dark where it storms. Moon phases brighten or darken the night (icon by the clock); towns light their windows at night.
- **Avantrere calendar**: weekdays (Hearthday, Ploughday, Marketday, Ironday, Feastday, Prayerday, Restday), months of the farming year (Deepfrost, Thawing, Sowmonth, Greening, Blossomtide, Highsun, Haymonth, Reaping, Harvestmoon, Leaffall, Mistmonth, Longnight) and years After the Crowning (AC). Earth-like rhythm (365 days, 7-day weeks); one calendar per world.
- **Natural sea depth**: depth grows with distance to the shore (shelves around every coast and island), nudged by a blurred Azgaar sea floor and smooth noise; no more triangles of shallow and deep water from Azgaar's large ocean cells.
- **Tablets**: one finger pans, two fingers pinch-zoom, a tap clicks, a long press is a right click (march). `node scripts/build-tablet.mjs` builds a single-page version for the claude.ai viewer.
- **Main menu**: logo, title, the main theme (`public/audio/menu-theme.mp4`, plays from the first click; on/off toggle), New kingdom (name and banner tincture, then choose your land), Load game, Settings and Credits; Multiplayer shown as in development.
- **Save files**: save the match to a JSON file and load it in any browser (game menu or main menu). The fixed geography is rebuilt from the world and the seed; the world's hash is checked; a loaded match plays on exactly as the original (tested over 300 days with the AI).
- **Game menu** (Esc or ☰; the match pauses): resume, save, load, leaderboard, settings, exit to main menu. The leaderboard left the screen.
- **Bottom of the screen left free**: raising armies and men-at-arms live in the Military window, diplomacy in its own window; wars, works and settlers in the outliner (icons, counts, war score bars). The clock shows the date above the speed buttons.
- **New HUD**: top bar with the realm crest (banner → Realm, portrait → Character) and resources with breakdowns — gold, population, levies, and Prestige, Piety, Authority, Mana as placeholders; left rail of windows — Realm, Economy (budget, payday, richest counties), Military, Diplomacy, Vassals, Ledger, and Council, Court, Laws, Faith, Culture, Innovations, Decisions, Intrigue as placeholders that say what they will hold (F1–F6 open the main ones); windows open on the left; outliner on the right with armies, wars, works, settlers and roads.
- **Formula tooltips**: gold per month (base, county taxes, domain limit, tribute, hoarding, armies, men-at-arms, roads), population (people, room left, growth, full counties), and in the county panel its tax (people, land, then each multiplier) and its room for people (land, development, farms, capital).

### Known issues

- Saving to a file does not work in the claude.ai tablet page (the viewer blocks downloads); loading does.
- Prestige, Piety, Authority, Mana and eight rail windows are placeholders.
- Hours are display-only: the sim steps once per day; armies glide between days.
- The army still fights by headcount: the rework (levies vs professional troops) is next.
- Not playtested by hand.

## [0.2.0] — 2026-11-30

### Added

- **Population per county**: each county holds its own people, growing toward what its land feeds (fertility, development, farms, capital). People move with the land on conquest, grant, revoke and absorb; levies killed in battle are missed in the counties that sent them; settlers leave the bordering counties; occupation costs the county 20 % of its people.
- **Living towns**: nothing about buildings is stored; each settlement's look follows from its population. A fixed street plan per town (main roads toward its neighbours, side streets, back lanes, a market square) is generated only when you zoom in, and growth builds the next lots outward: ribbons along the roads first, then the blocks between. Trades come from support values (one shoemaker per ~150 people, a tavern per ~400, a smithy per ~1,500…, after S. John Ross's *Medieval Demographics Made Easy*) and show as shops with awnings, taverns, smithies, tanneries at the edge, chapels, watch towers at the entrances, market stalls and windmills in the fields. Cities get walls; a shrinking town leaves ruins that fade over about a decade; rural counties show a hamlet at their seat. The county panel lists households and trades.
- **Living towns, second pass** (rules in the spirit of fantasy town generators, our own code):
  - ten sizes from *Hamlet* to *Metropolis*; a village fills its through-road, and new main roads open as it reaches big village, town, small city and big city (up to six ways);
  - trades now have a first-building threshold (a hamlet keeps its smith, alehouse and mill), a minimum size for rare ones (jewellers, armourers, colleges) and site needs from the Azgaar map (tanners and dyers by a river, boatwrights on a coast, fishermen on any water); town halls, guild halls, breweries, potters and piers added;
  - quarters: each craft guild (smiths, tanners, weavers, builders, brewers, potters) settles along one road; market, food and luxury trades take the square; docks and tanneries line the water; homes go from manors by the keep to stone houses, timber houses, cottages, and shanties outside the walls; walls get towers;
  - density in stages (wall-to-wall core, gaps, loose suburbs); about a third of towns grow in rings;
  - farmland by climate: temperate towns farmed from scattered farmsteads, dry lands only along rivers (plus a few gardens), cold lands in small fields by the town; water mills on rivers;
  - houses keep out of the drawn rivers; main roads cross them on bridges;
  - county panel: site (coast, river, climate), clergy, watchmen, noble households, trades by guild.
- **Living towns, top-down** (replaces the pixel sprites): towns are drawn from above as plain shapes. The plan follows the well-known *Voronoi wards* approach (as in watabou's Medieval Fantasy City Generator — studied for the method only; it is GPL-3.0, so none of its code is used): wards from a spiral of seed points, streets along ward edges, main roads from the square toward the neighbouring counties, blocks cut into building lots by splitting along their longest side. Wards by location (market square, keep, cathedral, merchants, patricians, one craft quarter per guild, watch, slums, farmland ring). Roofs coloured by ward and wealth with outline, ridge and shadow; the keep with courtyard and towers; walls along the inner wards' outline with towers and gatehouses; stalls on the square; strip fields with farmsteads and mills in the outer wards.
- **Rivers as tiles and the subcell grid**: every 4 km map tile splits into a fixed 32 × 32 grid of subcells (125 m), derived on demand, never stored for the whole world (`src/sim/world/subcells.ts`). Rivers are now tiles: each Azgaar course is a path one tile wide joined through tile sides (no more 2-3 tile wide raster or lattices), drawn as blue tile pixels from afar and, up close, as a narrow water strip of subcells inside each river tile, sized by discharge and matching exactly across tiles. Vector river lines are gone, so nothing is cut in half by a river.
- **Towns on the subcell grid**: the town plan is laid onto the subcells (`src/render/townGrid.ts`): main roads first, then every building claims the dry subcells under its lot, in growth order — an occupancy grid per town (building / road / empty) ready for pathing and collisions in future city battles. Everything is drawn as runs of subcells: roofs, shadows, outlines, ridges, streets, bridges, strip fields, walls with tower and gate blocks, stalls, piers, mills, the keep and its banner.
- **Water by depth**: sea, lakes and rivers coloured by depth (shallow / medium / deep) tile by tile; lake shores always on tile edges, sea coasts on tile edges up close.
- **Crossing water (option B)**: fords and shallows slow armies ×1.5, middling rivers ×2.5, great rivers need a bridge, medium or deep sea and lake water cannot be waded.
- **Embarking**: armies sail between coastal counties (3 days to embark and land, 60 km/day, double upkeep, no battles at sea); every coastal piece of land is linked, so no land is cut off.
- **Roads, built by hand** between neighbouring counties of your realm: track → dirt road → paved road → royal road; each level costs gold and days (distance, terrain, bridges), carries its bridges, speeds armies ×1.25–×2, costs a little upkeep and adds trade (+4 % county tax per level, max +30 %). Traced over the terrain and drawn by level, with timber or stone bridges. AI kingdoms build a few, one at a time, bridges and the capital first.
- **Stable town plans**: a town's roads now come only from the fixed geography (neighbouring counties), so founding a settlement nearby no longer reshuffles it.
- **Smaller towns**: houses, plots and landmarks drawn at half size; max zoom doubled (96 px/tile).

### Fixed

- Granted counties no longer lose their population.
- Vassal colours are a different hue from the liege, with hatching over vassal land.
- Event feed shows only events touching your realm and vassals (plus fallen kingdoms).

### Known issues

- Walls follow the inner wards' outline and can run along or across a river.
- Rivers are at least a tile wide from afar (4 km), with stair-step edges.
- First sight of a town at mid zoom costs ~25 ms per plan in this environment (3 plans per redraw); plan generation could move to a Web Worker if it shows.
- Below 4 px per tile towns are outlines only; hamlets appear from 8 px per tile.
- In 2-3 game years no county passes ~2,000 people, so the big tiers (Small city and up) only appear after long games or with farms and development.
- Trade support values are approximations, not checked against the source.
- At max zoom the terrain is visibly pixelated (96 px per 4 km tile).
- Roads are not yet cut by war beyond pausing works on occupied land, and have no decay when unpaid.
- Not playtested by hand yet.

## [0.1.0] — 2026-11-30

First tagged snapshot of the browser sandbox (TypeScript + PixiJS 8/WebGL, client-only).
Playable from spawn to war, peace and vassal grants.

### Included

- **Core sim** (phase 01): pure `src/sim` (never imports render/UI), fixed day tick, Intent → Command → Execution pipeline, seeded RNG, computed ownership, Realm/Ruler split, pluggable combat resolver, isolated economy module (gold, population, taxes, upkeep, debt).
- **Crownage look** (01.1): textured terrain, soft realm fill, Crownage-style HUD (realm card, leaderboard, clock with 5 speeds, control bar, side panels, event feed).
- **Single Azgaar world** (01.35): the Avantrere map imported as a fixed asset (`public/world/avantrere`), ~1,000 counties generated from its cells, county-level ownership and province-graph movement; smooth county/realm borders and settlement markers.
- **Counties and armies** (01.2–01.4): development, control, holdings (castle/city/temple), buildings, levies, men-at-arms, commanders, army stacks that march/merge/split, battles with phases and reports, supply/attrition, sieges with assault and occupation.
- **Diplomacy** (01.5): casus belli (border, duchy claim, subjugation, independence), war score, peace (enforce / white / surrender), truces, non-aggression pacts and alliances, opinion breakdown.
- **Duchies and vassals** (02, slice 1): duchies grouping counties, title creation, granting counties to knights, offering vassalage to minors, obligation levels (tax/levy shares), revocation with tyranny, absorption, vassal independence revolts.

### Verified for this release

- `npm test` (9 files, 41 tests), `npm run build`: green.
- Browser smoke test: world loads, map renders, spawn, declare war, white peace and county grant all work with no console errors.

### Known issues

- **Vassal vs. liege colour**: a vassal's tint is a small shift of the liege's colour and is hard to tell apart on the map.
- **Granted county loses its population**: a county granted to a knight becomes a `minor` realm, whose population cap (`300 + fertility × 11`) is far below a kingdom's, so its population collapses after the grant.
- **Event log noise**: the feed fills with AI oaths of fealty and other foreign events; it should be filtered to the player's realm.
- Population is tracked per realm and only apportioned to counties for display; there is no real per-county population yet (v0.2).
