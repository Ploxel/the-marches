/**
 * AI opponent driver (AI-01, AI-02 — operationalizing D-07/D-08).
 *
 * Pure functions over plain data only: decideAiIntents() and updateAttitude()
 * never touch GameState directly, they only return/consume plain Intent data
 * for the same IntentQueue the human player's UI pushes into (SIM-02's "AI
 * and human share one pipeline" property). Every magic number lives in
 * aiTuning.ts, never inlined here (01-RESEARCH.md Pitfall 5).
 */
import { candidateBorderTiles, isAdjacent } from "../../grid/squareGrid";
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

function ownedNeighborCount(state: GameState, realmId: Realm["id"], coord: { x: number; y: number }): number {
  let count = 0;
  for (const tile of state.tiles) {
    const { owner } = tile;
    if (owner === realmId && isAdjacent(tile.coord, coord)) count++;
  }
  return count;
}

// Returns at most one Intent: the single best border tile that clears the
// threshold. Many tiles score identically (all neutral plains, say), so the
// ranking adds a small compactness bonus — tiles touching more of the realm's
// own land win — which grows the realm as a blob instead of a one-tile-wide
// line in tile-iteration order. First one still wins exact ties, so the
// choice stays deterministic.
export function decideAiIntents(realm: Realm, state: GameState, tuning = AI_TUNING): Intent[] {
  let bestRank = -Infinity;
  let bestTile: { x: number; y: number } | undefined;
  // The capital source is the first one pushed for each realm at bootstrap.
  const capital = state.influenceSources.find((source) => source.realmId === realm.id)?.tile;

  for (const tile of candidateBorderTiles(state.tiles, realm.id)) {
    const { owner } = tile;
    const defendingRealm = owner !== undefined ? state.realms.get(owner) : undefined;
    const defenderStrength = defendingRealm ? defendingRealm.army : 1;
    const militaryAdvantage = clamp01(realm.army / Math.max(1, realm.army + defenderStrength));

    // state.attitudes holds each AI realm's OWN attitude toward the player,
    // so hostility only applies when the target belongs to the player.
    const targetIsPlayer = owner !== undefined && owner === state.playerRealmId;
    const attitudeTowardTarget = targetIsPlayer ? state.attitudes.get(realm.id) ?? 0 : 0;
    const hostility = clamp01(-attitudeTowardTarget / HOSTILITY_ATTITUDE_SCALE);

    const expansionism = tile.isCity
      ? tuning.expansionism.city
      : owner === undefined
        ? tuning.expansionism.neutral
        : tuning.expansionism.owned;

    const score =
      tuning.weights.militaryAdvantage * militaryAdvantage +
      tuning.weights.hostility * hostility +
      tuning.weights.expansionism * expansionism +
      tuning.weights.ambition * DEFAULT_AMBITION;

    if (score < tuning.declareWeightThreshold) continue;
    const distanceFromCapital = capital
      ? Math.hypot(tile.coord.x - capital.x, tile.coord.y - capital.y)
      : 0;
    const rank =
      score +
      tuning.compactnessTieBreak * (ownedNeighborCount(state, realm.id, tile.coord) / 8) -
      tuning.distanceTieBreak * distanceFromCapital;
    if (rank > bestRank) {
      bestRank = rank;
      bestTile = tile.coord;
    }
  }

  if (!bestTile) return [];
  return [
    {
      kind: "BroadAttack",
      realmId: realm.id,
      targetTile: bestTile,
      commitPct: AI_BROAD_ATTACK_COMMIT_PCT,
    },
  ];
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
