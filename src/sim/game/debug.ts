// Debug mode (user 2026-12-02): testing shortcuts behind a Settings toggle, to be
// removed before release. Not balanced, not saved as a rule: it just edits the match.
import { maxManpower, regimentFull } from "./actions";
import { endWar, makeVassal } from "./diplomacy";
import { topLiege } from "./territory";
import type { GameState } from "./types";

export type DebugOp = "gold" | "manpower" | "finish" | "playAs" | "vassalize" | "peace";

export function debugCommand(state: GameState, op: DebugOp, target: number): void {
  const p = state.realms[state.playerId]!;
  const t = state.realms[target];
  switch (op) {
    case "gold":
      p.gold += 1000;
      break;
    case "manpower":
      // Fill every regiment of the player's to full strength.
      for (const r of state.regiments) if (r.owner === p.id) {
        r.size = regimentFull(r);
        r.recruits = 0;
      }
      void maxManpower;
      break;
    case "finish":
      // Every construction of the player's: holdings, districts and fields.
      for (const c of state.counties) {
        if (state.countyOwner[c.id] !== p.id) continue;
        for (const h of c.holdings) {
          if (h.daysLeft > 1) h.daysLeft = 1;
          if (h.works && h.works.daysLeft > 1) h.works.daysLeft = 1;
        }
        if (c.fieldWorks && c.fieldWorks.daysLeft > 1) c.fieldWorks.daysLeft = 1;
      }
      break;
    case "playAs":
      // Take over another realm (to try being a count or duke under a liege).
      if (!t?.alive || t.id === p.id) return;
      if (p.kind === "player") p.kind = "kingdom";
      t.kind = "player";
      state.playerId = t.id;
      state.phase = "play";
      for (let c = 0; c < state.counties.length; c++) state.changed.push(c);
      break;
    case "vassalize":
      if (!t?.alive || t.id === p.id || topLiege(state, t.id) === p.id || p.liege) return;
      for (const w of state.wars.slice()) if ((w.attackers.includes(t.id) || w.defenders.includes(t.id)) && (w.attackers.includes(p.id) || w.defenders.includes(p.id))) endWar(state, w, -1);
      makeVassal(state, t, p.id);
      break;
    case "peace":
      for (const w of state.wars.slice()) if (w.attackers.includes(p.id) || w.defenders.includes(p.id)) endWar(state, w, -1);
      break;
  }
  state.events.push({ tick: state.tick, kind: "info", text: `Debug: ${op}${t ? ` (${t.name})` : ""}.`, realm: state.playerId });
}
