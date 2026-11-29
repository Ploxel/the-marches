/**
 * Single tuning surface for every AI magic number (01-RESEARCH.md Pitfall 5).
 *
 * Weights/threshold follow Fantasy Map Simulator's reference shape
 * (CONTEXT.md D-07/D-08) as a starting formula, NOT locked constants —
 * retune during playtest (Assumption A5), not copied as gospel.
 *
 * Worked scores at threshold 0.55 (ambition fixed at 0.5):
 *   - neutral plain tile:   0.4*adv + 0.20 + 0.05  -> expands once adv >= 0.75 (a few troops)
 *   - neutral city:         0.4*adv + 0.25 + 0.05  -> expands once adv >= 0.63
 *   - player tile, hostile: 0.4*adv + 0.125 + 0.125 + 0.05 -> retaliates at adv >= 0.63
 *   - other owned tile:     0.4*adv + 0.125 + 0.05 -> only crushes a far weaker neighbour (adv >= 0.94)
 */
export const AI_TUNING = {
  declareWeightThreshold: 0.55,
  weights: {
    militaryAdvantage: 0.4,
    hostility: 0.25,
    expansionism: 0.25,
    ambition: 0.1,
  },
  expansionism: {
    neutral: 0.8,
    city: 1,
    owned: 0.5,
  },
  // Each AI realm acts once every N ticks (staggered per realm) and only on
  // its single best target, so expansion reads as steady tile-by-tile growth
  // instead of every border tile flipping at once.
  actionIntervalTicks: 3,
  // Ranking-only bonus (never affects the threshold) for border tiles that
  // touch more of the realm's own land, so growth stays compact.
  compactnessTieBreak: 0.05,
  // Ranking-only penalty per tile of distance from the capital, so equally
  // compact candidates grow the realm outward evenly (round) rather than in
  // tile-iteration order (a column).
  distanceTieBreak: 0.0002,
  // atWarPenalty intentionally deferred — no persistent war-state concept
  // exists until a real war/ceasefire system is designed; revisit alongside
  // D-09/Phase-2 diplomacy.
  attitude: {
    sustainedPeacePerTurnBonus: 0.2,
    attackResetsToHostile: -500,
  },
  attitudeMin: -500,
  attitudeMax: 500,
};
