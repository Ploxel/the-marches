# Web Prototype — Version Plan

Created 2026-11-30. Maps todos in `todos/pending/` to versions of the web prototype
(on `main`; released versions are git-tagged). Rule: close each version playable before the next.

| Ver | Theme | Contents | Todos |
|---|---|---|---|
| v0.1.0 ✅ | Released 2026-11-30 (tag `v0.1.0`, see `CHANGELOG.md`) | core sim (phase 01) · Crownage look (01.1) · single Azgaar map (01.35) · counties, armies, battles, sieges (01.2–01.4) · diplomacy (01.5) · duchies + vassals (02 slice 1) | — |
| v0.2.0 ✅ | Released 2026-11-30 (tag `v0.2.0`, see `CHANGELOG.md`). Fiefs + land | ✅ population per county · ✅ living towns (Voronoi wards, demographic trades, 10 tiers) · ✅ rivers as tiles + 32×32 subcell grid · ✅ water depth colour code · ✅ crossing by depth (option B) + CK3 embarking · ✅ hand-built roads (4 levels, bridges) + AI roads · ✅ fixes: vassal colour, granted-county pop 0, event-log filter | ~~population-per-county~~, ~~urban-sprawl-manual~~ (done/) |
| v0.3.0 ✅ | Released 2026-11-30 (tag `v0.3.0`, see `CHANGELOG.md`). Time + UI | ✅ map modes · ✅ chronicle · ✅ formula tooltips · ✅ minute clock, speeds, day/night, moon · ✅ Avantrere calendar · ✅ weekly cycle · ✅ seasons + dynamic weather with effects · ✅ natural sea depth · ✅ main menu, music, save files · ✅ HUD (top bar, rail, outliner) · ✅ tablet touch build | clock-hours-tick-rates (display done), ui-ledgers-tooltips-eventlog, map-modes |
| v0.4.0 ✅ | Released 2026-12-01 (see `CHANGELOG.md`). Casillas + army | ✅ army rework (levies vs professionals, manpower, caps, quality, hourly battles you can watch, stackwipes) · ✅ navy (ships, transport, blockade) · ✅ CK3 sieges · ✅ casillas (one per Azgaar cell) · ✅ counties born with towns, custom duchies, renaming · ✅ towns spaced, castles shield land · ✅ worked land by hand · ✅ settlement window (holding levels, districts) | army-rework-professional, county-cells-player-defined |
| v0.4.1 ✅ | Released 2026-12-02. Food, trade, supply + bug fixes (user, 2026-12-02: everything built after v0.4.0 ships here, not in v0.5) | food in three layers · markets and scarcity prices · land and sea caravans, worn tracks · army supply, foraging, starving · court/garrison/building upkeep · coin, inflation, veins, prospecting · bolder AI · kingdom/empire titles · vassals on map · alerts · redesigned windows · settings · name generators · fixes B1–B9 (`.planning/BUGS-0.4.1.md`) | — |
| v0.4.2 ✅ | Released 2026-12-02. World size | new-game sliders for kingdoms (0–24) and minor lords (0–400), presets, generated names and colours, placement that adapts, perf check at 24/400 | — |
| v0.4.x | WebGL + dots (moved) | Pixi/WebGL renderer (sim decoupled) · villager + garrison dots (1 dot = N at macro) · replay determinism test · perf budget | dots-webgl-caravans, replay-determinism-test |
| v0.5.0 ✅ | Released 2026-12-02. Land improvements (orchard … hunting lodge, second outputs) · droughts, snow-closed passes, floods · lightning, weather signs, alerts. Earlier v0.5 items (resources, prices, caravans, roads, seasons/weather, army supply) shipped in v0.4.1. Was: Economy + logistics — **first full loop** | resources per cell · regional prices · A* routes · caravans · roads · seasons/weather · army supply + attrition | regional-economy, dots-webgl-caravans, supply-attrition-seasons |
| v0.6 | Dynamic territory | player-defined counties from cells · duchies by cells · AI reshapes too | county-cells-player-defined |
| v0.7 | War + diplomacy | alliances/NAPs/marriages · war goals, war score, peace, truces · coalitions (aggressive expansion) · sieges · casualties · fog of war · unit visuals · mercenaries | diplomacy-coalitions, war-sieges-mercenaries, polish-misc |
| v0.8 | Society + dynasty | succession/heirs · revolts · famine/plague · religion · crown laws · own character + veterancy · historical charts | society-dynasty |
| v0.9 | Persistence + absence | versioned save/load · AI caretaker offline · "while you were away" chronicle · fixed MP speed | absence-chronicle-home-anchoring |
| v1.0+ | Later | fantasy races (as culture modifiers) · sound · port design to Rust server | polish-misc |

## Alignment notes (web prototype session, 2026-11-30)

The web prototype is now on `main` (was branch `web-prototype`, 258203c). Already built there, so these items leave their versions:

- **v0.4:** the renderer is already PixiJS 8 on WebGL, with the sim decoupled (`src/sim` never imports render/ui). What remains is the dots, the replay test and the perf budget.
- **v0.7:** already done in phases 01.4 and 01.5:
  - NAPs and alliances, war goals (border / subjugation / duchy claim), warscore, peace (enforce / white / surrender) and truces;
  - sieges with assault and occupation, battle casualties and reports.
  What remains is marriages, coalitions, fog of war, mercenaries and unit visuals.
- **v0.8:** vassal independence revolts already exist (phase 02). Peasant/faction revolts are still to do.
- **v0.6:** duchies currently group counties, not cells. They are generated per match and can be regenerated once counties come from cells.

ROADMAP mapping: phases 01–01.5 and Phase 2 slice 1 (`phases/02-provinces-and-vassals`) shipped as v0.1.0. v0.2.0 shipped population, living towns, water and roads. v0.3.0 shipped time, weather and the new UI. Next: army rework (levies vs professional troops), then the economy rework.
