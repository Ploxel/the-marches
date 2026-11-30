// The navy (v0.4, after EU5): ships built in coastal counties, fleets that sail the sea routes between
// ports (routes.ts sea links), carry armies, fight other fleets and blockade enemy ports.
//
// Ships: galleys (cheap, strong in the shallows, weak on the open sea), cogs (fast, carry some men),
// warships (the line of battle) and transports (carry many men, fight poorly). A fleet sails at its
// slowest ship. Armies board a fleet in the same port and land on their own when it reaches the end of
// its course. Hired ships (CK3-style embarking, armies.ts) remain for realms without a fleet: slower,
// dearer and defenceless. Two hostile fleets in the same port fight; men aboard sunk ships drown.
// A hostile fleet in your port blockades it: its trade and tax fall by a quarter.
import type { Army, Fleet, GameState, Realm, ShipType } from "./types";
import { MinHeap } from "./heap";
import { atWar } from "./diplomacy";
import { applyLosses } from "./armyUnits";
import { countyName } from "./counties";

export interface ShipStats {
  label: string;
  attack: number;
  hull: number;
  /** km per day */
  speed: number;
  /** men carried */
  capacity: number;
  cost: number;
  upkeep: number;
  days: number;
  blurb: string;
}

export const SHIPS: Record<ShipType, ShipStats> = {
  galley: { label: "Galley", attack: 6, hull: 8, speed: 70, capacity: 50, cost: 60, upkeep: 0.6, days: 60, blurb: "Oars and rams: strong in the shallows, poor on the open sea." },
  cog: { label: "Cog", attack: 4, hull: 10, speed: 90, capacity: 150, cost: 80, upkeep: 0.8, days: 75, blurb: "Fast round-hulled trader; carries some men." },
  warship: { label: "Warship", attack: 14, hull: 22, speed: 75, capacity: 100, cost: 200, upkeep: 2, days: 140, blurb: "Castled great ship: the line of battle." },
  transport: { label: "Transport", attack: 1, hull: 8, speed: 60, capacity: 400, cost: 70, upkeep: 0.5, days: 60, blurb: "Broad hulk for men and horses; helpless in a fight." },
};
export const SHIP_TYPES = Object.keys(SHIPS) as ShipType[];
const NO_SHIPS = (): Record<ShipType, number> => ({ galley: 0, cog: 0, warship: 0, transport: 0 });
const BLOCKADE_TAX = 0.75;
const LANDING_DAYS = 2;

export const fleetsOf = (state: GameState, realm: number): Fleet[] => (state.fleets ?? []).filter((f) => f.owner === realm);
export const shipCount = (f: Fleet): number => SHIP_TYPES.reduce((s, t) => s + f.ships[t], 0);
export const fleetCapacity = (f: Fleet): number => SHIP_TYPES.reduce((s, t) => s + f.ships[t] * SHIPS[t].capacity, 0);
export const carried = (state: GameState, f: Fleet): Army[] => state.armies.filter((a) => a.fleet === f.id);
export const carriedMen = (state: GameState, f: Fleet): number => carried(state, f).reduce((s, a) => s + a.size, 0);

/** A fleet sails at its slowest ship (km/day). */
export function fleetSpeed(f: Fleet): number {
  let v = Infinity;
  for (const t of SHIP_TYPES) if (f.ships[t] > 0) v = Math.min(v, SHIPS[t].speed);
  return Number.isFinite(v) ? v : 60;
}

/** A coastal county with sea routes and a built settlement can build ships. */
export function isPort(state: GameState, county: number): boolean {
  return (state.links[county] ?? []).some((l) => l.sea);
}

export function shipBlocker(state: GameState, realm: Realm, county: number, ship: ShipType): string | null {
  const data = state.counties[county];
  if (!data || state.countyOwner[county] !== realm.id) return "Not your county.";
  if (!isPort(state, county)) return "No sea routes here: not a port.";
  if (!data.holdings.some((h) => h.daysLeft <= 0)) return "Found a settlement here first: it will be the shipyard.";
  if (data.shipyard) return `A ${SHIPS[data.shipyard.type].label.toLowerCase()} is already on the slipway (${data.shipyard.daysLeft} days).`;
  if (data.occupier) return "Occupied.";
  if (realm.gold < SHIPS[ship].cost) return `Needs ${SHIPS[ship].cost} gold.`;
  return null;
}

export function buildShip(state: GameState, realm: Realm, county: number, ship: ShipType): boolean {
  if (shipBlocker(state, realm, county, ship)) return false;
  realm.gold -= SHIPS[ship].cost;
  state.counties[county]!.shipyard = { type: ship, daysLeft: SHIPS[ship].days };
  return true;
}

/** Sea path between two ports (Dijkstra over sea links), or null. */
export function findSeaPath(state: GameState, from: number, to: number): number[] | null {
  if (from === to) return [];
  const dist = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>();
  const heap = new MinHeap();
  heap.push(0, from);
  while (heap.size) {
    const c = heap.pop()!;
    if (c === to) break;
    const d = dist.get(c)!;
    for (const l of state.links[c] ?? []) {
      if (!l.sea) continue;
      const nd = d + l.km;
      if (nd < (dist.get(l.to) ?? Infinity)) {
        dist.set(l.to, nd);
        prev.set(l.to, c);
        heap.push(nd, l.to);
      }
    }
  }
  if (!prev.has(to)) return null;
  const path: number[] = [];
  for (let c = to; c !== from; c = prev.get(c)!) path.unshift(c);
  return path;
}

export function moveFleet(state: GameState, fleet: Fleet, to: number): boolean {
  const path = findSeaPath(state, fleet.county, to);
  if (!path) return false;
  fleet.path = path;
  fleet.progress = 0;
  return true;
}

export function boardBlocker(state: GameState, army: Army, fleet: Fleet): string | null {
  if (army.owner !== fleet.owner) return "Not your fleet.";
  if (army.fleet) return "Already aboard.";
  if (army.county !== fleet.county || fleet.path.length) return "The fleet must be in the army's port.";
  if (army.battle || army.state === "routed" || army.state === "gathering") return "The army can't board now.";
  const room = fleetCapacity(fleet) - carriedMen(state, fleet);
  if (army.size > room) return `Not enough room: ${Math.round(room)} places for ${Math.round(army.size)} men.`;
  return null;
}

export function boardFleet(state: GameState, army: Army, fleet: Fleet): boolean {
  if (boardBlocker(state, army, fleet)) return false;
  army.fleet = fleet.id;
  army.path = [];
  army.progress = 0;
  army.state = "idle";
  army.siege = 0;
  return true;
}

/** Land an army from its fleet into the fleet's port (two days of disembarking). */
export function landArmy(state: GameState, army: Army): boolean {
  const fleet = (state.fleets ?? []).find((f) => f.id === army.fleet);
  if (!fleet || fleet.path.length) return false;
  army.fleet = 0;
  army.county = fleet.county;
  army.state = "gathering";
  army.readyTick = state.tick + LANDING_DAYS;
  return true;
}

export function newFleet(state: GameState, owner: number, county: number): Fleet {
  state.fleets ??= [];
  state.nextFleetId ??= 1;
  const f: Fleet = { id: state.nextFleetId++, owner, county, path: [], progress: 0, ships: NO_SHIPS(), morale: 1, fighting: false };
  state.fleets.push(f);
  return f;
}

/** Gold per month for a realm's ships. */
export function fleetUpkeep(state: GameState, realm: number): number {
  let sum = 0;
  for (const f of fleetsOf(state, realm)) for (const t of SHIP_TYPES) sum += f.ships[t] * SHIPS[t].upkeep;
  return sum;
}

/** Tax factor of a county blockaded by an enemy fleet in its port. */
export function blockadeFactor(state: GameState, county: number): number {
  const owner = state.countyOwner[county]!;
  if (!owner) return 1;
  return (state.fleets ?? []).some((f) => f.county === county && !f.path.length && f.owner !== owner && shipCount(f) > 0 && atWar(state, f.owner, owner)) ? BLOCKADE_TAX : 1;
}

/** Ship damage in a fight: galleys shine in shallow coastal water and suffer on the open sea. */
function fleetAttack(state: GameState, f: Fleet, county: number): number {
  const shallow = (state.links[county] ?? []).some((l) => !l.sea && l.water > 0) ? 1.4 : 0.8;
  let a = 0;
  for (const t of SHIP_TYPES) a += f.ships[t] * SHIPS[t].attack * (t === "galley" ? shallow : 1);
  return a * (0.5 + f.morale * 0.5) * (0.85 + state.rng() * 0.3);
}

/** Sink ships by hull, transports and weakest first; men aboard sunk ships drown. */
function takeDamage(state: GameState, f: Fleet, dmg: number): void {
  const before = shipCount(f);
  const cap0 = fleetCapacity(f);
  let left = dmg;
  for (const t of ["transport", "galley", "cog", "warship"] as ShipType[]) {
    while (left > 0 && f.ships[t] > 0) {
      const share = Math.min(1, left / SHIPS[t].hull);
      if (share < 1 && state.rng() > share) {
        left = 0;
        break;
      }
      f.ships[t]--;
      left -= SHIPS[t].hull;
    }
  }
  const lostFrac = before ? (before - shipCount(f)) / before : 0;
  f.morale = Math.max(0, f.morale - lostFrac * 2);
  const cap1 = fleetCapacity(f);
  if (cap0 > 0 && cap1 < cap0) {
    const drown = 1 - cap1 / cap0;
    for (const a of carried(state, f)) applyLosses(state, a, a.size * drown);
  }
}

/** Daily: ships come off the slipways, fleets sail, hostile fleets in one port fight, armies land. */
export function navyTick(state: GameState): void {
  state.fleets ??= [];
  // Shipyards
  for (const c of state.counties) {
    if (!c.shipyard) continue;
    if (c.occupier) continue;
    if (--c.shipyard.daysLeft > 0) continue;
    const owner = state.countyOwner[c.id]!;
    const type = c.shipyard.type;
    c.shipyard = null;
    if (!owner) continue;
    const f = state.fleets.find((x) => x.owner === owner && x.county === c.id && !x.path.length) ?? newFleet(state, owner, c.id);
    f.ships[type]++;
    if (owner === state.playerId) state.events.push({ tick: state.tick, kind: "info", text: `A ${SHIPS[type].label.toLowerCase()} is launched at ${countyName(state, c.id)}.`, realm: owner });
  }
  // Sailing
  for (const f of state.fleets) {
    f.fighting = false;
    if (!f.path.length) {
      f.morale = Math.min(1, f.morale + 0.02);
      continue;
    }
    const next = f.path[0]!;
    const link = (state.links[f.county] ?? []).find((l) => l.sea && l.to === next);
    f.progress += fleetSpeed(f) / Math.max(1, link?.km ?? 100);
    if (f.progress >= 1) {
      f.progress = 0;
      f.county = next;
      f.path.shift();
      for (const a of carried(state, f)) a.county = next;
      // End of the course: armies aboard land on their own.
      if (!f.path.length) for (const a of carried(state, f)) landArmy(state, a);
    }
  }
  // Naval battles: hostile fleets in the same port (or arriving in it).
  const byPort = new Map<number, Fleet[]>();
  for (const f of state.fleets) if (shipCount(f) > 0 && f.progress === 0) byPort.set(f.county, [...(byPort.get(f.county) ?? []), f]);
  for (const [county, here] of byPort) {
    for (const a of here) for (const b of here) {
      if (a.id >= b.id || !atWar(state, a.owner, b.owner) || shipCount(a) === 0 || shipCount(b) === 0) continue;
      a.fighting = b.fighting = true;
      const da = fleetAttack(state, a, county), db = fleetAttack(state, b, county);
      takeDamage(state, b, da * 0.35);
      takeDamage(state, a, db * 0.35);
      for (const [loser, winner] of [[a, b], [b, a]] as const) {
        if (shipCount(loser) > 0 && loser.morale >= 0.25) continue;
        // Beaten: flee to the nearest own port.
        const home = nearestOwnPort(state, loser);
        if (home >= 0 && home !== loser.county) moveFleet(state, loser, home);
        if (loser.owner === state.playerId || winner.owner === state.playerId) {
          const won = winner.owner === state.playerId;
          state.events.push({ tick: state.tick, kind: won ? "conquest" : "attacked", text: `${won ? "Victory" : "Defeat"} at sea off ${countyName(state, county)}.`, realm: state.realms[won ? loser.owner : winner.owner]!.id, about: [a.owner, b.owner] });
        }
      }
    }
  }
  // Empty fleets with nobody aboard sink out of the books.
  state.fleets = state.fleets.filter((f) => shipCount(f) > 0 || carried(state, f).length > 0);
  for (const a of state.armies) if (a.fleet && !state.fleets.some((f) => f.id === a.fleet)) applyLosses(state, a, a.size); // the sea took them
}

function nearestOwnPort(state: GameState, f: Fleet): number {
  let best = -1, bestD = Infinity;
  const fc = state.geo.counties[f.county]!;
  for (let c = 0; c < state.countyOwner.length; c++) {
    if (state.countyOwner[c] !== f.owner || !isPort(state, c)) continue;
    const g = state.geo.counties[c]!;
    const d = Math.hypot(g.x - fc.x, g.y - fc.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}
