# Study: Europa Universalis V and CK3 wiki pages (2026-11-30)

Source: 19 wiki pages the user saved (EU5: Economy, Population, Building, RGO, Goods, Military, Combat,
Warfare, Country, Government, Government reform, Laws and its seven law lists; CK3: Warfare).
Mechanics only, to borrow ideas; numbers are theirs, ours will be tuned. What we take and how it maps.

## Economy (EU5) → our economy rework (gold points, Victoria-style budget)
- **Wealth → tax**: a location's wealth = raw-goods profit + buildings' potential profit + burgher trade;
  × control = tax base; split among estates by weighted population (nobles 100, burghers 40, clergy 25,
  peasants 1); each estate taxed at its own rate; × tax efficiency. Our counties already have tax × control;
  next: per-estate shares and rates, and wealth from goods instead of a flat per-head rate.
- **Expected expenses** (0–100 % each, scaled to the tax base): court (→ legitimacy), stability, diplomacy.
  **Maintenance sliders** for armies/navies/forts: paying less lowers morale / fort defence. Victoria-style budget.
- **Loans** (60 months, interest), automatic when gold < 0, **bankruptcy** (wipe loans, harsh 5-year maluses).
  Minting and inflation: skip for now.
- **Food in three layers**: local → province store → market; armies eat from the province store.
  Winter cuts food production (−25 % mild, −50 % normal, −200 % severe), weather too (wind, sandstorm).
  Starvation: −growth, −supply limit, migration. *Fits our weather module directly.*
- **Raw goods (RGO)**: each location produces one raw good (farms, mines, forestry, gathering, hunting);
  1 level per 1,000 labourers; max level from population and development; raised levies −20 % output.
- **Buildings**: levels scale with population/development; production methods (inputs → outputs);
  employment by pops; potential profit; estates build too.
- **Goods** have base prices; market price by supply/demand; pops demand goods by class and development.

## Population (EU5) → our county population
- Pops by class (nobles, clergy, burghers, peasants, labourers, soldiers), culture, religion; literacy; satisfaction.
- Growth per year: free land (big boost below 10 % of capacity), prosperity, food price, food stores,
  minus starvation, looting, war exhaustion. Capacity from rank, vegetation, climate, development, coast, capital.
- Migration toward attractive locations in the market; satisfaction < 20 % → pops join rebels.
- *We already have capacity + logistic growth + seasons; classes/estates are the next layer.*

## Military and combat (EU5 + CK3) → army rework (todo army-rework-professional)
- **Levies (EU5)**: raised from pops (population drops while raised; location −20 % food and raw output),
  −20 % discipline, levy combat efficiency 0.75 vs regulars, faster experience decay; only from estates
  ≥ 25 % satisfied. **Regulars** cost manpower (a pool stored up to 5 years) and are much better.
  Levy laws choose who is levied: nobles (+quality) or peasants (+quantity, −10 % efficiency).
- **Damage (EU5)**: combat power × strength × unit-type power × discipline (both ways) × flanking × terrain;
  experience reduces damage taken (up to −50 %); cavalry takes 0.75× damage; morale damage = 1/200 of strength
  damage; retreat at 0 morale; dice each phase; frontage/combat width by terrain; river −1, strait −2 to attackers.
- **CK3 battle**: advantage (commander martial, terrain, river/strait defence +10/+20/+30, debt −10,
  gathering −10, out of supply −25) and a d10 roll every 3 days; phases: manoeuvre (2 d), early (12 d, no retreat,
  defeat = wipe), late, aftermath (pursuit turns routed into dead).
- **Sieges (CK3)**: progress needed 100 + 75 per fort level, reduced by missing garrison; daily progress
  1 + 0.05 per 200 soldiers above the garrison; siege weapons by tier vs fort level; events every 20 days
  (desertion, starvation, disease, breach); assault only after a breach.
- *For "3,000 knights beat 10,000 levies"*: stack quality multiplicatively, as EU5 does —
  levy efficiency 0.75 × discipline 0.8 × low combat power, against knights with high power, armour
  (damage taken < 1) and experience. Per man a knight should be worth ~8–12 levies.

## Government and laws (EU5) → our Laws, Realm and Council windows
- Laws grouped in categories (succession, administrative, military, socioeconomic, estate, religious,
  international); each law has one active **policy**; changing costs stability and takes ~2 years
  (less with administrative efficiency); policies push **societal values** (sliders like
  centralization ↔ decentralization, quality ↔ quantity, serfdom ↔ free subjects).
- **Estates** (nobility, clergy, burghers, commoners, crown): satisfaction, power, privileges;
  estate rights laws trade satisfaction/power against taxes and crown power.
- Government type sets the government power resource (legitimacy for monarchies) and the laws available;
  **reforms** in limited slots, free to add, 20 stability to remove.
- Resources: stability, prestige, government power (legitimacy). → our top-bar placeholders:
  Prestige, Authority (= legitimacy/crown power), plus Stability; Piety from the faith.

## Warfare (EU5 + CK3) → later war/diplomacy version
- Casus belli with war goals; ticking war score while the goal is held; war exhaustion; truces.
- Allies join by opinion and distance; war participation shares the spoils.
- CK3: holy wars, raiding, capturing characters in holdings, prestige/legitimacy from victories.

## Order suggested for The Marches
1. Army rework (levies vs professional troops, quality-weighted combat, CK3 sieges with breach and assault).
2. Economy rework: goods per county (raw goods by biome), food layers tied to weather, estates and tax rates,
   budget sliders, loans.
3. Laws, estates and societal values (the Laws/Council windows stop being placeholders).

## Second batch (2026-11-30): CK3 Army, Knight, Casus belli, Alliance; EU5 Army, Navy, Subjects, Diplomacy
Applied in v0.4: regiments reinforce in the field on own land at half pace (CK3: 10 % of size a month);
reinforcement costs gold as well as manpower (EU5: 5× maintenance while reinforcing); army quality label (CK3).
Confirmed by CK3's numbers: levy 10/10, ~3.3 levies to take down an armoured-footman regiment on plains;
counters −45 % at 1:1, up to −90 % at 2:1; terrain width scales the whole army's damage; MAA sizes 10–100.

For later:
- **Knights as characters** (CK3): a few per ruler, chosen by prowess, each adding damage; 10 % capture / 5 % death on
  defeat (55 % / 28 % if beaten in the early phase). Ours are a regiment type for now; characters could lead lances.
- **Counter circle** (CK3): skirmishers > heavy infantry > spearmen > cavalry > archers > skirmishers; terrain
  bonuses per unit type (cavalry −10 % in mountains/wetlands/jungle, EU5).
- **Recruitment methods** (EU5): rushed (−75 % time, −75 % starting strength) / normal / additional (+50 % time,
  +20 starting experience). **Army categories** with flanking (cavalry ×2) and secure flanks (infantry).
- **Navy** (EU5): galleys, light ships, heavy ships, transports; galleys good in narrows, useless in deep ocean;
  transports carry armies (replaces our CK3-style embarking later).
- **Diplomacy** (EU5): opinion, trust, favours, antagonism (aggressive expansion), diplomatic capacity, rivals,
  spy networks; actions in friendly / hostile / economic / access / subject / influence groups.
- **Subjects** (EU5): loyalty, diplomatic annexation, military stance, subject types.
- **Alliances** (CK3): alliances through marriage, joining wars on call; confederations.
- **Casus belli** (CK3): claim, de jure, conquest, subjugation, holy, humiliation, tribute, raid wars and more.
