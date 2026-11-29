// Paradox-style calendar (D-36): one simulation tick is one day. Fixed
// discrete days make the sim a pure function of (state, commands for day N),
// which is what lockstep multiplayer will need later.
export const DAYS_PER_MONTH = 30; // economy convention: monthly flows accrue 1/30 per day
export const START_YEAR = 1100;

const MONTHS = [
  ["January", 31], ["February", 28], ["March", 31], ["April", 30], ["May", 31], ["June", 30],
  ["July", 31], ["August", 31], ["September", 30], ["October", 31], ["November", 30], ["December", 31],
] as const;
const DAYS_PER_YEAR = 365;

export interface GameDate {
  year: number;
  month: number; // 0-based
  day: number; // 1-based
}

export function dateOf(tick: number): GameDate {
  const year = START_YEAR + Math.floor(tick / DAYS_PER_YEAR);
  let rest = tick % DAYS_PER_YEAR;
  let month = 0;
  while (rest >= MONTHS[month]![1]) {
    rest -= MONTHS[month]![1];
    month++;
  }
  return { year, month, day: rest + 1 };
}

export function formatDate(tick: number): string {
  const d = dateOf(tick);
  return `${d.day} ${MONTHS[d.month]![0]} ${d.year}`;
}

/** Paradox speeds 1–5 in days per real second. */
export const SPEED_DAYS_PER_SECOND = [0, 2, 5, 10, 20, 40] as const;
