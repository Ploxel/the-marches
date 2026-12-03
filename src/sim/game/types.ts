import type { Rng } from "../rng";
// Game state (Phase 01.35: one fixed world, county-level ownership). Plain
// data only — no DOM, no Pixi. County ownership lives in one typed array
// written only by territory.ts (single writer, D-14).
import type { World } from "../world/world";
import type { CountyMap } from "../world/countyGen";
import type { Link } from "./routes";
import type { Road } from "./roads";

export type RealmKind = "player" | "kingdom" | "minor";

export interface Realm {
  /** 1-based; 0 means "nobody" in countyOwner. */
  id: number;
  name: string;
  color: number;
  kind: RealmKind;
  alive: boolean;
  /** Sum of its counties' population (cached; kept by territory.ts and counties.ts). */
  population: number;
  gold: number;
  /** Counties owned and their summed area (px²) / fertility, kept by territory.ts. */
  counties: number;
  area: number;
  fertility: number;
  /** Capital county id, -1 if none. */
  capital: number;
  /** Last day's gold flows per month, for the HUD and AI. */
  income: number;
  upkeep: number;
  /** AI only: attitude toward the player, -100..100 (D-08). */
  attitude: number;
  /** AI only: harm suffered from each realm recently, for counter-attacks. */
  grudges: Record<number, number>;
  nextThinkTick: number;
  /** D-65: liege realm (0 = independent). */
  liege: number;
  /** D-65: obligation level toward the liege: 0 Low, 1 Normal, 2 High. */
  obligation: 0 | 1 | 2;
  /** Tick the realm became a vassal. */
  vassalSince: number;
  /** D-67: tyranny felt toward the liege (opinion malus, decays). */
  tyranny: number;
  /** v0.6: day the current ruler took the throne (new reigns are fragile). */
  reignStart?: number;
  /** v0.6: a vassal's opinion of its liege, taken monthly (tribute and levies follow it). */
  liegeOpinion?: number;
  /** v0.6: goodwill bought with gifts (opinion points, fading). */
  favor?: number;
  /** v0.6: day of the last feast held (its goodwill fades over three years). */
  feastTick?: number;
  /** v0.6: day this liege last crushed a faction (its vassals fear it for a while). */
  crushedTick?: number;
  /** v0.6 events: day each event last happened to this realm, and a loan being repaid. */
  eventsSeen?: Record<string, number>;
  loan?: { payment: number; until: number };
  /** v0.6 R5: days its free companies have gone unpaid. */
  mercsUnpaid?: number;
  /** v0.6 perf: a vassal's county taxes, refreshed monthly (its tribute is a share). */
  taxBase?: number;
  /** v0.6: tick its last war ended (the AI rests before the next). */
  peaceSince?: number;
  /** v0.6: once sworn to a liege — its land stays organised if it is freed (counties.ts). */
  sworn?: boolean;
  /** v0.4: trained men available to recruit and reinforce men-at-arms (EU5's manpower). Missing in old saves. */
  manpower?: number;
  /** v0.5 food: the realm's stores (units: a person fed for a month), last month's account, food trade and its share of market profits by influence (gold/month). */
  food?: number;
  foodAcc?: import("./food").FoodAccount;
  foodTrade?: number;
  marketDues?: number;
  /** v0.5: gold/month spent buying food for armies (a running average). */
  provisions?: number;
  /** v0.5 coin: unminted copper, silver and gold (worth in gold), and inflation (share of income lost each month). */
  bullion?: number;
  inflation?: number;
}

/** D-63: a group of counties (CK3 duchy), generated per match. */
/**
 * A de jure title over casillas (v0.5). County titles group ~5 casillas; duchies group county titles.
 * NB: in the sim code a "county" (state.counties, countyOwner…) is one casilla — the unit of ownership.
 */
export interface Duchy {
  id: number;
  name: string;
  /** Casilla of the title's seat. */
  seat: number;
  /** Every casilla under the title. */
  counties: number[];
  /** Duchies: their county titles (v0.5). */
  titles?: number[];
  /** Realm holding the title (D-64), 0 = untitled. */
  holder: number;
}

export type ArmyState = "gathering" | "idle" | "moving" | "battle" | "siege" | "routed";
export type HoldingKind = "castle" | "city" | "temple";
export type BuildingId = "farms" | "barracks" | "walls" | "market" | "stables";
export type RegimentType = "spearmen" | "heavyInfantry" | "archers" | "lightCavalry" | "heavyCavalry" | "knights" | "siegeEngines";
export type Trait = "Organizer" | "Hill Fighter" | "Forest Fighter" | "Aggressive" | "Cautious";

/** A settlement founded at a chosen spot (Phase 1.4b): city, castle or temple. */
export interface Holding {
  id: number;
  /** Cell it stands on (its map position is the cell centre). */
  cell: number;
  kind: HoldingKind;
  name: string;
  /** Days of construction left; 0 = standing. */
  daysLeft: number;
  /** v0.4 CK3 holding level 1–4 (missing in old saves = 1). */
  level?: number;
  /** v0.4 districts built in this settlement, each with its own level. */
  districts?: { id: BuildingId; level: number }[];
  /** v0.4 the one project under way here: a district level or the holding's next level. */
  works?: { what: BuildingId | "holding"; level: number; daysLeft: number; days: number } | null;
}

/** Dynamic county data (D-37); geography lives in state.geo.counties[id]. */
export interface County {
  id: number;
  /** Kind of the principal (first) holding; meaningless while rural. */
  kind: HoldingKind;
  /** Settlements in the county; none = rural land. */
  holdings: Holding[];
  /** Realm occupying this county in a war (D-57), 0 if none. */
  occupier: number;
  development: number; // 0..100
  control: number; // 0..100
  /** v0.5: war damage 0..1 — burned fields and plundered stores; heals slowly in peace. */
  devastation?: number;
  /** v0.5: people moved in (+) or out (−) by migration and flight last week (for the breakdown). */
  moved?: number;
  /** v0.5: land cleared and worked by hand (fields of a nearby town). */
  worked?: boolean;
  fieldWorks?: { daysLeft: number } | null;
  /** v0.5 food: a settlement's granary, its last month's account, the unfed share last month and when the famine began (−1 none). */
  food?: number;
  foodAcc?: import("./food").FoodAccount;
  hunger?: number;
  hungerSince?: number;
  /** v0.5 caravans: the way (cells) from this town to its market town, along which a track is worn. */
  tradePath?: number[];
  /** v0.5: a town's passive spread — the free cell it is drawing in and how far along (0..1). */
  spread?: { cell: number; progress: number };
  /** v0.5.0: an improvement on the land (orchard, mine…) and the days left to build it (0 = standing). */
  improvement?: { id: import("./improvements").ImprovementId; daysLeft: number } | null;
  /** v0.4 navy: a ship on the slipway (missing in old saves). */
  shipyard?: { type: ShipType; daysLeft: number } | null;
  /** Levies available to raise right now (D-42). */
  levies: number;
  /** People living here (v0.2): grows toward countyPopCap, moves with the land. */
  population: number;
  /** Recent peak population, decaying slowly: towns show ruins between it and today (v0.2). */
  peak: number;
}

/** Colonisation of an unclaimed county (replaces 1.1's open-land waves). */
export interface Claim {
  realm: number;
  county: number;
  daysLeft: number;
}

export interface Regiment {
  id: number;
  owner: number;
  type: RegimentType;
  size: number;
  /** v0.4: battle experience 0..1 — up to −50 % damage taken, +20 % damage dealt (EU5). Missing in old saves = 0. */
  experience?: number;
  /** Army it marches with, 0 when at home. */
  army: number;
  /** v0.5: level 1–5; a regiment holds its type's size × level men (missing in old saves = 1). */
  level?: number;
  /** v0.5: men already paid for (at purchase or upgrade) still to come from manpower — they cost no more gold. */
  recruits?: number;
  /** v0.6 R5: id of the free company it belongs to (a hired sellsword band). */
  merc?: number;
}

export interface Character {
  id: number;
  name: string;
  realm: number;
  /** v0.6: "family" are the ruler's children (heirs), not commanders. */
  role: "ruler" | "knight" | "family";
  martial: number;
  stewardship: number;
  trait: Trait;
  alive: boolean;
  army: number;
  /** v0.6 lives: day of birth (tick, negative before the game), house, parent's id. Missing in old saves. */
  born?: number;
  house?: string;
  parent?: number;
}

/** A Paradox-style army stack moving over the county graph. */
export interface Army {
  id: number;
  owner: number;
  /** County it stands in. */
  county: number;
  /** 0..1 progress toward path[0]. */
  progress: number;
  path: number[];
  size: number;
  levies: number;
  /** County id → levies drawn from it, so survivors can go home. */
  levyFrom: Record<number, number>;
  regiments: number[];
  commander: number;
  morale: number;
  state: ArmyState;
  readyTick: number;
  /** Siege progress 0..1 on the county it stands in (D-52). */
  siege: number;
  /** v0.4 CK3-style siege state (missing in old saves = 0): walls breached 0..2, defenders' supplies and sickness 0..2, next siege event tick. */
  siegeWalls?: number;
  siegeSupplies?: number;
  siegeSickness?: number;
  siegeNext?: number;
  /** Battle id while fighting, 0 otherwise (D-48). */
  battle: number;
  /** v0.4 navy: the fleet carrying this army (0 or missing = on land / hired ships). */
  fleet?: number;
  /** v0.5: tick a fleeing army was last caught (it can be caught again a week later). */
  caughtTick?: number;
  /** v0.5 supply: food in the wagons (a unit feeds a man for a month), and how it was fed today. */
  supplies?: number;
  supplyState?: "home" | "line" | "forage" | "cut" | "starving" | "sea";
  /** v0.5.0: held up by a closed pass or a flooded river today. */
  blocked?: "pass" | "flood";
}

/** v0.4 navy (after EU5). */
export type ShipType = "galley" | "cog" | "warship" | "transport";

export interface Fleet {
  id: number;
  owner: number;
  /** Port (coastal county) it is at, or sails from. */
  county: number;
  /** Ports ahead along sea routes; progress 0..1 toward path[0]. */
  path: number[];
  progress: number;
  ships: Record<ShipType, number>;
  morale: number;
  /** Enemy fleet battle this day (set by navyTick). */
  fighting: boolean;
}

/** What happened in a finished battle, for the player's battle report. */
export interface BattleReport {
  battle: number;
  tick: number;
  county: number;
  owners: [number, number];
  winner: number;
  startMen: [number, number];
  losses: [number, number];
  days: number;
  notes: string[];
}

/** D-56: why a war is fought. */
export type CasusBelli =
  /** v0.5: a border war takes a whole county title (every casilla of it the enemy holds). */
  | { kind: "county"; title: number }
  /** v0.5: unorganised frontier land of theirs around a casilla (no county there yet). */
  | { kind: "march"; casilla: number }
  | { kind: "subjugate" }
  | { kind: "duchy"; duchy: number }
  | { kind: "independence" }
  /** v0.6: a faction of vassals fighting for lower obligations. */
  | { kind: "liberty" };

/** v0.6: vassals banded against their liege (CK3 factions). */
export interface Faction {
  id: number;
  kind: "independence" | "liberty";
  /** The liege they press. */
  target: number;
  /** The first is the leader. */
  members: number[];
  since: number;
  /** Day their ultimatum was sent (undefined: still gathering). */
  ultimatum?: number;
}

/** D-55..D-59: a declared war between two sides. */
export interface War {
  id: number;
  attacker: number;
  defender: number;
  attackers: number[];
  defenders: number[];
  cb: CasusBelli;
  /** Counties that change hands if the attacker wins. */
  goal: number[];
  startTick: number;
  /** Accumulated battle score, positive favours the attacker. */
  battleScore: number;
  /** v0.5: warscore at the start of each month (for the war window's line). */
  hist?: number[];
}

export type PactKind = "nap" | "alliance" | "trade";

export interface Pact {
  a: number;
  b: number;
  kind: PactKind;
  until: number;
}

export interface Truce {
  a: number;
  b: number;
  until: number;
}

export type PeaceKind = "white" | "enforce" | "surrender";

export type BattlePhase = "maneuver" | "main" | "pursuit";

/** One named factor of a side's advantage (D-50), for the battle panel. */
export interface AdvantageFactor {
  label: string;
  value: number;
}

/** A battle in one county between two realms (D-48..D-50). Side 0 attacked, side 1 defends. */
export interface Battle {
  /** v0.4: the phase in which the loser broke ("maneuver" = before the lines closed → wiped out). */
  phaseBroken?: "maneuver" | "main";
  id: number;
  county: number;
  owners: [number, number];
  phase: BattlePhase;
  /** Days spent in the current phase. */
  phaseDay: number;
  days: number;
  roll: [number, number];
  advantage: [AdvantageFactor[], AdvantageFactor[]];
  startMen: [number, number];
  losses: [number, number];
  /** Side that broke (set when pursuit begins), -1 while undecided. */
  loser: -1 | 0 | 1;
}

export type Command =
  | { kind: "spawn"; county: number; /** Scenario: which lord of that land (the holder or one of its lieges). */ realm?: number }
  | { kind: "claim"; county: number }
  | { kind: "raise"; county: number; levyShare: number; regiments: number[]; commander: number }
  | { kind: "move"; army: number; county: number }
  | { kind: "disband"; army: number }
  | { kind: "buyRegiment"; type: RegimentType }
  | { kind: "upgradeRegiment"; regiment: number }
  | { kind: "improve"; casilla: number; improvement: import("./improvements").ImprovementId }
  | { kind: "mint" }
  | { kind: "sellBullion" }
  | { kind: "prospect"; casilla: number }
  | { kind: "buildShip"; county: number; ship: ShipType }
  | { kind: "moveFleet"; fleet: number; county: number }
  | { kind: "boardFleet"; army: number; fleet: number }
  | { kind: "landArmy"; army: number }
  | { kind: "disbandFleet"; fleet: number }
  | { kind: "build"; county: number; building: BuildingId; holding?: number }
  | { kind: "upgradeHolding"; county: number; holding: number }
  | { kind: "convert"; county: number; holding: HoldingKind }
  | { kind: "foundHolding"; county: number; cell: number; holding: HoldingKind }
  | { kind: "buildRoad"; a: number; b: number }
  | { kind: "assignCommander"; army: number; character: number }
  | { kind: "assault"; army: number }
  | { kind: "merge"; army: number; into: number }
  | { kind: "split"; army: number }
  | { kind: "declareWar"; target: number; cb: CasusBelli }
  | { kind: "peace"; war: number; offer: PeaceKind }
  | { kind: "proposePact"; target: number; pact: PactKind }
  | { kind: "breakPact"; target: number }
  | { kind: "createTitle"; duchy: number }
  | { kind: "createDuchy"; title: number; name?: string }
  | { kind: "clearFields"; county: number }
  | { kind: "abandonFields"; county: number }
  | { kind: "renameTitle"; tier: "county" | "duchy" | "kingdom" | "empire" | "realm"; id: number; name: string }
  | { kind: "createHighTitle"; tier: "kingdom" | "empire"; name?: string }
  /** Debug mode (Settings): testing shortcuts, to be removed before release. */
  | { kind: "debug"; op: "gold" | "manpower" | "finish" | "playAs" | "vassalize" | "peace"; target?: number }
  | { kind: "claimHighTitle"; tier: "kingdom" | "empire"; id: number }
  | { kind: "grantCounty"; county: number; knight: number }
  | { kind: "revokeCounty"; county: number }
  | { kind: "offerVassalage"; target: number }
  | { kind: "setObligation"; vassal: number; level: 0 | 1 | 2 }
  | { kind: "absorbVassal"; vassal: number }
  | { kind: "giftVassal"; vassal: number }
  | { kind: "holdFeast" }
  | { kind: "hireMercs"; band: number }
  | { kind: "dismissMercs"; band: number }
  | { kind: "answerChoice"; choice: number; option: number };

export type GameEventKind = "conquest" | "attacked" | "eliminated" | "settled" | "info";

export interface GameEvent {
  tick: number;
  kind: GameEventKind;
  text: string;
  realm: number;
  /** Every realm the event concerns besides `realm` (v0.2: the feed shows only the player's). */
  about?: number[];
  /** v0.6: news of the great realms (wars between crowns, their peace): shown to everyone. */
  great?: boolean;
}

export interface MatchResult {
  winner: number;
  playerWon: boolean;
  reason: "dominance" | "elimination" | "defeat";
}

export type Phase = "spawn" | "play" | "over";

export interface GameState {
  seed: number;
  tick: number;
  /** v0.4: hour of the day 0..23 (battles run hourly). Missing in old saves = 0. */
  hour?: number;
  phase: Phase;
  world: World;
  geo: CountyMap;
  /** v0.2: how armies get from each county to the next (land with fords, or by ship); fixed geography. */
  links: Link[][];
  /** v0.2: roads built between neighbouring counties, by county-pair key ("a-b", a < b). */
  roads: Record<string, Road>;
  /** Owner realm per county (0 = unclaimed). Written only by territory.ts. */
  countyOwner: Uint16Array;
  counties: County[];
  /** D-63: duchies and the duchy of each casilla. */
  duchies: Duchy[];
  countyDuchy: Int32Array;
  /** v0.5: settlement sites and their tags per casilla (sites.ts; rebuilt from the world, capitals forced). */
  sites: Uint8Array;
  /** v0.5: natural resource per casilla (index into RESOURCES + 1, 0 = none). */
  resources: Uint8Array;
  /** v0.5: bumped when county/duchy membership changes. */
  titleVersion?: number;
  /** v0.5: county titles (born with each town) and the county of each casilla (−1 = frontier). */
  countyTitles: Duchy[];
  countyTitle: Int32Array;
  /** v0.5: kingdom titles (made of duchies) and empire titles (made of kingdoms). Missing in old saves. */
  kingdoms?: Duchy[];
  empires?: Duchy[];
  /** v0.5 markets (EU5 style), the market of each cell (−1 none) and the month food was last reckoned. */
  markets?: import("./markets").Market[];
  cellMarket?: Int32Array;
  /** v0.5 caravans: trade routes between neighbouring markets (built with the markets). */
  tradeRoutes?: import("./caravans").TradeRoute[];
  foodMonth?: number;
  nextHoldingId: number;
  claims: Claim[];
  realms: Realm[]; // index = id, realms[0] is a placeholder
  playerId: number;
  armies: Army[];
  nextArmyId: number;
  battles: Battle[];
  nextBattleId: number;
  /** Recent finished battles (newest last), for reports. */
  reports: BattleReport[];
  wars: War[];
  nextWarId: number;
  pacts: Pact[];
  truces: Truce[];
  /** v0.6 Realm Life: decisions waiting on the player, and vassal factions. Missing in old saves. */
  choices?: import("./choices").Choice[];
  nextChoiceId?: number;
  factions?: Faction[];
  /** v0.6: no random events (tests of other systems; a future game option). */
  eventsOff?: boolean;
  /** v0.6 R5: the world's free companies (made on first use). */
  mercBands?: import("./mercs").MercBand[];
  nextFactionId?: number;
  /** Tick each realm last declared a war (aggression memory, D-61). */
  lastAggression: Record<number, number>;
  regiments: Regiment[];
  nextRegimentId: number;
  /** v0.4 navy (missing in old saves). */
  fleets?: Fleet[];
  nextFleetId?: number;
  characters: Character[];
  nextCharacterId: number;
  commands: Command[];
  /** v0.5 mines: units left in each mine's vein (by casilla; filled lazily), the last month mined, prospectors at work. */
  veins?: Record<number, number>;
  mineMonth?: number;
  prospects?: { casilla: number; realm: number; done: number }[];
  /** v0.4.2: how the world was set up (kingdoms and minor lords asked for). */
  setup?: { kingdoms: number; minors: number };
  /** v0.6: a fixed scenario ("kingdoms534"); absent in a free world. */
  scenario?: string;
  /** v0.7: towns over several cells (from the scenario's baked designs); absent = every town in one cell. */
  sprawl?: import("./sprawl").Sprawl[];
  /** v0.5 AI: "army:target" → tick an army found no way there (searched again after 60 days). */
  aiNoWay?: Record<string, number>;
  /** Counties whose owner changed since the renderer last drained this list. */
  changed: number[];
  events: GameEvent[];
  result: MatchResult | null;
  rng: Rng;
}

/** Share of all land (by area) a realm needs for a dominance win. */
export const VICTORY_SHARE = 0.6;
