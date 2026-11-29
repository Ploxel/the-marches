/**
 * AI opponent driver (AI-01, AI-02 — operationalizing D-07/D-08).
 *
 * Pure functions over plain data only: decideAiIntents() and updateAttitude()
 * never touch GameState directly, they only return/consume plain Intent data
 * for the same IntentQueue the human player's UI pushes into (SIM-02's "AI
 * and human share one pipeline" property). Every magic number lives in
 * aiTuning.ts, never inlined here (01-RESEARCH.md Pitfall 5).
 */
import { candidateBorderTiles } from "../../grid/squareGrid";
import type { GameState } from "../state/GameState";
import type { Realm } from "../state/components/Realm";
import type { Intent } from "../intents/Intent";
import { AI_TUNING } from "./aiTuning";

const AI_BROAD_ATTACK_COMMIT_PCT = 40;
// No personality system exists yet — every AI realm gets the same fixed
// ambition bias this phase (Claude's Discretion default).
const DEFAULT_AMBITION = 0.5;
// Divisor mapping a -1000..0 attitude value onto the 0..1 hostility term.
const HOSTILITY_ATTITUDE_SCALE = 1000;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function decideAiIntents(realm: Realm, state: GameState, tuning = AI_TUNING): Intent[] {
  const intents: Intent[] = [];

  for (const tile of candidateBorderTiles(state.tiles, realm.id)) {
    const defendingRealm = tile.owner ? state.realms.get(tile.owner) : undefined;
    const militaryAdvantage = clamp01(realm.army / (realm.army + (defendingRealm?.army ?? 1)));
    const targetAttitude = tile.owner ? state.attitudes.get(tile.owner) ?? 0 : 0;
    const hostility = clamp01(-targetAttitude / HOSTILITY_ATTITUDE_SCALE);
    const expansionism = tile.isCity ? 1 : 0.4;
    const ambition = DEFAULT_AMBITION;

    const score =
      tuning.weights.militaryAdvantage * militaryAdvantage +
      tuning.weights.hostility * hostility +
      tuning.weights.expansionism * expansionism +
      tuning.weights.ambition * ambition;

    if (clamp01(score) >= tuning.declareWeightThreshold) {
      intents.push({
        kind: "BroadAttack",
        realmId: realm.id,
        targetTile: tile.coord,
        commitPct: AI_BROAD_ATTACK_COMMIT_PCT,
      });
    }
  }

  return intents;
}

// AI-02's continuous signed attitude scalar (D-08). Pure — does not read or
// write GameState.attitudes itself; the caller (01-06's systems-glue plan)
// applies the returned value when resolving a ResolveAttitudeContact
// Execution. "attacked" models the at-war signal as an instantaneous
// hostile-reset event rather than a sustained per-tick penalty, since no
// persistent war-state flag exists yet (see aiTuning.ts's atWarPenalty note).
export function updateAttitude(
  current: number,
  event: "attacked" | "turnPassedPeaceful",
  tuning = AI_TUNING,
): number {
  if (event === "attacked") return tuning.attitude.attackResetsToHostile;
  return Math.min(tuning.attitudeMax, current + tuning.attitude.sustainedPeacePerTurnBonus);
}
