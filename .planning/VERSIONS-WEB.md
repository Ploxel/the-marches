# Web Prototype — Version Plan

Created 2026-11-30. Maps todos in `todos/pending/` to versions of the web prototype
(lives on the user's machine, not yet pushed). Rule: close each version playable before the next.

| Ver | Theme | Contents | Todos |
|---|---|---|---|
| v0.2 | Fiefs + vassalage (current P2) | ✅ duchies + vassals (258203c) · population per county (first) · smaller buildings → manual sprawl · fixes: vassal colour, granted-county pop 0, event-log filter | population-per-county, urban-sprawl-manual |
| v0.3 | Time + UI | hour clock + per-system tick rates · ledger rework (flag top-left, ruler tab, CK bottom county ledger, tabs) · small expandable event log · tooltips · pause/speeds/hotkeys · map modes · icons | clock-hours-tick-rates, ui-ledgers-tooltips-eventlog, map-modes |
| v0.4 | WebGL + dots | Pixi/WebGL renderer (sim decoupled) · villager + garrison dots (1 dot = N at macro) · replay determinism test · perf budget | dots-webgl-caravans, replay-determinism-test |
| v0.5 | Economy + logistics — **first full loop** | resources per cell · regional prices · A* routes · caravans · roads · seasons/weather · army supply + attrition | regional-economy, dots-webgl-caravans, supply-attrition-seasons |
| v0.6 | Dynamic territory | player-defined counties from cells · duchies by cells · AI reshapes too | county-cells-player-defined |
| v0.7 | War + diplomacy | alliances/NAPs/marriages · war goals, war score, peace, truces · coalitions (aggressive expansion) · sieges · casualties · fog of war · unit visuals · mercenaries | diplomacy-coalitions, war-sieges-mercenaries, polish-misc |
| v0.8 | Society + dynasty | succession/heirs · revolts · famine/plague · religion · crown laws · own character + veterancy · historical charts | society-dynasty |
| v0.9 | Persistence + absence | versioned save/load · AI caretaker offline · "while you were away" chronicle · fixed MP speed | absence-chronicle-home-anchoring |
| v1.0+ | Later | fantasy races (as culture modifiers) · sound · port design to Rust server | polish-misc |
