// Paradox-style calendar (D-36): one simulation tick is one day. Fixed
// discrete days make the sim a pure function of (state, commands for day N),
// which is what lockstep multiplayer will need later.
export const DAYS_PER_MONTH = 30; // economy convention: monthly flows accrue 1/30 per day
/** v0.6 (lore, "Realms of Astrenne"): the story starts in the year 534 After the Starfall. */
export const START_YEAR = 534;
/**
 * Weekly cycle (v0.3, after Victoria 3): slow systems — population, control,
 * development, levies, building works, the treasury — settle once a week,
 * seven days at a time. Movement, battles and sieges stay daily.
 */
export const DAYS_PER_WEEK = 7;
export const isWeekTick = (tick: number): boolean => tick % DAYS_PER_WEEK === 0;

/**
 * The world's own calendar (v0.3): month and weekday names in the land's
 * tongue, and the era years are counted in. The rhythm stays Earth-like —
 * 365 days, twelve months of 28–31 days, seven-day weeks — so seasons and
 * the economy's month convention still hold. One calendar per world; worlds
 * without one use the default below.
 */
export interface Calendar {
  months: readonly (readonly [name: string, days: number])[];
  weekdays: readonly string[];
  /** Short era after the year, e.g. "534 AS". */
  era: string;
  /** What the era means, for tooltips. */
  eraName: string;
  /** Weekday of day 0. */
  firstWeekday: number;
}

/** Sundermark: the reckoning of the Marches, months named for the farming year. */
export const AVANTRERE_CALENDAR: Calendar = {
  months: [
    ["Deepfrost", 31], ["Thawing", 28], ["Sowmonth", 31], ["Greening", 30], ["Blossomtide", 31], ["Highsun", 30],
    ["Haymonth", 31], ["Reaping", 31], ["Harvestmoon", 30], ["Leaffall", 31], ["Mistmonth", 30], ["Longnight", 31],
  ],
  weekdays: ["Hearthday", "Ploughday", "Marketday", "Ironday", "Feastday", "Prayerday", "Restday"],
  era: "AS",
  eraName: "After the Starfall",
  firstWeekday: 0,
};

let calendar: Calendar = AVANTRERE_CALENDAR;
export const activeCalendar = (): Calendar => calendar;
export function setCalendar(c: Calendar): void {
  calendar = c;
}

const DAYS_PER_YEAR = 365;
export const HOURS_PER_DAY = 24;

export interface GameDate {
  year: number;
  month: number; // 0-based
  day: number; // 1-based
  weekday: number; // 0-based
}

export function dateOf(tick: number): GameDate {
  const year = START_YEAR + Math.floor(tick / DAYS_PER_YEAR);
  let rest = tick % DAYS_PER_YEAR;
  let month = 0;
  while (rest >= calendar.months[month]![1]) {
    rest -= calendar.months[month]![1];
    month++;
  }
  return { year, month, day: rest + 1, weekday: (tick + calendar.firstWeekday) % calendar.weekdays.length };
}

/** "14 Haymonth 534 AS" */
export function formatDate(tick: number): string {
  const d = dateOf(tick);
  return `${d.day} ${calendar.months[d.month]![0]} ${d.year} ${calendar.era}`;
}

/** "Ironday, 14 Haymonth 534 AS" */
export function formatLongDate(tick: number): string {
  return `${calendar.weekdays[dateOf(tick).weekday]}, ${formatDate(tick)}`;
}

/** Time of day from the fraction of the current day: "13:42". */
export function formatTime(dayFrac: number): string {
  const minutes = Math.min(HOURS_PER_DAY * 60 - 1, Math.floor(dayFrac * HOURS_PER_DAY * 60));
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * Speeds 1–5 in game days per real second (v0.3, after Hearts of Iron and
 * Victoria 3). The sim still steps once per game day; between steps the
 * clock runs minute by minute and armies glide. At 1 a game hour lasts a
 * second; 4 and 5 race through the months and skip the day–night cycle.
 */
export const SPEED_DAYS_PER_SECOND = [0, 1 / 24, 1 / 8, 1 / 3, 3, 30] as const;
/** Speeds at which day and night are shown (faster would flicker). */
export const DAYLIGHT_MAX_SPEED = 3;
