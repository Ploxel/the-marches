// Urban sprawl (v0.7, town designs): a baked town may cover several cells. Its
// outer ("urban") cells belong to the seat's settlement: they hold no settlement of
// their own, are nobody's fields, count as taken for town spacing, hold people as a
// town does (a town-like cap) and pay tax and raise levies at the seat's rates. The
// town's food comes from all its cells, and it is drawn as one place.
//
// Ownership: the seat decides. An outer cell counts only while it has the seat's
// owner and the seat's settlement stands; a cell taken by another realm drops out of
// the town (its people stay, on ordinary land) until the two are reunited. Nothing is
// stored about that: membership is worked out from the owners each time.
//
// Data: `state.sprawl` (optional; old saves have none) lists each town's seat and its
// outer cells. It is set from the scenario's baked designs at the start.
import type { County, GameState, Holding } from "./types";
import type { DesignIssue, TownDesign } from "../world/townDesign";

export interface Sprawl {
  /** Seat cell (state index). */
  seat: number;
  /** Outer cells (state indices), seat excluded. */
  cells: number[];
}

// casilla → seat of the town it belongs to (−1), per sprawl list (rebuilt when the list is replaced).
const index = new WeakMap<Sprawl[], Int32Array>();
const seats = new WeakMap<Sprawl[], Map<number, number[]>>();

function lookup(state: GameState): Int32Array | null {
  const list = state.sprawl;
  if (!list?.length) return null;
  let idx = index.get(list);
  if (!idx) {
    idx = new Int32Array(state.counties.length).fill(-1);
    const bySeat = new Map<number, number[]>();
    for (const s of list) {
      bySeat.set(s.seat, s.cells);
      for (const c of s.cells) if (c >= 0 && c < idx.length && c !== s.seat) idx[c] = s.seat;
    }
    index.set(list, idx);
    seats.set(list, bySeat);
  }
  return idx;
}

const townHolding = (c: County): Holding | undefined => c.holdings.find((h) => h.daysLeft <= 0 && h.kind !== "castle") ?? c.holdings.find((h) => h.daysLeft <= 0);

/** The seat of the town this outer cell belongs to right now (same owner, seat standing), or −1. */
export function urbanSeat(state: GameState, c: number): number {
  const idx = lookup(state);
  if (!idx) return -1;
  const s = idx[c]!;
  if (s < 0) return -1;
  const o = state.countyOwner[c]!;
  if (!o || o !== state.countyOwner[s] || !townHolding(state.counties[s]!)) return -1;
  return s;
}

/** Outer cells that count for a seat's town right now. */
export function urbanCellsOf(state: GameState, seat: number): number[] {
  if (!lookup(state)) return [];
  const all = seats.get(state.sprawl!)!.get(seat);
  if (!all?.length) return [];
  return all.filter((c) => urbanSeat(state, c) === seat);
}

/** Every outer cell a seat's town may cover (whoever holds them now). */
export function sprawlCellsOf(state: GameState, seat: number): number[] {
  if (!lookup(state)) return [];
  return seats.get(state.sprawl!)!.get(seat)?.slice() ?? [];
}

/** People of a town over all its cells (the seat's and its outer cells'). */
export function townPeople(state: GameState, seat: number): { population: number; peak: number } {
  let population = state.counties[seat]!.population, peak = state.counties[seat]!.peak;
  for (const c of urbanCellsOf(state, seat)) {
    population += state.counties[c]!.population;
    peak += state.counties[c]!.peak;
  }
  return { population, peak };
}

// ---------- designs → sim ----------

/** Cells (state indices) of a design: water and unknown cells left out. */
export function designCasillas(state: GameState, d: TownDesign): number[] {
  const out: number[] = [];
  for (const cell of d.cells) {
    const c = cell >= 0 && cell < state.geo.cellCounty.length ? state.geo.cellCounty[cell]! : -1;
    if (c >= 0 && !out.includes(c)) out.push(c);
  }
  return out;
}

/** Checks of a design against the world and the game: cells, settlements, owners, spacing. */
export function designIssues(state: GameState, d: TownDesign, others: TownDesign[] = []): DesignIssue[] {
  const out: DesignIssue[] = [];
  const geo = state.geo;
  const seat = d.cell >= 0 && d.cell < geo.cellCounty.length ? geo.cellCounty[d.cell]! : -1;
  if (seat < 0) return [{ level: "error", msg: "The seat cell is water or off the map." }];
  if (!state.counties[seat]!.holdings.some((h) => h.kind !== "castle") && !d.holding) out.push({ level: "warning", msg: "No town stands at the seat yet (the design shows once one does)." });
  const mine = new Set<number>();
  for (const cell of d.cells) {
    const c = cell >= 0 && cell < geo.cellCounty.length ? geo.cellCounty[cell]! : -1;
    if (c < 0) {
      out.push({ level: "error", msg: `Cell ${cell} is water or off the map.` });
      continue;
    }
    mine.add(c);
  }
  // Joined: every cell reaches the seat through cells of the town.
  const seen = new Set([seat]);
  const queue = [seat];
  while (queue.length) for (const nb of geo.counties[queue.pop()!]!.neighbors) if (mine.has(nb) && !seen.has(nb)) seen.add(nb), queue.push(nb);
  if (seen.size < mine.size) out.push({ level: "error", msg: `${mine.size - seen.size} cell(s) are not joined to the seat.` });
  const owner = state.countyOwner[seat]!;
  const title = state.countyTitle?.[seat] ?? -1;
  const townAt = (c: number) => state.counties[c]!.holdings.some((h) => h.kind !== "castle");
  for (const c of mine) {
    if (c === seat) continue;
    const name = geo.counties[c]!.name;
    if (state.counties[c]!.holdings.length) out.push({ level: "error", msg: `${name}: another settlement stands in this cell.` });
    if (state.countyOwner[c] !== owner) out.push({ level: "error", msg: `${name}: not held by the seat's lord (the seat decides — it would not count).` });
    else if (title >= 0 && (state.countyTitle?.[c] ?? -1) !== title) out.push({ level: "warning", msg: `${name}: in another county title than the seat.` });
    for (const nb of geo.counties[c]!.neighbors) {
      if (!mine.has(nb) && townAt(nb)) out.push({ level: "warning", msg: `${name}: next to ${state.counties[nb]!.holdings[0]!.name} (towns keep a cell apart).` });
    }
  }
  for (const o of others) {
    if (o.id === d.id) continue;
    const shared = designCasillas(state, o).filter((c) => mine.has(c));
    if (shared.length) out.push({ level: "error", msg: `Overlaps the town ${o.name ?? o.id} (${shared.length} cell(s)).` });
  }
  return out;
}

/**
 * Scenario start: lay the baked designs onto the game — each town's outer cells, and the
 * name and holding kind a design sets. Broken parts are skipped with a warning, never thrown.
 */
export function applyTownDesigns(state: GameState, designs: TownDesign[]): string[] {
  const warnings: string[] = [];
  const taken = new Set<number>();
  const list: Sprawl[] = [];
  for (const d of designs) {
    const seat = d.cell >= 0 && d.cell < state.geo.cellCounty.length ? state.geo.cellCounty[d.cell]! : -1;
    if (seat < 0) {
      warnings.push(`${d.id}: the seat is water — skipped.`);
      continue;
    }
    const county = state.counties[seat]!;
    const h = townHolding(county);
    if (!h) {
      warnings.push(`${d.id}: no settlement at the seat — skipped.`);
      continue;
    }
    if (d.name) {
      h.name = d.name;
      const t = state.countyTitle?.[seat] ?? -1;
      const title = t >= 0 ? state.countyTitles[t] : undefined;
      if (title && title.seat === seat) title.name = `County of ${d.name}`;
    }
    if (d.holding && d.holding !== h.kind) {
      h.kind = d.holding;
      if (county.holdings[0] === h) county.kind = d.holding;
    }
    taken.add(seat);
    const cells: number[] = [];
    for (const c of designCasillas(state, d)) {
      if (c === seat) continue;
      const k = state.counties[c]!;
      if (k.holdings.length || taken.has(c)) {
        warnings.push(`${d.id}: ${state.geo.counties[c]!.name} is already a settlement or part of another town — left out.`);
        continue;
      }
      taken.add(c);
      k.worked = false;
      k.fieldWorks = null;
      cells.push(c);
    }
    if (cells.length) list.push({ seat, cells });
  }
  if (list.length) state.sprawl = list;
  return warnings;
}
