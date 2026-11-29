/**
 * SIM-01's fixed-tick accumulator (01-RESEARCH.md Pattern 2), decoupled from
 * PixiJS's requestAnimationFrame render loop. render/renderLoop.ts (01-07)
 * will be the only place this touches anything Pixi-flavored: it creates
 * one driver via createTickDriver() and feeds it the Ticker's unscaled
 * elapsed-milliseconds field every frame - never the scaled,
 * animation-speed-adjusted sibling field Ticker also exposes (Pitfall 3).
 *
 * Per-advanceTick() step order (this plan's literal action spec, which
 * takes precedence over the more abstract "economy -> territory -> combat
 * -> endCondition" phrasing in this plan's own objective/success_criteria
 * prose - the numbered action steps are the specific/operational
 * instruction, and they agree with this plan's own threat model T-01-09
 * note that "territorySystem's sweep running immediately after
 * combatSystem" is the intended design, not a special case):
 *   1. decideAiIntents() for every non-player realm, pushed into intentQueue
 *   2. a "turnPassedPeaceful" SetAttitudeContact Intent for every AI realm
 *      NOT already the target/source of an attack Intent queued THIS tick
 *      (checked via IntentQueue.peek() - see attackedAiRealmsFromQueued())
 *   3. flush + CommandProcessor.resolve() + combatSystem.applyExecution(),
 *      feeding any follow-up Intents (e.g. the "attacked" attitude bump)
 *      back into the SAME tick rather than deferring them
 *   4. economySystem.applyEconomyTick() per realm
 *   5. territorySystem.recomputeOwnership()
 *   6. endConditionSystem.checkEndCondition(), stored on state.matchResult
 *   7. publishSnapshot() (read-only passthrough this plan - no consumer yet)
 *
 * Import order below intentionally mirrors this plan's frontmatter
 * key_links pattern (economySystem -> territorySystem -> combatSystem ->
 * endConditionSystem) even though the *runtime* call order above differs
 * from it (combat runs before economy/territory, per the resolution
 * above) - the two aren't in tension, since the frontmatter pattern
 * documents the four systems this file wires together, not a runtime
 * trace.
 */
import { applyEconomyTick } from "./systems/economySystem";
import { recomputeOwnership } from "./systems/territorySystem";
import { applyExecution } from "./systems/combatSystem";
import { checkEndCondition } from "./systems/endConditionSystem";

import type { EntityId } from "./state/EntityId";
import type { GameState, Tile } from "./state/GameState";
import type { TileCoord } from "./state/components/InfluenceSource";
import type { Intent } from "./intents/Intent";
import type { IntentQueue } from "./intents/IntentQueue";
import { resolve } from "./commands/CommandProcessor";
import { decideAiIntents } from "./ai/realmDriver";
import { AI_TUNING } from "./ai/aiTuning";

export const FIXED_STEP_MS = 200; // 5 ticks/sec
export const MAX_STEPS_PER_FRAME = 5; // "doom spiral" guard (threat T-01-11)

function findTile(tiles: Tile[], coord: TileCoord): Tile | undefined {
  return tiles.find((tile) => tile.coord.x === coord.x && tile.coord.y === coord.y);
}

// Mirrors combatSystem.ts's own AI-contact condition (one side AI, the
// other the player) but operates on Intents that are still only queued
// (not yet flushed/resolved), so step 2 above can know "attacked this
// tick" before step 3 actually runs combat.
function attackedAiRealmsFromQueued(state: GameState, queued: readonly Intent[]): Set<EntityId> {
  const attacked = new Set<EntityId>();
  for (const intent of queued) {
    if (intent.kind !== "BroadAttack" && intent.kind !== "DirectedOffensive") continue;
    const targetTile = findTile(state.tiles, intent.targetTile);
    const defenderId = targetTile?.owner;
    const attackerIsAi = state.attitudes.has(intent.realmId);
    const defenderIsAi = defenderId !== undefined && state.attitudes.has(defenderId);
    if (attackerIsAi && !defenderIsAi && defenderId !== undefined) attacked.add(intent.realmId);
    if (defenderIsAi && !attackerIsAi && defenderId !== undefined) attacked.add(defenderId);
  }
  return attacked;
}

function processIntentBatch(state: GameState, intents: Intent[]): void {
  for (const intent of intents) {
    const execution = resolve(state, intent);
    const followUps = applyExecution(state, execution);
    for (const followUp of followUps) {
      const followUpExecution = resolve(state, followUp);
      applyExecution(state, followUpExecution);
    }
  }
}

function advanceTick(state: GameState, intentQueue: IntentQueue): void {
  // Steps 1-2: AI decisions + attitude bookkeeping, folded into this same
  // tick's IntentQueue before CommandProcessor.resolve() runs on anything.
  const attackedAiRealms = attackedAiRealmsFromQueued(state, intentQueue.peek());

  for (const [realmId, realm] of state.realms) {
    if (realmId === state.playerRealmId) continue;
    // Each AI realm decides once every actionIntervalTicks, staggered by its
    // creation order so the realms don't all move on the same tick.
    const stagger = Math.max(0, state.realmCreationOrder.indexOf(realmId));
    if ((state.tick + stagger) % AI_TUNING.actionIntervalTicks === 0) {
      for (const intent of decideAiIntents(realm, state)) {
        intentQueue.push(intent);
      }
    }
    if (state.attitudes.has(realmId) && !attackedAiRealms.has(realmId)) {
      intentQueue.push({ kind: "SetAttitudeContact", realmId, event: "turnPassedPeaceful" });
    }
  }

  // Step 3: flush + resolve + combat/attitude Executions, feeding any
  // follow-up Intents back into this same tick's processing.
  processIntentBatch(state, intentQueue.flush());

  // Steps 4-6: the rest of the fixed system order.
  for (const realmId of state.realms.keys()) {
    applyEconomyTick(state, realmId);
  }
  recomputeOwnership(state);
  state.matchResult = checkEndCondition(state);

  state.tick += 1;
}

// Step 7: read-only snapshot passthrough. No consumer exists yet this plan
// - render/renderLoop.ts (01-07) is documented as the first real caller.
export function publishSnapshot(state: GameState): GameState {
  return state;
}

export function createTickDriver(state: GameState, intentQueue: IntentQueue) {
  let accumulatorMs = 0;
  return function onFrame(elapsedMS: number): GameState {
    accumulatorMs += elapsedMS; // unscaled ms since last frame, not the scaled sibling field
    let steps = 0;
    while (accumulatorMs >= FIXED_STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      advanceTick(state, intentQueue);
      accumulatorMs -= FIXED_STEP_MS;
      steps++;
    }
    return publishSnapshot(state);
  };
}
