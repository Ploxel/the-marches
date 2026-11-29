/**
 * Single tuning surface for every AI magic number (01-RESEARCH.md Pitfall 5).
 *
 * Weights/threshold are ported from Fantasy Map Simulator's reference shape
 * (CONTEXT.md D-07/D-08) as a starting formula, NOT locked constants —
 * retune during playtest (Assumption A5), not copied as gospel.
 */
export const AI_TUNING = {
  declareWeightThreshold: 0.55,
  weights: {
    militaryAdvantage: 0.3,
    hostility: 0.3,
    expansionism: 0.25,
    ambition: 0.15,
  },
  // atWarPenalty intentionally deferred — no persistent war-state concept
  // exists until a real war/ceasefire system is designed; revisit alongside
  // D-09/Phase-2 diplomacy.
  attitude: {
    sustainedPeacePerTurnBonus: 1,
    attackResetsToHostile: -500,
  },
  attitudeMin: -500,
  attitudeMax: 500,
};
