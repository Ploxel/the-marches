# Web Prototype — Version Plan

Created 2026-11-30. Maps todos in `todos/pending/` to versions of the web prototype
(on `main`; released versions are git-tagged). Rule: close each version playable before the next.

| Ver | Theme | Contents | Todos |
|---|---|---|---|
| v0.1.0 ✅ | Released 2026-11-30 (tag `v0.1.0`, see `CHANGELOG.md`) | core sim (phase 01) · Crownage look (01.1) · single Azgaar map (01.35) · counties, armies, battles, sieges (01.2–01.4) · diplomacy (01.5) · duchies + vassals (02 slice 1) | — |
| v0.2 | **In progress** (branch `ccr-f3e2828c-qrt4h4`). Fiefs + vassalage (rest of P2) | ✅ population per county · ✅ smaller buildings · ✅ living towns (generated street plans + demographic trades; replaced the manual AoE sprawl, user decision 2026-11-30) · ✅ fixes: vassal colour, granted-county pop 0, event-log filter — awaiting playtest | ~~population-per-county~~, ~~urban-sprawl-manual~~ (done/) |
| v0.3 | Time + UI | hour clock + per-system tick rates · ledger rework (flag top-left, ruler tab, CK bottom county ledger, tabs) · small expandable event log · tooltips · pause/speeds/hotkeys · map modes · icons | clock-hours-tick-rates, ui-ledgers-tooltips-eventlog, map-modes |
| v0.4 | WebGL + dots | Pixi/WebGL renderer (sim decoupled) · villager + garrison dots (1 dot = N at macro) · replay determinism test · perf budget | dots-webgl-caravans, replay-determinism-test |
| v0.5 | Economy + logistics — **first full loop** | resources per cell · regional prices · A* routes · caravans · roads · seasons/weather · army supply + attrition | regional-economy, dots-webgl-caravans, supply-attrition-seasons |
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

ROADMAP mapping: phases 01–01.5 and Phase 2 slice 1 (`phases/02-provinces-and-vassals`) shipped as v0.1.0. The next work is the rest of v0.2: population per county, manual sprawl, and the three fixes listed.
