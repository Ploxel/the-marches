import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { started } from "../../tests/sim/helpers";
import { atWar } from "../../src/sim/game/diplomacy";
import { blocOf, topLiege } from "../../src/sim/game/territory";
import type { GameState } from "../../src/sim/game/types";

const sameSide = (s: GameState, a: number, b: number) => a === b || topLiege(s, a) === topLiege(s, b) || s.wars.some((w) => (w.attackers.includes(a) && w.attackers.includes(b)) || (w.defenders.includes(a) && w.defenders.includes(b)));
const bad = (x: unknown) => typeof x !== "number" || !Number.isFinite(x);
function check(s: GameState, out: Map<string, { n: number; ex: string }>) {
  const add = (k: string, ex: string) => { const e = out.get(k); if (e) e.n++; else out.set(k, { n: 1, ex: `t${s.tick}: ${ex}` }); };
  const alive = (id: number) => !!s.realms[id]?.alive;
  // Realms
  const popSum = new Map<number, number>(), cellCount = new Map<number, number>();
  for (let c = 0; c < s.geo.count; c++) { const o = s.countyOwner[c]!; if (!o) continue; popSum.set(o, (popSum.get(o) ?? 0) + s.counties[c]!.population); cellCount.set(o, (cellCount.get(o) ?? 0) + 1); if (!alive(o)) add("cell owned by dead realm", `cell ${c} owner ${o}`); }
  for (const r of s.realms) {
    if (!r || !r.id) continue;
    for (const k of ["gold", "population", "income", "upkeep", "area", "fertility"] as const) if (bad(r[k])) add(`realm.${k} not finite`, `${r.name} ${k}=${r[k]}`);
    if (r.food !== undefined && (bad(r.food) || r.food < -1e-6)) add("realm.food bad", `${r.name} ${r.food}`);
    if ((r.bullion ?? 0) < 0 || bad(r.bullion ?? 0)) add("realm.bullion bad", `${r.name} ${r.bullion}`);
    if ((r.inflation ?? 0) < 0 || (r.inflation ?? 0) > 0.5001) add("realm.inflation out of range", `${r.name} ${r.inflation}`);
    if (bad(r.provisions ?? 0) || (r.provisions ?? 0) < 0) add("realm.provisions bad", `${r.name} ${r.provisions}`);
    if (!r.alive) continue;
    if (Math.abs((popSum.get(r.id) ?? 0) - r.population) > Math.max(5, r.population * 0.01)) add("realm.population cache drift", `${r.name} cached ${Math.round(r.population)} real ${Math.round(popSum.get(r.id) ?? 0)}`);
    if ((cellCount.get(r.id) ?? 0) !== r.counties) add("realm.counties cache drift", `${r.name} cached ${r.counties} real ${cellCount.get(r.id) ?? 0}`);
    if (r.capital >= 0 && s.countyOwner[r.capital] !== r.id) add("capital not owned", `${r.name} cap ${r.capital} owner ${s.countyOwner[r.capital]}`);
    if (r.capital < 0 && (cellCount.get(r.id) ?? 0) > 0) add("alive realm with land but no capital", `${r.name} cells ${cellCount.get(r.id)}`);
    if (!cellCount.get(r.id) && r.alive) add("alive realm with no land", r.name);
    if (r.liege) { if (!alive(r.liege)) add("vassal of dead liege", `${r.name} -> ${r.liege}`); try { topLiege(s, r.id); } catch { add("liege cycle", r.name); } if (r.liege === r.id) add("own liege", r.name); }
    if (r.gold < -100000) add("absurd debt", `${r.name} ${Math.round(r.gold)}`);
    if (r.gold > 1e6) add("absurd treasury", `${r.name} ${Math.round(r.gold)}`);
  }
  // Counties
  for (const k of s.counties) {
    if (bad(k.population) || k.population < -1e-6) add("county.population bad", `${k.id} ${k.population}`);
    if (k.food !== undefined && (bad(k.food) || k.food < -1e-6)) add("county.food bad", `${k.id} ${k.food}`);
    if (bad(k.levies) || k.levies < -1e-6) add("county.levies bad", `${k.id} ${k.levies}`);
    if ((k.devastation ?? 0) < 0 || (k.devastation ?? 0) > 1.0001) add("devastation out of range", `${k.id} ${k.devastation}`);
    if (k.occupier && !alive(k.occupier)) add("occupied by dead realm", `${k.id} ${k.occupier}`);
    if (k.occupier && k.occupier === s.countyOwner[k.id]) add("occupied by its own owner", `${k.id}`);
    if (k.occupier && !atWar(s, k.occupier, s.countyOwner[k.id]!)) add("occupation without a war", `cell ${k.id} occ ${k.occupier} owner ${s.countyOwner[k.id]}`); // wars count through lieges
    if (k.spread && s.countyOwner[k.spread.cell]) add("spread target already owned", `${k.id} -> ${k.spread.cell}`);
    if (k.development < 0 || k.development > 100.001 || bad(k.development)) add("development out of range", `${k.id} ${k.development}`);
  }
  // Armies & regiments
  const armyIds = new Set(s.armies.map((a) => a.id));
  for (const a of s.armies) {
    if (bad(a.size) || a.size < 0) add("army.size bad", `${a.id} ${a.size}`);
    if (a.size < 1 && !a.battle) add("empty army lingering", `${a.id}`);
    if (bad(a.morale) || a.morale < 0 || a.morale > 1.0001) add("army.morale out of range", `${a.id} ${a.morale}`);
    if (a.supplies !== undefined && (bad(a.supplies) || a.supplies < 0)) add("army.supplies bad", `${a.id} ${a.supplies}`);
    if (!alive(a.owner)) add("army of dead realm", `${a.id} ${a.owner}`);
    if (a.county < 0 || a.county >= s.geo.count) add("army county invalid", `${a.id} ${a.county}`);
    if (a.battle && !s.battles.some((b) => b.id === a.battle)) add("army in missing battle", `${a.id} b${a.battle}`);
    if (a.levies < -1e-6 || bad(a.levies)) add("army.levies bad", `${a.id} ${a.levies}`);
    const regs = s.regiments.filter((r) => r.army === a.id).reduce((t, r) => t + r.size, 0);
    if (Math.abs(regs + a.levies - a.size) > 2) add("army size != levies + regiments", `${a.id} size ${a.size.toFixed(0)} lev ${a.levies.toFixed(0)} regs ${regs.toFixed(0)}`);
    if (a.state === "siege" && !a.path.length && s.countyOwner[a.county] === a.owner && !s.counties[a.county]!.occupier) add("sieging own land", `${a.id}`); // retaking an occupied cell is fine
  }
  for (const r of s.regiments) {
    if (r.army && !armyIds.has(r.army)) add("regiment in missing army", `${r.id} army ${r.army}`);
    if (bad(r.size) || r.size < 0) add("regiment.size bad", `${r.id} ${r.size}`);
    if ((r.recruits ?? 0) < 0) add("regiment.recruits negative", `${r.id} ${r.recruits}`);
  }
  for (const c of s.characters) if (c.alive && c.army && !armyIds.has(c.army)) add("character leads missing army", `${c.id} ${c.army}`);
  // Diplomacy
  for (const w of s.wars) {
    if (!alive(w.attacker) || !alive(w.defender)) add("war with dead leader", `w${w.id}`);
    for (const x of [...w.attackers, ...w.defenders]) if (!alive(x)) add("war side member dead", `w${w.id} ${x}`);
    if (w.attackers.some((x) => w.defenders.includes(x))) add("realm on both sides", `w${w.id}`);
    if (s.wars.some((v) => v !== w && ((v.attacker === w.attacker && v.defender === w.defender)))) add("duplicate war", `w${w.id}`);
  }
  for (const p of s.pacts) { if (!alive(p.a) || !alive(p.b)) add("pact with dead realm", `${p.a}-${p.b}`); if (p.kind !== "trade" && s.wars.some((w) => (w.attackers.includes(p.a) && w.defenders.includes(p.b)) || (w.attackers.includes(p.b) && w.defenders.includes(p.a)))) add("at war despite pact", `${p.kind} ${p.a}-${p.b}`); }
  // Titles
  for (const t of [...s.countyTitles, ...s.duchies, ...(s.kingdoms ?? []), ...(s.empires ?? [])]) if (t.holder && !alive(t.holder)) add("title held by dead realm", `${t.name} ${t.holder}`);
  // Markets
  for (const m of s.markets ?? []) { const sum = Object.values(m.influence ?? {}).reduce((a, b) => a + b, 0); if (sum > 0 && Math.abs(sum - 1) > 0.01) add("market influence not summing to 1", `${m.name} ${sum.toFixed(3)}`); if (bad(m.foodPrice) || m.foodPrice <= 0) add("market.foodPrice bad", `${m.name} ${m.foodPrice}`); if (bad(m.stock) || m.stock < -1e-6) add("market.stock bad", `${m.name} ${m.stock}`); for (const [k, v] of Object.entries(m.prices ?? {})) if (bad(v)) add("market price NaN", `${m.name} ${k}`); }
  // Battles
  for (const b of s.battles) for (const side of [0, 1] as const) if (b.loser === -1 && !s.armies.some((a) => a.battle === b.id && sameSide(s, a.owner, b.owners[side]))) add("battle side with no armies", `b${b.id} side ${side}`);
  void blocOf;
}

test("invariants", () => {
  for (const seed of [5, 13, 41, 77]) {
    const s = started(seed);
    const out = new Map<string, { n: number; ex: string }>();
    const t0 = Date.now();
    let evs = 0;
    for (let d = 0; d < 360 * 8 && s.phase === "play"; d++) { step(s); if (d % 30 === 0) check(s, out); }
    evs = s.events.length;
    console.log(`=== seed ${seed}: ${((Date.now() - t0) / 1000).toFixed(0)}s, tick ${s.tick}, phase ${s.phase}, events ${evs}, wars ${s.nextWarId - 1}, armies ${s.armies.length}, regs ${s.regiments.length}, alive ${s.realms.filter((r) => r?.alive).length}`);
    for (const [k, v] of [...out].sort((a, b) => b[1].n - a[1].n)) console.log(`  [${v.n}] ${k} — ${v.ex}`);
  }
}, 3600000);
