// Town lab (v0.7, dev tool): the town generator on its own — no game, no sim — to try changes
// to it and see them at once, in real units. Open /town-lab.html on the dev server.
//
// - Sites: synthetic (flat, river, coast, estuary, lake, pass) or real (a world cell, or a baked town
//   from towns-534.json) with the world's water, cells ("casillas") and roads.
// - A grid of seeds side by side; click one for a large view with pan, zoom and a readout under the mouse.
// - Numbers per plan in metres and km (1 tile = kmPerTile km, 1 subcell = 1/32 tile), timings, a fingerprint.
// - Baseline: freeze the current plans (fingerprints, numbers, images); after a code change every panel
//   says whether it changed and by how much; hold B to see the baseline image.
// Settings live in the URL, so a reload (Vite reloads on every edit of the generator) keeps them.
import { loadWorld } from "../render/loadWorld";
import { cellDesignGeo } from "../render/townDesign";
import { polyArea, type WardKind } from "../render/townPlan";
import { EMPTY_CELL, ROAD_CELL } from "../render/townGrid";
import { SubGrid, SUB } from "../sim/world/subcells";
import type { World, WorldTiles } from "../sim/world/world";
import { LAYOUT_VARIANTS, parseTownFile, type SeatKind, type TownDesign } from "../sim/world/townDesign";
import { settlementTier, tierName, townProfile, worldTownSite } from "../sim/game/towns";
import { runLab, type LabRun, type LabSettings } from "./run";
import { accessReport } from "../render/townWalk";
import { allTileBuildings, BUILDING_TYPES, buildingLights, STONE_KINDS, T, tileAccess, tileDry, tileTown, tileWindow, type Raster, type TileBuilding, type TileKind, type TileTown, type TownStyle, type RoofKind } from "../render/townTiles";
import { buildingsOf, fineTown, STONE, type BuildingKind, type FineBuilding, type FineTown, type Zone } from "../render/townFine";
import { subcellMetres, type PlanStats } from "./stats";
import { SYNTHETIC, syntheticSite, type Site, type SyntheticKind } from "./terrain";

const WORLD_URL = `${import.meta.env.BASE_URL}world/avantrere`;
const WARD_COLOR: Record<WardKind, string> = {
  market: "#e8c560", castle: "#8d8f9e", cathedral: "#b6a6dd", merchant: "#d8843e", patriciate: "#5c83cc",
  craft: "#a8653a", common: "#c9b98e", military: "#c8423e", slum: "#7f6450", farm: "#93b45e",
};
const LAYERS = ["wards", "lots", "unshown", "roads", "wall", "water", "cells", "tiles", "subcells", "marks", "access", "scale", "night"] as const;
type Layer = (typeof LAYERS)[number];

interface Config extends LabSettings {
  site: string; // synthetic kind, "cell:N" or "baked:N"
  grid: number;
  roads: number;
  riverWidth: number;
  view: "plan" | "raster" | "real" | "vector" | "catalog";
  zoom: number; // px per tile; 0 = fit
  layers: Layer[];
}

const DEFAULT: Config = {
  site: "river", seed: 1, grid: 4, pop: 3000, variant: "radial", rural: false, density: 0.5, extraCells: 0, reach: 0,
  seat: undefined, roads: 4, riverWidth: 2, view: "plan", zoom: 0, layers: ["wards", "lots", "roads", "wall", "water", "cells", "tiles", "marks"],
};

function readConfig(): Config {
  const c: Config = { ...DEFAULT, layers: DEFAULT.layers.slice() };
  const q = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of q) {
    if (!(k in c)) continue;
    const cur = (c as unknown as Record<string, unknown>)[k];
    if (k === "layers") c.layers = v.split(",").filter((x): x is Layer => (LAYERS as readonly string[]).includes(x));
    else if (k === "seat") c.seat = (v || undefined) as SeatKind | undefined;
    else if (typeof cur === "number") (c as unknown as Record<string, number>)[k] = Number(v);
    else if (typeof cur === "boolean") (c as unknown as Record<string, boolean>)[k] = v === "1";
    else (c as unknown as Record<string, string>)[k] = v;
  }
  return c;
}

function writeConfig(c: Config): void {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(c)) {
    if (v === undefined) continue;
    q.set(k, Array.isArray(v) ? v.join(",") : typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  }
  try {
    history.replaceState(null, "", `#${q}`);
  } catch {
    /* a sandboxed page (the claude.ai viewer) may refuse: settings then last only this visit */
  }
}

/** localStorage, or nothing where the page may not use it (sandboxed viewers). */
function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// ---------- world (real sites), loaded on demand ----------

let worldP: Promise<{ world: World; tiles: WorldTiles; grid: SubGrid; baked: TownDesign[] }> | null = null;
function realWorld() {
  worldP ??= (async () => {
    const { world, tiles } = await loadWorld(WORLD_URL);
    let baked: TownDesign[] = [];
    try {
      baked = parseTownFile(await (await fetch(`${WORLD_URL}/towns-534.json`)).json()).towns;
    } catch {
      /* no baked towns */
    }
    return { world, tiles, grid: new SubGrid(world, tiles), baked };
  })();
  return worldP;
}

let kmPerTile = 4; // Avantrère; replaced by the world's once loaded

async function siteOf(c: Config): Promise<{ site: Site; design?: TownDesign; world?: World; tiles?: WorldTiles }> {
  const [kind, num] = c.site.split(":");
  if (kind === "cell" || kind === "baked") {
    const { world, tiles, grid, baked } = await realWorld();
    kmPerTile = world.kmPerTile;
    const cell = Number(num);
    if (!(cell >= 0 && cell < world.cellCount) || world.water[cell]) throw new Error(`Cell ${num} is water or off the map.`);
    const design = kind === "baked" ? baked.find((d) => d.cell === cell) : undefined;
    if (kind === "baked" && !design) throw new Error(`No baked design at cell ${cell}.`);
    const x = design ? design.centre[0] : world.cx[cell]!, y = design ? design.centre[1] : world.cy[cell]!;
    const geo = cellDesignGeo(world, tiles, grid, cell, x, y, design?.holding ?? c.seat, design ? !!design.rural : c.rural);
    return { site: { label: `${kind} ${cell}`, x, y, geo, isWaterSub: (sx, sy) => grid.isWaterSub(sx, sy), cell, town: worldTownSite(world, cell) }, design, world, tiles };
  }
  return { site: syntheticSite((SYNTHETIC as readonly string[]).includes(kind!) ? (kind as SyntheticKind) : "flat", { roads: c.roads, riverWidth: c.riverWidth }) };
}

// ---------- baseline ----------

interface BaseEntry { hash: string; stats: PlanStats; planMs: number; img?: string }
const BASE_KEY = "marches.townLab.baseline.v1";
const settingsKey = (c: Config) => JSON.stringify([c.site, c.pop, c.variant, c.seat ?? "", c.rural, c.density, c.extraCells, c.reach, c.roads, c.riverWidth]);
function loadBaseline(): { key: string; seeds: Record<string, BaseEntry> } | null {
  try {
    return JSON.parse(store()?.getItem(BASE_KEY) ?? "null");
  } catch {
    return null;
  }
}

// ---------- page ----------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cfg = readConfig();
let runs: { seed: number; run: LabRun }[] = [];
let ctx: { site: Site; design?: TownDesign; world?: World; tiles?: WorldTiles } | null = null;
let focus = -1; // the panel shown large, or −1 for the grid
let gridSeed = 0; // the grid's first seed while one panel is shown large
let view = { cx: 0, cy: 0, k: 0 }; // focus view: centre (tiles), px per tile
let showBase = false;
let hover: { x: number; y: number } | null = null;

function control(): void {
  const side = $("side");
  side.innerHTML = "";
  const row = (label: string, el: HTMLElement, tip = "") => {
    const r = document.createElement("label");
    r.className = "row";
    r.title = tip;
    r.append(Object.assign(document.createElement("span"), { textContent: label }), el);
    side.append(r);
  };
  const num = (key: keyof Config, min: number, max: number, step: number, tip: string) => {
    const i = Object.assign(document.createElement("input"), { type: "number", min: String(min), max: String(max), step: String(step), value: String(cfg[key] ?? "") });
    i.onchange = () => set({ [key]: Number(i.value) } as Partial<Config>);
    row(String(key), i, tip);
  };
  const sel = (key: keyof Config, opts: string[], tip: string, labels?: string[]) => {
    const s = document.createElement("select");
    opts.forEach((o, k) => s.append(new Option(labels?.[k] ?? (o || "—"), o)));
    s.value = String(cfg[key] ?? "");
    s.onchange = () => set({ [key]: key === "grid" ? Number(s.value) : s.value || undefined } as Partial<Config>);
    row(String(key), s, tip);
  };
  side.append(Object.assign(document.createElement("h1"), { textContent: "Town lab" }));
  side.append(Object.assign(document.createElement("div"), { className: "muted", textContent: "The generator alone. Edit src/render/townPlan.ts: the page reloads with the same settings." }));
  side.append(Object.assign(document.createElement("h2"), { textContent: "Site" }));
  const site = document.createElement("select");
  for (const s of SYNTHETIC) site.append(new Option(`synthetic: ${s}`, s));
  site.append(new Option("real cell…", "cell"));
  site.append(new Option("baked town…", "baked"));
  site.value = cfg.site.includes(":") ? cfg.site.split(":")[0]! : cfg.site;
  const cellIn = Object.assign(document.createElement("input"), { type: "number", placeholder: "world cell", value: cfg.site.split(":")[1] ?? "18586", style: "width:90px" });
  const bakedSel = document.createElement("select");
  const applySite = () => {
    const k = site.value;
    cellIn.style.display = k === "cell" ? "" : "none";
    bakedSel.style.display = k === "baked" ? "" : "none";
    if (k === "cell") set({ site: `cell:${cellIn.value || 18586}` });
    else if (k === "baked") {
      if (bakedSel.value) set({ site: `baked:${bakedSel.value}` });
      else
        void realWorld().then(({ baked }) => {
          bakedSel.innerHTML = "";
          for (const d of baked) bakedSel.append(new Option(`${d.name ?? d.id} (${d.cells.length} cells)`, String(d.cell)));
          const want = cfg.site.startsWith("baked:") ? cfg.site.split(":")[1]! : String(baked[0]?.cell ?? "");
          bakedSel.value = want;
          set({ site: `baked:${bakedSel.value}`, ...(cfg.site.startsWith("baked:") ? {} : { seed: baked.find((d) => String(d.cell) === bakedSel.value)?.seed ?? cfg.seed }) });
        });
    } else set({ site: k });
  };
  site.onchange = applySite;
  cellIn.onchange = applySite;
  bakedSel.onchange = () => {
    void realWorld().then(({ baked }) => set({ site: `baked:${bakedSel.value}`, seed: baked.find((d) => String(d.cell) === bakedSel.value)?.seed ?? cfg.seed }));
  };
  row("site", site, "Synthetic ground, a real world cell, or a baked town from towns-534.json");
  const extra = document.createElement("span");
  extra.append(cellIn, bakedSel);
  side.append(extra);
  cellIn.style.display = site.value === "cell" ? "" : "none";
  bakedSel.style.display = site.value === "baked" ? "" : "none";
  if (site.value === "baked")
    void realWorld().then(({ baked }) => {
      for (const d of baked) bakedSel.append(new Option(`${d.name ?? d.id} (${d.cells.length} cells)`, String(d.cell)));
      bakedSel.value = cfg.site.split(":")[1] ?? "";
    });
  if (!cfg.site.includes(":")) {
    num("roads", 2, 6, 1, "Synthetic: ways out of town");
    num("riverWidth", 1, 8, 1, "Synthetic: river width in subcells (1 subcell = 125 m in Avantrère)");
    num("reach", 0, 12, 0.5, "Synthetic: how far the town may spread (tiles; 0 = one cell)");
  } else if (cfg.site.startsWith("cell:")) num("extraCells", 0, 7, 1, "Real cell: the town also covers this many neighbouring cells");

  side.append(Object.assign(document.createElement("h2"), { textContent: "Town" }));
  const seedRow = document.createElement("span");
  const seed = Object.assign(document.createElement("input"), { type: "number", value: String(cfg.seed), style: "width:110px" });
  seed.onchange = () => set({ seed: Number(seed.value) });
  const reroll = Object.assign(document.createElement("button"), { textContent: "Reroll (R)" });
  reroll.onclick = () => set({ seed: Math.floor(Math.random() * 1e9) });
  seedRow.append(seed, reroll);
  row("seed", seedRow, "First seed; panels show seed, seed+1, …");
  num("pop", 50, 60000, 50, "People: how many lots stand, and whether it is walled");
  if (!cfg.site.startsWith("baked:")) {
    sel("variant", [...LAYOUT_VARIANTS], "Layout variant");
    sel("seat", ["", "city", "castle", "temple"], "Seat holding kind");
    const rural = Object.assign(document.createElement("input"), { type: "checkbox", checked: cfg.rural });
    rural.onchange = () => set({ rural: rural.checked });
    row("rural", rural, "A farming hamlet");
    num("density", 0, 1, 0.05, "How full of buildings the wards are (0.5 = default)");
  }
  side.append(Object.assign(document.createElement("h2"), { textContent: "View" }));
  sel("grid", ["1", "4", "9", "16"], "Seeds side by side");
  sel("view", ["plan", "raster", "real", "vector", "catalog"], "Map plan (polygons), the subcell grid the game lays it on, the town at real scale on the RPG's 1 m tile grid, the older vector version, or a catalogue of the tile town's building types at one scale");
  num("zoom", 0, 2000, 10, "Pixels per tile (0 = fit). 1 tile = 4 km");
  const layers = document.createElement("div");
  layers.className = "layers";
  for (const l of LAYERS) {
    const lab = document.createElement("label");
    const cb = Object.assign(document.createElement("input"), { type: "checkbox", checked: cfg.layers.includes(l) });
    cb.onchange = () => set({ layers: cb.checked ? [...cfg.layers, l] : cfg.layers.filter((x) => x !== l) });
    lab.append(cb, ` ${l}`);
    layers.append(lab);
  }
  side.append(layers);
  side.append(Object.assign(document.createElement("h2"), { textContent: "Baseline" }));
  const b1 = Object.assign(document.createElement("button"), { textContent: "Set baseline", title: "Freeze these plans: after a code change each panel says what changed" });
  b1.onclick = () => setBaseline();
  const b2 = Object.assign(document.createElement("button"), { textContent: "Clear" });
  b2.onclick = () => {
    store()?.removeItem(BASE_KEY);
    draw();
  };
  const b3 = Object.assign(document.createElement("button"), { textContent: "Bench ×10", title: "Time every panel ten times" });
  b3.onclick = () => bench();
  const b4 = Object.assign(document.createElement("button"), { textContent: "Copy stats", title: "Copy the numbers of every panel (JSON)" });
  b4.onclick = () => void navigator.clipboard?.writeText(JSON.stringify(runs.map((r) => ({ seed: r.seed, hash: r.run.hash, planMs: +r.run.planMs.toFixed(2), rasterMs: +r.run.rasterMs.toFixed(2), ...r.run.stats })), null, 2));
  side.append(b1, b2, b3, b4);
  const base = loadBaseline();
  side.append(Object.assign(document.createElement("div"), { className: "muted", textContent: base ? (base.key === settingsKey(cfg) ? `Baseline set for these settings (${Object.keys(base.seeds).length} seeds). Hold B to see it.` : "Baseline is for other settings.") : "No baseline." }));
  side.append(Object.assign(document.createElement("div"), { id: "summary" }));
  side.append(Object.assign(document.createElement("div"), { className: "muted keys", innerHTML: "Click/tap a panel: large view (wheel or pinch zooms, drag pans, Esc or Back returns; tap a house for its readout). R reroll · B baseline · F fit." }));
  if (focus >= 0) {
    // Touch screens have no Esc or F: the same as buttons, at the top of the side bar.
    const back = Object.assign(document.createElement("button"), { textContent: "← Back to grid" });
    back.onclick = () => backToGrid();
    const fit = Object.assign(document.createElement("button"), { textContent: "Fit" });
    fit.onclick = () => {
      view.k = 0;
      draw();
    };
    const bar = Object.assign(document.createElement("div"), { className: "row" });
    bar.append(back, fit);
    side.insertBefore(bar, side.children[2] ?? null);
  }
}

function set(p: Partial<Config>): void {
  Object.assign(cfg, p);
  if (p.view !== undefined) view = { cx: 0, cy: 0, k: 0 };
  writeConfig(cfg);
  control();
  void rebuild();
}

async function rebuild(): Promise<void> {
  const err = $("err");
  err.textContent = "";
  try {
    $("status").textContent = cfg.site.includes(":") ? "Loading the world…" : "";
    ctx = await siteOf(cfg);
    $("status").textContent = "";
    const seeds = focus >= 0 ? [cfg.seed] : Array.from({ length: cfg.grid }, (_, i) => cfg.seed + i);
    runs = seeds.map((seed) => ({ seed, run: runLab(ctx!.site, { ...cfg, seed }, kmPerTile, ctx!.design) }));
  } catch (e) {
    err.textContent = (e as Error).message;
    runs = [];
  }
  layout();
  draw();
}

function bench(): void {
  if (!ctx) return;
  for (const r of runs) {
    let p = 0, q = 0;
    for (let k = 0; k < 10; k++) {
      const x = runLab(ctx.site, { ...cfg, seed: r.seed }, kmPerTile, ctx.design);
      p += x.planMs;
      q += x.rasterMs;
    }
    r.run.planMs = p / 10;
    r.run.rasterMs = q / 10;
  }
  draw();
}

function setBaseline(): void {
  const seeds: Record<string, BaseEntry> = {};
  const canvases = document.querySelectorAll<HTMLCanvasElement>("#panels canvas");
  runs.forEach((r, i) => {
    const img = canvases[i]?.toDataURL("image/webp", 0.7);
    seeds[r.seed] = { hash: r.run.hash, stats: r.run.stats, planMs: r.run.planMs, ...(img ? { img } : {}) };
  });
  const data = { key: settingsKey(cfg), seeds };
  try {
    store()?.setItem(BASE_KEY, JSON.stringify(data));
  } catch {
    for (const s of Object.values(seeds)) delete s.img; // too big with images: keep the numbers
    try {
      store()?.setItem(BASE_KEY, JSON.stringify(data));
    } catch {
      /* no storage: the baseline is not kept */
    }
  }
  control();
  draw();
}

// ---------- layout & drawing ----------

function layout(): void {
  const host = $("panels");
  host.innerHTML = "";
  const n = focus >= 0 ? 1 : cfg.grid;
  const cols = Math.ceil(Math.sqrt(n));
  host.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  runs.forEach((r, i) => {
    const panel = document.createElement("div");
    panel.className = "panel";
    const cv = document.createElement("canvas");
    const cap = document.createElement("div");
    cap.className = "cap";
    panel.append(cv, cap);
    host.append(panel);
    if (focus < 0) cv.onclick = () => {
      focus = i;
      gridSeed = cfg.seed;
      cfg.seed = r.seed;
      view = { cx: 0, cy: 0, k: 0 };
      writeConfig(cfg);
      control();
      void rebuild();
    };
    else bindFocus(cv);
  });
}

/** The real-scale town of a run (built on first need, kept with the run). */
const fines = new WeakMap<LabRun, { town: FineTown; ms: number }>();
function fineOf(run: LabRun, seed: number) {
  let f = fines.get(run);
  if (!f) {
    const t0 = performance.now();
    const d = ctx!.design;
    const profile = townProfile(cfg.pop, seed, d ? d.holding : cfg.seat, ctx!.site.town);
    const town = fineTown({ plan: run.plan, shown: run.shown, population: cfg.pop, seed, isLand: ctx!.site.geo.isLand, wall: run.wall, profile: (d ? d.rural : cfg.rural) ? undefined : profile });
    f = { town, ms: performance.now() - t0 };
    fines.set(run, f);
  }
  return f;
}

const tileTowns = new WeakMap<LabRun, { town: TileTown; ms: number }>();
function tilesOf(run: LabRun, seed: number) {
  let f = tileTowns.get(run);
  if (!f) {
    const t0 = performance.now();
    const d = ctx!.design;
    const profile = townProfile(cfg.pop, seed, d ? d.holding : cfg.seat, ctx!.site.town);
    const town = tileTown({ plan: run.plan, shown: run.shown, population: cfg.pop, seed, isLand: ctx!.site.geo.isLand, wall: run.wall, profile: (d ? d.rural : cfg.rural) ? undefined : profile });
    f = { town, ms: performance.now() - t0 };
    tileTowns.set(run, f);
  }
  return f;
}

function fitReal(t: FineTown, w: number, h: number): number {
  if (cfg.zoom > 0) return cfg.zoom / ((kmPerTile * 1000) / t.k); // the same px per tile, at real scale
  return Math.min(w, h) / (Math.max(60, t.radius) * 2 * 1.12);
}

function fitK(run: LabRun, w: number, h: number): number {
  if (cfg.zoom > 0) return cfg.zoom;
  const bs = run.plan.buildings.slice(0, Math.max(run.shown, 20));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of bs) for (let k = 0; k < b.poly.length; k += 2) {
    x0 = Math.min(x0, b.poly[k]!);
    x1 = Math.max(x1, b.poly[k]!);
    y0 = Math.min(y0, b.poly[k + 1]!);
    y1 = Math.max(y1, b.poly[k + 1]!);
  }
  const span = Math.max(0.6, Math.max(x1 - run.plan.x, run.plan.x - x0, y1 - run.plan.y, run.plan.y - y0) * 2 * 1.25);
  return Math.min(w, h) / span;
}

function draw(): void {
  const panels = document.querySelectorAll<HTMLDivElement>("#panels .panel");
  const base = loadBaseline();
  const sameKey = base?.key === settingsKey(cfg);
  let changed = 0;
  panels.forEach((panel, i) => {
    const r = runs[i];
    if (!r) return;
    const cv = panel.querySelector("canvas")!;
    const cap = panel.querySelector<HTMLDivElement>(".cap")!;
    const dpr = window.devicePixelRatio || 1;
    const w = panel.clientWidth, h = Math.max(120, panel.clientHeight - 64);
    cv.width = w * dpr;
    cv.height = h * dpr;
    cv.style.width = `${w}px`;
    cv.style.height = `${h}px`;
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const b = sameKey ? base!.seeds[r.seed] : undefined;
    if (showBase && b?.img) {
      const im = new Image();
      im.onload = () => g.drawImage(im, 0, 0, w, h);
      im.src = b.img;
    } else {
      if (cfg.view === "catalog") paintCatalog(g, tilesOf(r.run, r.seed).town, w, h);
      else if (cfg.view === "real") {
        const t = tilesOf(r.run, r.seed).town;
        const fit = Math.min(w, h) / (Math.max(60, t.radius) * 2 * 1.12);
        if (focus >= 0 && !view.k) view = { cx: 0, cy: 0, k: fit };
        paintTiles(g, t, w, h, focus >= 0 ? view : { cx: 0, cy: 0, k: fit });
      } else if (cfg.view === "vector") {
        const f = fineOf(r.run, r.seed).town;
        if (focus >= 0 && !view.k) view = { cx: 0, cy: 0, k: fitReal(f, w, h) };
        paintReal(g, r.run, f, w, h, focus >= 0 ? view : { cx: 0, cy: 0, k: fitReal(f, w, h) });
      } else {
        if (focus >= 0 && !view.k) view = { cx: r.run.plan.x, cy: r.run.plan.y, k: fitK(r.run, w, h) };
        const v = focus >= 0 ? view : { cx: r.run.plan.x, cy: r.run.plan.y, k: fitK(r.run, w, h) };
        paint(g, r.run, w, h, v);
      }
    }
    const s = r.run.stats;
    let diff = "";
    if (b) {
      if (b.hash === r.run.hash) diff = `<span class="same">= baseline</span>`;
      else {
        changed++;
        const d = (k: keyof PlanStats) => (s[k] !== b.stats[k] ? ` ${k} ${b.stats[k]}→${s[k]}` : "");
        diff = `<span class="changed">changed</span>${d("lots")}${d("shown")}${d("lotSideM")}${d("spanKm")}${d("roadKm")}${d("unplaced")} · ms ${b.planMs.toFixed(1)}→${r.run.planMs.toFixed(1)}`;
      }
    }
    cap.innerHTML =
      `<b>seed ${r.seed}</b> <code>${r.run.hash}</code> · plan ${r.run.planMs.toFixed(1)} ms + raster ${r.run.rasterMs.toFixed(1)} ms<br>` +
      `${s.shown}/${s.lots} lots shown · lot ~${s.lotSideM} m (${s.lotAreaM2.toLocaleString()} m²) · span ${s.spanKm} km · built ${s.builtKm2} km² · roads ${s.roadKm} km` +
      `${s.unplaced ? ` · <span class="changed">${s.unplaced} lots unplaced</span>` : ""}${r.run.cells.length > 1 ? ` · ${r.run.cells.length} cells` : ""}${diff ? `<br>${diff}` : ""}`;
    if (cfg.view === "real" || cfg.view === "catalog") {
      const f = tilesOf(r.run, r.seed);
      const t = f.town;
      cap.innerHTML =
        `<b>seed ${r.seed}</b> real scale, 1 m tiles · ${f.ms.toFixed(1)} ms · 1 map tile → ${t.k.toFixed(0)} m<br>` +
        `${t.capacity.toLocaleString()} people${t.complete ? "" : " (est.)"} (sized for ${t.population.toLocaleString()}) · ${t.wards.length} districts · ~${t.radius * 2 >= 2000 ? `${(t.radius / 500).toFixed(1)} km` : `${Math.round(t.radius * 2)} m`} across · ` +
        `${t.wards.filter((x) => x.church).length + t.landmarks.filter((b) => b.kind === "cathedral").length} churches (${t.landmarks.some((b) => b.kind === "cathedral") ? "cathedral, " : ""}${t.wards.filter((x) => x.church === "friary").length} friary, ${t.wards.filter((x) => x.church === "abbey").length} abbey)` +
        `${t.wall ? ` · wall with ${t.wall.gates.length} gates` : ""}`;
    }
    if (cfg.view === "vector") {
      const f = fineOf(r.run, r.seed);
      const t = f.town;
      const built = t.complete ? `${countBuildings(t).toLocaleString()} buildings` : `buildings made on view (${t.blocks.length.toLocaleString()} blocks)`;
      cap.innerHTML =
        `<b>seed ${r.seed}</b> real scale · ${f.ms.toFixed(1)} ms · 1 map tile → ${t.k.toFixed(0)} m (map is ${((kmPerTile * 1000) / t.k).toFixed(0)}× larger)<br>` +
        `${built} for ${t.capacity.toLocaleString()} people${t.complete ? "" : " (est.)"} (sized for ${t.population.toLocaleString()}) · ${t.blocks.length.toLocaleString()} blocks in ${t.districts.length} districts · ~${t.radius * 2 >= 2000 ? `${(t.radius / 500).toFixed(1)} km` : `${Math.round(t.radius * 2)} m`} across` +
        `<br>${tradeLine(t)}`;
    }
  });
  const sum = document.getElementById("summary");
  if (sum && runs.length) {
    const ms = runs.map((r) => r.run.planMs + r.run.rasterMs);
    sum.innerHTML = `<h2>Summary</h2>${tierName(settlementTier(cfg.pop))} · ${runs.length} plan(s)<br>plan+raster: avg ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(1)} ms, max ${Math.max(...ms).toFixed(1)} ms` +
      `<br>1 tile = ${kmPerTile} km · 1 subcell = ${subcellMetres(kmPerTile)} m` + (sameKey ? `<br>${changed ? `<span class="changed">${changed} changed</span>` : `<span class="same">all equal to baseline</span>`}` : "");
  }
}

function paint(g: CanvasRenderingContext2D, run: LabRun, w: number, h: number, v: { cx: number; cy: number; k: number }): void {
  const L = new Set(cfg.layers);
  const { plan } = run;
  const k = v.k;
  g.fillStyle = "#d9d2b8";
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w / 2 - v.cx * k, h / 2 - v.cy * k);
  g.scale(k, k);
  const px = 1 / k;
  const vx0 = v.cx - w / 2 / k, vx1 = v.cx + w / 2 / k, vy0 = v.cy - h / 2 / k, vy1 = v.cy + h / 2 / k;
  const site = ctx!.site;
  // Casillas (world cells): the seat's town cells tinted, borders along tile edges.
  if (L.has("cells") && ctx!.world && ctx!.tiles) {
    const wd = ctx!.world, t = ctx!.tiles.cell;
    const mine = new Set(run.cells.length ? run.cells : [site.cell!]);
    for (let ty = Math.max(0, Math.floor(vy0)); ty <= Math.min(wd.height - 1, vy1); ty++) for (let tx = Math.max(0, Math.floor(vx0)); tx <= Math.min(wd.width - 1, vx1); tx++) {
      const c = t[ty * wd.width + tx]!;
      if (mine.has(c)) {
        g.fillStyle = "rgba(70,120,200,0.12)";
        g.fillRect(tx, ty, 1, 1);
      }
    }
    g.beginPath();
    for (let ty = Math.max(0, Math.floor(vy0)); ty <= Math.min(wd.height - 2, vy1); ty++) for (let tx = Math.max(0, Math.floor(vx0)); tx <= Math.min(wd.width - 2, vx1); tx++) {
      const c = t[ty * wd.width + tx]!;
      if (t[ty * wd.width + tx + 1] !== c) g.moveTo(tx + 1, ty), g.lineTo(tx + 1, ty + 1);
      if (t[(ty + 1) * wd.width + tx] !== c) g.moveTo(tx, ty + 1), g.lineTo(tx + 1, ty + 1);
    }
    g.strokeStyle = "rgba(40,30,20,0.6)";
    g.lineWidth = 2 * px;
    g.stroke();
  }
  if (L.has("water")) {
    const step = Math.max(1, Math.ceil(1.5 / (k / SUB)));
    g.fillStyle = "#6f9fcf";
    for (let sy = Math.floor(vy0 * SUB); sy < vy1 * SUB; sy += step) for (let sx = Math.floor(vx0 * SUB); sx < vx1 * SUB; sx += step) if (site.isWaterSub(sx, sy)) g.fillRect(sx / SUB, sy / SUB, step / SUB + px, step / SUB + px);
  }
  if (L.has("subcells") && k / SUB >= 5) grid(g, vx0, vx1, vy0, vy1, 1 / SUB, "rgba(0,0,0,0.08)", px);
  if (L.has("tiles")) grid(g, vx0, vx1, vy0, vy1, 1, "rgba(0,0,0,0.25)", px);
  if (L.has("wards")) {
    for (const p of plan.patches) {
      if (p.poly.length < 6) continue;
      poly(g, p.poly);
      g.fillStyle = WARD_COLOR[p.ward] + (p.ward === "farm" ? "55" : "40");
      g.fill();
      g.strokeStyle = "rgba(60,45,30,0.35)";
      g.lineWidth = px;
      g.stroke();
    }
    const pz = plan.patches[plan.plaza];
    if (pz) {
      poly(g, pz.poly);
      g.fillStyle = "rgba(232,197,96,0.5)";
      g.fill();
    }
  }
  if (cfg.view === "raster") {
    const r = run.raster;
    for (let q = 0; q < r.cells.length; q++) {
      const c = r.cells[q]!;
      if (c === EMPTY_CELL) continue;
      g.fillStyle = c === ROAD_CELL ? "#b8935a" : c < run.shown ? WARD_COLOR[plan.patches[plan.buildings[c]!.patch]!.ward] : "rgba(80,60,40,0.15)";
      g.fillRect((r.x0 + (q % r.w)) / SUB, (r.y0 + Math.floor(q / r.w)) / SUB, 1 / SUB, 1 / SUB);
    }
  } else if (L.has("lots")) {
    plan.buildings.forEach((b, i) => {
      if (i >= run.shown && !L.has("unshown")) return;
      poly(g, b.poly);
      if (i < run.shown) {
        g.fillStyle = b.landmark ? "#5a5f78" : b.water ? "#6b4e3a" : "#9c4a33";
        g.fill();
      } else {
        g.strokeStyle = "rgba(90,60,40,0.35)";
        g.lineWidth = px;
        g.stroke();
      }
    });
  }
  if (L.has("roads")) {
    for (const r of plan.roads) {
      g.beginPath();
      g.moveTo(r.pts[0]!, r.pts[1]!);
      for (let q = 2; q < r.pts.length; q += 2) g.lineTo(r.pts[q]!, r.pts[q + 1]!);
      g.lineTo(r.out.x, r.out.y);
      g.strokeStyle = r.minor ? "rgba(150,115,70,0.8)" : "#b8935a";
      g.lineWidth = (r.minor ? 1.5 : 3) * px;
      g.stroke();
    }
  }
  if (L.has("wall") && run.wall) {
    poly(g, run.wall);
    g.strokeStyle = "#4a5560";
    g.lineWidth = 3 * px;
    g.stroke();
    if (plan.wall) for (const gi of plan.wall.gates) {
      g.fillStyle = "#ffb347";
      g.fillRect(plan.wall.pts[gi * 2]! - 3 * px, plan.wall.pts[gi * 2 + 1]! - 3 * px, 6 * px, 6 * px);
    }
  }
  if (L.has("marks") && plan.landmarks) {
    g.font = `${11 * px}px sans-serif`;
    for (const l of plan.landmarks) {
      g.beginPath();
      g.arc(l.x, l.y, 4 * px, 0, Math.PI * 2);
      g.fillStyle = "#e3c27a";
      g.fill();
      g.fillStyle = "#111";
      g.fillText(l.label ? `${l.kind}: ${l.label}` : l.kind, l.x + 6 * px, l.y - 4 * px);
    }
  }
  // Centre.
  g.strokeStyle = "#fff";
  g.lineWidth = 2 * px;
  g.beginPath();
  g.moveTo(plan.x - 6 * px, plan.y);
  g.lineTo(plan.x + 6 * px, plan.y);
  g.moveTo(plan.x, plan.y - 6 * px);
  g.lineTo(plan.x, plan.y + 6 * px);
  g.stroke();
  g.restore();
  scaleBar(g, k, h);
  if (focus >= 0 && hover) readout(g, run, w, h, v);
}

/** Trade buildings of a real-scale town, by kind (from the trades placed in its blocks: no need to build them). */
function tradeLine(t: FineTown): string {
  const byKind = new Map<string, number>(), byName = new Map<string, number>();
  let churches = 0;
  for (const b of t.blocks) {
    if (b.church) churches++;
    for (const tr of b.trades) {
      byKind.set(tr.kind, (byKind.get(tr.kind) ?? 0) + 1);
      byName.set(tr.name, (byName.get(tr.name) ?? 0) + 1);
    }
  }
  if (!byKind.size && !churches) return "no trades (rural or no profile)";
  const total = [...byKind.values()].reduce((a, b) => a + b, 0);
  const kinds = [...byKind].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(", ");
  const top = [...byName].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${n}`).join(", ");
  return `${total} trades (${kinds}) · ${churches} churchyard(s) · ${top}…`;
}

function countBuildings(t: FineTown): number {
  let n = t.landmarks.length;
  for (let i = 0; i < t.blocks.length; i++) n += buildingsOf(t, i).length;
  return n;
}

/** Roof colours (timber towns: red-brown tiles and thatch); stone buildings are grey. */
const ROOF: Record<BuildingKind, string> = {
  house: "#a5634a", cottage: "#b0895a", hovel: "#9a8062", farmhouse: "#b0895a", barn: "#9b7b4f", shed: "#8f7656",
  shop: "#b5684a", workshop: "#8f5d3f", tavern: "#c0813f", warehouse: "#7f6a52", barracks: "#8b4f42",
  hall: "#8e949b", school: "#959ba2", chapel: "#9aa0a8", church: "#8a9099", markethall: "#a4876a", guard: "#80868d",
  keep: "#767c84", castlehall: "#858b93", curtain: "#6f757c", tower: "#7b8189", gatehouse: "#727880",
};
const GROUND: Record<Zone, string> = {
  core: "#cfc9a4", inner: "#c9c79c", dense: "#c2b796", outer: "#bcc58e", farm: "#c6c27f", military: "#cdc3a6", close: "#c9c79c", castle: "#d4ccb6",
};

/** The access check over a window (whole metres, with a margin so ways leaving the view count), cached per town. */
const ACCESS = new WeakMap<FineTown, { key: string; rep: ReturnType<typeof accessReport> }>();
function accessOf(t: FineTown, x0: number, y0: number, x1: number, y1: number): ReturnType<typeof accessReport> {
  const m = 80, s = 50;
  const win = { x0: Math.floor((x0 - m) / s) * s, y0: Math.floor((y0 - m) / s) * s, x1: Math.ceil((x1 + m) / s) * s, y1: Math.ceil((y1 + m) / s) * s };
  const key = `${win.x0},${win.y0},${win.x1},${win.y1}`;
  const c = ACCESS.get(t);
  if (c?.key === key) return c.rep;
  const rep = accessReport(t, 0.5, win, m - 20);
  ACCESS.set(t, { key, rep });
  return rep;
}

/** The town at real scale: metres from the centre, `v.k` px per metre. */
function paintReal(g: CanvasRenderingContext2D, run: LabRun, t: FineTown, w: number, h: number, v: { cx: number; cy: number; k: number }): void {
  const L = new Set(cfg.layers);
  const k = v.k, px = 1 / k;
  g.fillStyle = "#b9c48e"; // grass
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w / 2 - v.cx * k, h / 2 - v.cy * k);
  g.scale(k, k);
  const x0 = v.cx - w / 2 / k, x1 = v.cx + w / 2 / k, y0 = v.cy - h / 2 / k, y1 = v.cy + h / 2 / k;
  const seen = (x: number, y: number, r: number) => x + r >= x0 && x - r <= x1 && y + r >= y0 && y - r <= y1;
  // Streets: the districts' ground, the blocks drawn over it leave the streets between them.
  for (const d of t.districts) {
    poly(g, d.poly);
    g.fillStyle = "#ddd2b6";
    g.fill();
    if (L.has("wards")) {
      g.fillStyle = WARD_COLOR[d.kind] + "22";
      g.fill();
    }
  }
  if (t.plaza) {
    poly(g, t.plaza);
    g.fillStyle = "#e6dbc0";
    g.fill();
  }
  for (const p of t.grounds) {
    poly(g, p);
    g.fillStyle = "#d9d0b9";
    g.fill();
  }
  const vis: number[] = [];
  for (let i = 0; i < t.blocks.length; i++) {
    const b = t.blocks[i]!;
    if (!seen(b.x, b.y, b.r)) continue;
    vis.push(i);
    poly(g, b.poly);
    g.fillStyle = b.church ? "#b9c48e" : GROUND[b.zone];
    g.fill();
  }
  const water = () => {
    // The map's water mapped back (subcell-coarse on the map: steps of 125 m / scale).
    const step = Math.max(1, 3 / k);
    g.fillStyle = "#7ea7c9";
    const isLand = ctx!.site.geo.isLand;
    for (let y = Math.floor(y0 / step) * step; y < y1; y += step) for (let x = Math.floor(x0 / step) * step; x < x1; x += step) {
      if (!isLand(t.cx + (x + step / 2) / t.k, t.cy + (y + step / 2) / t.k)) g.fillRect(x, y, step + px, step + px);
    }
  };
  if (L.has("water")) water();
  if (L.has("tiles")) grid(g, x0, x1, y0, y1, k >= 2 ? 10 : k >= 0.2 ? 100 : 1000, "rgba(0,0,0,0.06)", px);
  if (L.has("wall") && t.wall) {
    // The ditch outside the wall: a wet trench with grassy banks.
    const d = t.wall.ditch.pts;
    g.beginPath();
    g.moveTo(d[0]!, d[1]!);
    for (let q = 2; q < d.length; q += 2) g.lineTo(d[q]!, d[q + 1]!);
    g.lineJoin = "round";
    g.strokeStyle = "#9db08a";
    g.lineWidth = t.wall.ditch.width + 3;
    g.stroke();
    g.strokeStyle = "#86a3a8";
    g.lineWidth = t.wall.ditch.width;
    g.stroke();
  }
  if (L.has("roads")) {
    const line = (pts: number[]) => {
      g.beginPath();
      g.moveTo(pts[0]!, pts[1]!);
      for (let q = 2; q < pts.length; q += 2) g.lineTo(pts[q]!, pts[q + 1]!);
    };
    g.lineJoin = "round";
    for (const pass of [0, 1]) for (const r of t.roads) {
      line(r.pts);
      g.lineCap = r.bridge ? "butt" : "round";
      if (pass === 0) {
        g.strokeStyle = r.bridge ? "#3b2a18" : "#b3a27c";
        g.lineWidth = r.width + Math.max(1.2, 1.5 * px);
      } else {
        g.strokeStyle = r.bridge ? "#8a6a3a" : "#e3d8bb";
        g.lineWidth = r.width;
      }
      g.stroke();
    }
  }
  // Buildings: up close each one; far out, a block reads as one roofed mass (the town is too big to draw house by house).
  const far = k < 0.3;
  if (L.has("lots")) {
    if (far) {
      for (const i of vis) {
        const b = t.blocks[i]!;
        if (b.zone === "farm" || b.church) continue;
        poly(g, b.poly);
        g.fillStyle = b.zone === "outer" ? "#a8a274" : "#a5765a";
        g.fill();
      }
      // A block mass reaches over its bank (its houses do not): the water on top.
      if (L.has("water")) water();
    } else {
      for (const i of vis) buildingsDraw(g, buildingsOf(t, i), i, px);
    }
    buildingsDraw(g, t.landmarks.filter((b) => b.parts.some((p) => seen(p[0]!, p[1]!, 60))), -1, px);
    if (k >= 0.6) {
      g.fillStyle = "#7f9a5a";
      g.strokeStyle = "rgba(40,60,30,0.6)";
      g.lineWidth = Math.max(0.2, px);
      const tree = (x: number, y: number, s: number) => {
        g.beginPath();
        g.arc(x, y, 2.2 + (s % 1) * 1.6, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      };
      for (const i of vis) {
        const tr = t.blocks[i]!.trees ?? [];
        for (let q = 0; q < tr.length; q += 2) tree(tr[q]!, tr[q + 1]!, tr[q]! * 0.37);
      }
      for (let q = 0; q < t.trees.length; q += 2) if (seen(t.trees[q]!, t.trees[q + 1]!, 5)) tree(t.trees[q]!, t.trees[q + 1]!, t.trees[q]! * 0.37);
    }
  }
  if (L.has("wall") && t.wall) {
    g.fillStyle = "#6f757c";
    for (const p of t.wall.pieces) {
      poly(g, p);
      g.fill();
    }
  }
  // Access (CITY-MORPHOLOGY A1): every door walkable from the country? Unreached buildings in magenta, doors as dots.
  let accessNote = "";
  if (L.has("access") && !far) {
    const area = (x1 - x0) * (y1 - y0);
    if (area > 2.5e6) accessNote = "access: zoom in";
    else {
      const rep = accessOf(t, x0, y0, x1, y1);
      accessNote = `access: ${rep.total - rep.unreached.length}/${rep.total} doors reachable in view`;
      g.fillStyle = "#e030c0";
      for (const b of rep.unreached) for (const p of b.parts) {
        poly(g, p);
        g.fill();
      }
      if (k >= 1.5) {
        g.fillStyle = "#2a8a3a";
        for (const i of vis) for (const b of buildingsOf(t, i)) if (b.door) g.fillRect(b.door[0]! - 0.4, b.door[1]! - 0.4, 0.8, 0.8);
      }
    }
  }
  g.restore();
  scaleBar(g, k, h, true);
  if (accessNote) {
    g.font = "12px sans-serif";
    g.fillStyle = "rgba(20,16,12,0.85)";
    g.fillRect(8, 8, g.measureText(accessNote).width + 16, 22);
    g.fillStyle = "#efe5cf";
    g.fillText(accessNote, 16, 23);
  }
  if (focus >= 0 && hover) {
    const mx = v.cx + (hover.x - w / 2) / k, my = v.cy + (hover.y - h / 2) / k;
    const lines = [`${Math.round(mx)} m E, ${Math.round(my)} m S of the centre · map tile ${(t.cx + mx / t.k).toFixed(3)}, ${(t.cy + my / t.k).toFixed(3)}`];
    const on = (b: FineBuilding) => b.parts.some((p) => inside(p, mx, my));
    let hs = t.landmarks.find(on);
    const bi = t.blocks.findIndex((b) => Math.hypot(b.x - mx, b.y - my) <= b.r && inside(b.poly, mx, my));
    if (!hs && bi >= 0 && !far) hs = buildingsOf(t, bi).find(on);
    const br = t.roads.find((x) => x.bridge && nearLine(x.pts, mx, my, x.width / 2));
    if (br) lines.push(`bridge · ${br.width} m wide · ${Math.round(lineLength(br.pts))} m long`);
    if (hs) {
      const area = hs.parts.reduce((s, p) => s + Math.abs(polyArea(p)), 0);
      lines.push(`${hs.trade ? `${hs.trade} (${hs.kind})` : hs.kind}${STONE.has(hs.kind) ? " · stone" : ""} · ${area.toFixed(0)} m² · ${hs.storeys} storey(s) · ${hs.people} people`);
    }
    if (bi >= 0) {
      const b = t.blocks[bi]!;
      lines.push(`block ${bi} · ${b.ward} / ${b.zone}${b.church ? " · churchyard" : ""} · ${Math.round(b.area).toLocaleString()} m²${b.trades.length ? ` · ${b.trades.length} trade(s)` : ""}`);
    }
    if (!ctx!.site.geo.isLand(t.cx + mx / t.k, t.cy + my / t.k)) lines.push("water");
    g.font = "12px sans-serif";
    const wBox = Math.max(...lines.map((l) => g.measureText(l).width)) + 16;
    g.fillStyle = "rgba(20,16,12,0.85)";
    g.fillRect(w - wBox - 8, 8, wBox, lines.length * 16 + 10);
    g.fillStyle = "#efe5cf";
    lines.forEach((l, i) => g.fillText(l, w - wBox, 24 + i * 16));
  }
  void run;
}

/** Each building as the union of its parts: outline all parts, then fill them (the inner seams vanish). */
function buildingsDraw(g: CanvasRenderingContext2D, bs: FineBuilding[], seed: number, px: number): void {
  bs.forEach((b, j) => {
    const stone = STONE.has(b.kind);
    g.strokeStyle = stone ? "#3e434a" : "#4a3426";
    g.lineWidth = Math.max(0.35, (stone ? 1.6 : 1.1) * px);
    g.lineJoin = "miter";
    for (const p of b.parts) {
      poly(g, p);
      g.stroke();
    }
    // A little variation from house to house.
    const v = (((seed * 31 + j * 17) % 7) - 3) * 4;
    g.fillStyle = shade(ROOF[b.kind], stone ? 0 : v);
    for (const p of b.parts) {
      poly(g, p);
      g.fill();
    }
  });
}

const SHADES = new Map<string, string>();
function shade(hex: string, d: number): string {
  const key = hex + d;
  let s = SHADES.get(key);
  if (!s) {
    const n = parseInt(hex.slice(1), 16);
    const c = (x: number) => Math.max(0, Math.min(255, x + d)).toString(16).padStart(2, "0");
    s = `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`;
    SHADES.set(key, s);
  }
  return s;
}

function grid(g: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, step: number, color: string, px: number): void {
  g.beginPath();
  for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) g.moveTo(x, y0), g.lineTo(x, y1);
  for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) g.moveTo(x0, y), g.lineTo(x1, y);
  g.strokeStyle = color;
  g.lineWidth = px;
  g.stroke();
}

function poly(g: CanvasRenderingContext2D, p: number[]): void {
  g.beginPath();
  g.moveTo(p[0]!, p[1]!);
  for (let k = 2; k < p.length; k += 2) g.lineTo(p[k]!, p[k + 1]!);
  g.closePath();
}

/** A bar of a round number of metres, about 100 px long. `k` px per tile (or per metre with `metres`). */
function scaleBar(g: CanvasRenderingContext2D, k: number, h: number, metres = false): void {
  const mPerPx = metres ? 1 / k : (kmPerTile * 1000) / k;
  const nice = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 20000].find((m) => m / mPerPx >= 70) ?? 20000;
  const len = nice / mPerPx;
  g.fillStyle = "rgba(255,255,255,0.8)";
  g.fillRect(8, h - 26, len + 60, 20);
  g.fillStyle = "#222";
  g.fillRect(12, h - 14, len, 4);
  g.font = "11px sans-serif";
  g.fillText(nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, 16 + len, h - 10);
}

function readout(g: CanvasRenderingContext2D, run: LabRun, w: number, h: number, v: { cx: number; cy: number; k: number }): void {
  const x = v.cx + (hover!.x - w / 2) / v.k, y = v.cy + (hover!.y - h / 2) / v.k;
  const m = kmPerTile * 1000;
  const lines = [
    `tile ${x.toFixed(3)}, ${y.toFixed(3)} · subcell ${Math.floor(x * SUB)}, ${Math.floor(y * SUB)}`,
    `from centre: ${Math.round((x - run.plan.x) * m)} m E, ${Math.round((y - run.plan.y) * m)} m S`,
  ];
  if (ctx!.world && ctx!.tiles) {
    const t = ctx!.tiles.cell[Math.floor(y) * ctx!.world.width + Math.floor(x)];
    if (t !== undefined) lines.push(`world cell (casilla) ${t}${run.cells.includes(t) ? " — in the town" : ""}`);
  }
  if (ctx!.site.isWaterSub(Math.floor(x * SUB), Math.floor(y * SUB))) lines.push("water");
  const pi = run.plan.patches.findIndex((p) => inside(p.poly, x, y));
  if (pi >= 0) {
    const p = run.plan.patches[pi]!;
    lines.push(`ward ${pi}: ${p.ward}${p.guild ? ` (${p.guild})` : ""} · order ${p.order} · ${(Math.abs(polyArea(p.poly)) * m * m / 1e4).toFixed(1)} ha${p.locked !== undefined ? " · locked" : ""}`);
  }
  const bi = run.plan.buildings.findIndex((b) => inside(b.poly, x, y));
  if (bi >= 0) {
    const b = run.plan.buildings[bi]!;
    lines.push(`lot ${bi}${bi < run.shown ? "" : " (not standing yet)"}: ${Math.round(Math.abs(b.area) * m * m).toLocaleString()} m² · ${run.raster.building[bi]!.length / 2} subcells${b.onRoad ? " · on a main road" : ""}${b.landmark ? " · landmark" : ""}`);
  }
  g.font = "12px sans-serif";
  const wBox = Math.max(...lines.map((l) => g.measureText(l).width)) + 16;
  g.fillStyle = "rgba(20,16,12,0.85)";
  g.fillRect(w - wBox - 8, 8, wBox, lines.length * 16 + 10);
  g.fillStyle = "#efe5cf";
  lines.forEach((l, i) => g.fillText(l, w - wBox, 24 + i * 16));
}

function lineLength(p: number[]): number {
  let s = 0;
  for (let i = 0; i + 3 < p.length; i += 2) s += Math.hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!);
  return s;
}

function nearLine(p: number[], x: number, y: number, r: number): boolean {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i]!, ay = p[i + 1]!, dx = p[i + 2]! - ax, dy = p[i + 3]! - ay;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(ax + dx * u - x, ay + dy * u - y) <= r) return true;
  }
  return false;
}

function inside(p: number[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i]!, yi = p[i + 1]!, xj = p[j]!, yj = p[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function bindFocus(cv: HTMLCanvasElement): void {
  // Pointers down (mouse, pen, fingers): one drags, two pinch-zoom about their midpoint.
  const down = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const local = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };
  const zoomAbout = (x: number, y: number, w: number, h: number, f: number) => {
    const mx = x - w / 2, my = y - h / 2;
    const wx = view.cx + mx / view.k, wy = view.cy + my / view.k;
    view.k = Math.max(0.01, Math.min(20000, view.k * f));
    view.cx = wx - mx / view.k;
    view.cy = wy - my / view.k;
  };
  cv.onwheel = (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    zoomAbout(e.clientX - r.left, e.clientY - r.top, r.width, r.height, Math.exp(-e.deltaY * 0.0015));
    draw();
  };
  cv.onpointerdown = (e) => {
    const p = local(e);
    down.set(e.pointerId, { x: p.x, y: p.y });
    cv.setPointerCapture(e.pointerId);
    hover = { x: p.x, y: p.y }; // a tap shows the readout where the finger is
    if (down.size === 2) {
      const [a, b] = [...down.values()];
      pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    }
    draw();
  };
  cv.onpointermove = (e) => {
    const p = local(e);
    const prev = down.get(e.pointerId);
    if (!prev) {
      hover = { x: p.x, y: p.y };
      draw();
      return;
    }
    if (down.size >= 2) {
      down.set(e.pointerId, { x: p.x, y: p.y });
      const [a, b] = [...down.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const mx = (a!.x + b!.x) / 2, my = (a!.y + b!.y) / 2;
      // Pan with the midpoint, zoom with the spread.
      const pmx = mx - (p.x - prev.x) / 2, pmy = my - (p.y - prev.y) / 2;
      view.cx -= (mx - pmx) / view.k;
      view.cy -= (my - pmy) / view.k;
      if (pinch > 0 && d > 0) zoomAbout(mx, my, p.w, p.h, d / pinch);
      pinch = d;
    } else {
      view.cx -= (p.x - prev.x) / view.k;
      view.cy -= (p.y - prev.y) / view.k;
      down.set(e.pointerId, { x: p.x, y: p.y });
      hover = { x: p.x, y: p.y };
    }
    draw();
  };
  const up = (e: PointerEvent) => {
    down.delete(e.pointerId);
    if (down.size < 2) pinch = 0;
  };
  cv.onpointerup = up;
  cv.onpointercancel = up;
  cv.onpointerleave = (e) => {
    if (e.pointerType !== "mouse") return; // a lifted finger keeps its readout
    hover = null;
    draw();
  };
}

function backToGrid(): void {
  focus = -1;
  cfg.seed = gridSeed;
  writeConfig(cfg);
  control();
  void rebuild();
}

window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "SELECT") return;
  if (e.key === "Escape" && focus >= 0) backToGrid();
  else if (e.key === "r" || e.key === "R") set({ seed: Math.floor(Math.random() * 1e9) });
  else if (e.key === "f" || e.key === "F") {
    view.k = 0;
    draw();
  } else if (e.key === "b" || e.key === "B") {
    if (!showBase) {
      showBase = true;
      draw();
    }
  }
});
window.addEventListener("keyup", (e) => {
  if ((e.key === "b" || e.key === "B") && showBase) {
    showBase = false;
    draw();
  }
});
window.addEventListener("resize", () => draw());
// A link or the address bar changed the settings (writeConfig replaces state, so it never fires this).
window.addEventListener("hashchange", () => {
  Object.assign(cfg, readConfig());
  focus = -1;
  control();
  void rebuild();
});

control();
void rebuild();

// ---------- the tile town (1 m tiles, drawn as pixels) ----------

const GROUND_RGB: Record<number, number> = {
  [T.GRASS]: 0xa9bd7e, [T.WATER]: 0x6f9dc0, [T.ROAD]: 0xd9c9a1, [T.STREET]: 0xded1ae, [T.ALLEY]: 0xcbbd98, [T.PLAZA]: 0xe6dabb,
  [T.YARD]: 0xbfb886, [T.GARDEN]: 0x98b46c, [T.FIELD]: 0xcdc27c, [T.FIELD2]: 0xb5c070, [T.HEDGE]: 0x6b8748, [T.WALL]: 0x80838a,
  [T.DITCH]: 0x5f8ca8, [T.BRIDGE]: 0xa08058, [T.QUAY]: 0xcbbf9f, [T.BUILDING]: 0x885544, [T.CHURCHYARD]: 0xa1b97b, [T.LANE]: 0xd5c8a4,
  [T.DIRT]: 0xc4ad7f, [T.TRACK]: 0xb9a57a, [T.WELL]: 0x5d7f9c, [T.FOUNTAIN]: 0x7aa6c8, [T.FALLOW]: 0xb7b27a, [T.WOODBRIDGE]: 0x9a7550,
};
const ROOF_RGB = Object.fromEntries(Object.entries(BUILDING_TYPES).map(([k, v]) => [k, v.roof])) as Record<TileKind, number>;
const GROUND_NAME = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k.toLowerCase()])) as Record<number, string>;
const CHUNK = 128;
const tileChunks = new WeakMap<TileTown, Map<string, { cv: HTMLCanvasElement; R: Raster }>>();

const ROOF_TINT: Record<RoofKind, number | null> = { tile: null, thatch: 0xb8995a, slate: 0x6b7280, shingle: 0x7d6a52 };
/** Roof colour by kind, in the town's roofing: masonry stays grey; timber houses take the region's roof. */
function roofOf(kind: TileKind, style?: TownStyle): number {
  const base = ROOF_RGB[kind], tint = style ? ROOF_TINT[style.roof] : null;
  if (tint === null || STONE_KINDS.has(kind) || kind === "windmill") return base;
  const mix = (a: number, b: number) => Math.round(a * 0.35 + b * 0.65);
  return (mix(base >> 16, tint >> 16) << 16) | (mix((base >> 8) & 255, (tint >> 8) & 255) << 8) | mix(base & 255, tint & 255);
}

function shadeRGB(c: number, d: number): number {
  const f = (x: number) => Math.max(0, Math.min(255, x + d));
  return (f(c >> 16) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
}

/** One chunk of the town as an image, one pixel per tile: grounds, roofs with a ridge and an outline, trees. */
function tileChunk(t: TileTown, cx: number, cy: number): { cv: HTMLCanvasElement; R: Raster } {
  let m = tileChunks.get(t);
  if (!m) tileChunks.set(t, (m = new Map()));
  const key = `${cx},${cy}`;
  let c = m.get(key);
  if (c) return c;
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const R = tileWindow(t, x0, y0, x0 + CHUNK, y0 + CHUNK);
  c = { cv: rasterCanvas(R, t.style), R };
  m.set(key, c);
  return c;
}

/** Any window of tiles as an image, one pixel per tile: grounds, roofs with a ridge and an outline, trees. */
function rasterCanvas(R: Raster, style?: TownStyle): HTMLCanvasElement {
  const x0 = R.x0, y0 = R.y0, CW = R.w, CH = R.h;
  const cv = document.createElement("canvas");
  cv.width = CW;
  cv.height = CH;
  const g = cv.getContext("2d")!;
  const img = g.createImageData(CW, CH);
  const px = img.data;
  const put = (i: number, rgb: number) => {
    px[i * 4] = rgb >> 16;
    px[i * 4 + 1] = (rgb >> 8) & 255;
    px[i * 4 + 2] = rgb & 255;
    px[i * 4 + 3] = 255;
  };
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    const c2 = j * CW + i, gr = R.g[c2]!, bi = R.b[c2]!;
    if (bi >= 0) {
      const b = R.bs[bi]!, x = x0 + i, y = y0 + j;
      let col = roofOf(b.kind, style);
      const of = (a: number, b2: number) => {
        for (let q = 0; q < b.rects.length; q += 4) if (a >= b.rects[q]! && b2 >= b.rects[q + 1]! && a < b.rects[q]! + b.rects[q + 2]! && b2 < b.rects[q + 1]! + b.rects[q + 3]!) return true;
        return false;
      };
      // Outline only round the whole building, not between its parts.
      const edge = !of(x - 1, y) || !of(x + 1, y) || !of(x, y - 1) || !of(x, y + 1);
      // Later parts on top (a hall's tower over its roof).
      for (let q = b.rects.length - 4; q >= 0; q -= 4) {
        const rx = b.rects[q]!, ry = b.rects[q + 1]!, rw = b.rects[q + 2]!, rh = b.rects[q + 3]!;
        if (x < rx || y < ry || x >= rx + rw || y >= ry + rh) continue;
        // Ridge along the long side; light from the north-west.
        const along = rw >= rh;
        const p = along ? y - ry : x - rx, n = along ? rh : rw, mid = (n - 1) / 2;
        const d = Math.abs(p - mid) < 0.6 ? 18 : p < mid ? 6 : -14;
        // A small square part of a bigger building is a tower: darker, its own outline.
        const tower = q > 0 && rw === rh && rw <= 8 && STONE_KINDS.has(b.kind);
        const rimT = tower && (x === rx || y === ry || x === rx + rw - 1 || y === ry + rh - 1);
        col = edge || rimT ? shadeRGB(col, -42) : tower ? shadeRGB(col, -14 + (Math.abs(x - rx - (rw - 1) / 2) + Math.abs(y - ry - (rh - 1) / 2) < 1.2 ? 16 : 0)) : shadeRGB(col, d + (STONE_KINDS.has(b.kind) ? 0 : ((rx * 7 + ry * 13) % 5) * 3 - 6));
        break;
      }
      put(c2, col);
    } else {
      let col = GROUND_RGB[gr] ?? 0xff00ff;
      // Bridge parapets, and a faint tile texture on paving.
      if (gr === T.BRIDGE || gr === T.WOODBRIDGE) {
        const nb = (a: number, b2: number) => (a < 0 || b2 < 0 || a >= CW || b2 >= CH ? gr : R.g[b2 * CW + a]!);
        const deck = (v: number) => v === gr || v === T.ROAD || v === T.DIRT;
        if ([nb(i - 1, j), nb(i + 1, j), nb(i, j - 1), nb(i, j + 1)].some((v) => !deck(v))) col = gr === T.BRIDGE ? 0x8a8a86 : 0x6e5536;
        else if (gr === T.BRIDGE) col = 0xb3aa98;
        else if ((x0 + i + y0 + j) % 2) col = shadeRGB(col, -8);
      } else if (gr === T.FIELD || gr === T.FIELD2) col = shadeRGB(col, (x0 + i + y0 + j) % 3 === 0 ? -9 : 0);
      else if (gr === T.FOUNTAIN || gr === T.WELL) {
        const nb = (a: number, b2: number) => (a < 0 || b2 < 0 || a >= CW || b2 >= CH ? gr : R.g[b2 * CW + a]!);
        if ([nb(i - 1, j), nb(i + 1, j), nb(i, j - 1), nb(i, j + 1)].some((v) => v !== gr)) col = 0x8f8c84;
      } else if (gr === T.PLAZA || gr === T.ROAD || gr === T.STREET) col = shadeRGB(col, ((x0 + i + y0 + j) & 3) === 0 ? -5 : 0);
      put(c2, col);
    }
  }
  for (let q = 0; q < R.trees.length; q += 2) {
    const i = R.trees[q]! - x0, j = R.trees[q + 1]! - y0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b2 = j + dj;
      if (a < 0 || b2 < 0 || a >= CW || b2 >= CH || R.b[b2 * CW + a]! >= 0) continue;
      put(b2 * CW + a, di === 0 && dj === 0 ? 0x4f6e35 : Math.abs(di) + Math.abs(dj) === 2 ? GROUND_RGB[R.g[b2 * CW + a]!] ?? 0 : 0x5f8040);
    }
  }
  g.putImageData(img, 0, 0);
  return cv;
}

/**
 * Scale reference on the square: the player (one 1 m tile), a horse and cart, a 1 m grid round them, and what the
 * RPG camera would hold at 1280×720 with 32 px tiles (40 × 22.5 tiles) and with 16 px tiles (80 × 45).
 */
function drawScale(g: CanvasRenderingContext2D, t: TileTown, k: number): void {
  const p = t.plaza ?? { x: 0, y: 0, w: 0, h: 0 };
  const px = Math.round(p.x + p.w * 0.62), py = Math.round(p.y + p.h * 0.55);
  // 1 m grid, 16 × 16 tiles round the player.
  if (k >= 4) {
    g.strokeStyle = "rgba(40,30,20,0.35)";
    g.lineWidth = 1 / k;
    g.beginPath();
    for (let d = -8; d <= 8; d++) {
      g.moveTo(px + d, py - 8);
      g.lineTo(px + d, py + 8);
      g.moveTo(px - 8, py + d);
      g.lineTo(px + 8, py + d);
    }
    g.stroke();
  }
  // The player: one tile, seen from above (shoulders and head), the tile outlined.
  g.fillStyle = "rgba(255,240,120,0.55)";
  g.fillRect(px, py, 1, 1);
  g.fillStyle = "#2f4f8f";
  g.beginPath();
  g.ellipse(px + 0.5, py + 0.55, 0.32, 0.2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#e0b48c";
  g.beginPath();
  g.arc(px + 0.5, py + 0.5, 0.13, 0, Math.PI * 2);
  g.fill();
  // Horse (2.4 × 0.7 m) and cart (2.2 × 1.6 m), three tiles to the right.
  g.fillStyle = "#6b4a2e";
  g.fillRect(px + 3, py + 0.15, 2.4, 0.7);
  g.fillStyle = "#9a7a4c";
  g.fillRect(px + 5.6, py - 0.3, 2.2, 1.6);
  g.fillStyle = "#3a2a1a";
  g.fillRect(px + 6.2, py - 0.45, 0.9, 0.15);
  g.fillRect(px + 6.2, py + 1.3, 0.9, 0.15);
  // RPG camera frames, centred on the player.
  for (const [fw, fh, label] of [[40, 22.5, "RPG camera · 32 px tiles (40×22 m)"], [80, 45, "RPG camera · 16 px tiles (80×45 m)"]] as const) {
    g.strokeStyle = "#e03030";
    g.lineWidth = 2 / k;
    g.strokeRect(px + 0.5 - fw / 2, py + 0.5 - fh / 2, fw, fh);
    g.font = `${12 / k}px sans-serif`;
    g.fillStyle = "#e03030";
    g.fillText(label, px + 0.5 - fw / 2 + 3 / k, py + 0.5 - fh / 2 - 4 / k);
  }
  g.font = `${12 / k}px sans-serif`;
  g.fillStyle = "#1a1208";
  g.fillText("player (1 tile = 1 m)", px - 1, py - 1.2);
}

/** One example of each building type the town has (the one nearest the median size), drawn in its surroundings. */
const catalogCache = new WeakMap<TileTown, { kind: TileKind; b: TileBuilding; n: number; cv: HTMLCanvasElement }[]>();
function catalogOf(t: TileTown) {
  let c = catalogCache.get(t);
  if (c) return c;
  const all = t.complete ? allTileBuildings(t) : [...t.landmarks, ...tileWindow(t, -400, -400, 400, 400).bs];
  const by = new Map<TileKind, TileBuilding[]>();
  for (const b of new Set(all)) {
    const l = by.get(b.kind) ?? [];
    l.push(b);
    by.set(b.kind, l);
  }
  const area = (b: TileBuilding) => b.rects.reduce((a, _, q) => (q % 4 === 2 ? a + b.rects[q]! * b.rects[q + 1]! : a), 0);
  c = [];
  for (const kind of Object.keys(BUILDING_TYPES) as TileKind[]) {
    const l = by.get(kind);
    if (!l?.length) continue;
    const sorted = l.slice().sort((a, b) => area(a) - area(b));
    const b = sorted[Math.floor(sorted.length / 2)]!;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let q = 0; q < b.rects.length; q += 4) {
      x0 = Math.min(x0, b.rects[q]!);
      y0 = Math.min(y0, b.rects[q + 1]!);
      x1 = Math.max(x1, b.rects[q]! + b.rects[q + 2]!);
      y1 = Math.max(y1, b.rects[q + 1]! + b.rects[q + 3]!);
    }
    const m = 4;
    c.push({ kind, b, n: l.length, cv: rasterCanvas(tileWindow(t, x0 - m, y0 - m, x1 + m, y1 + m), t.style) });
  }
  catalogCache.set(t, c);
  return c;
}

/** Every building type side by side at one scale (pixels per metre), with the player's 1 m tile to compare. */
function paintCatalog(g: CanvasRenderingContext2D, t: TileTown, w: number, h: number): void {
  const items = catalogOf(t);
  g.fillStyle = "#2a2219";
  g.fillRect(0, 0, w, h);
  const LAB = 30, GAP = 10;
  const layout = (s: number) => {
    let x = GAP, y = GAP, row = 0;
    const at: { x: number; y: number; cw: number }[] = [];
    for (const it of [null, ...items]) {
      const iw = it ? it.cv.width * s : 12 * s, ih = it ? it.cv.height * s : 12 * s;
      const cw = Math.max(iw, 96);
      if (x + cw > w - GAP && x > GAP) [x, y, row] = [GAP, y + row + LAB + GAP, 0];
      at.push({ x, y, cw });
      x += cw + GAP;
      row = Math.max(row, ih);
    }
    return { at, bottom: y + row + LAB };
  };
  let s = 8;
  for (const v of [8, 6, 5, 4, 3, 2.5, 2, 1.5, 1.2, 1]) {
    s = v;
    if (layout(v).bottom <= h) break;
  }
  const { at } = layout(s);
  g.imageSmoothingEnabled = false;
  g.font = "11px sans-serif";
  // The player: one tile in a 12 × 12 m patch.
  const p0 = at[0]!;
  g.fillStyle = "#a9bd7e";
  g.fillRect(p0.x, p0.y, 12 * s, 12 * s);
  g.fillStyle = "#2f4f8f";
  g.fillRect(p0.x + 5.5 * s, p0.y + 5.5 * s, Math.max(1, s), Math.max(1, s));
  g.strokeStyle = "#e03030";
  g.lineWidth = 1;
  g.strokeRect(p0.x + 5.5 * s - 0.5, p0.y + 5.5 * s - 0.5, Math.max(1, s) + 1, Math.max(1, s) + 1);
  g.fillStyle = "#efe5cf";
  g.fillText("Player: 1 tile = 1 m", p0.x, p0.y + 12 * s + 13);
  g.fillText(`${s} px per metre`, p0.x, p0.y + 12 * s + 26);
  items.forEach((it, i) => {
    const a = at[i + 1]!, b = it.b;
    g.drawImage(it.cv, a.x, a.y, it.cv.width * s, it.cv.height * s);
    const ty = a.y + it.cv.height * s;
    g.fillStyle = "#efe5cf";
    g.fillText(`${BUILDING_TYPES[it.kind].label} ×${it.n}`, a.x, ty + 13);
    g.fillStyle = "#b9ab8e";
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity, ar = 0;
    for (let q = 0; q < b.rects.length; q += 4) {
      bx0 = Math.min(bx0, b.rects[q]!);
      by0 = Math.min(by0, b.rects[q + 1]!);
      bx1 = Math.max(bx1, b.rects[q]! + b.rects[q + 2]!);
      by1 = Math.max(by1, b.rects[q + 1]! + b.rects[q + 3]!);
      ar += b.rects[q + 2]! * b.rects[q + 3]!;
    }
    g.fillText(`${bx1 - bx0}×${by1 - by0} m · ${ar} m² · ${b.storeys} st.`, a.x, ty + 26);
  });
  const missing = (Object.keys(BUILDING_TYPES) as TileKind[]).filter((k) => !items.some((it) => it.kind === k));
  if (missing.length) {
    g.fillStyle = "#b9ab8e";
    g.fillText(`Not in this town: ${missing.map((k) => BUILDING_TYPES[k].label).join(", ")}`, GAP, h - 8);
  }
}

const tileAccessCache = new WeakMap<TileTown, { key: string; rep: ReturnType<typeof tileAccess> }>();

function paintTiles(g: CanvasRenderingContext2D, t: TileTown, w: number, h: number, v: { cx: number; cy: number; k: number }): void {
  const L = new Set(cfg.layers);
  const k = v.k;
  g.fillStyle = "#a9bd7e";
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w / 2 - v.cx * k, h / 2 - v.cy * k);
  g.scale(k, k);
  const x0 = v.cx - w / 2 / k, x1 = v.cx + w / 2 / k, y0 = v.cy - h / 2 / k, y1 = v.cy + h / 2 / k;
  // Close enough (or small enough) to draw tile by tile; else the districts as masses.
  const chunks = Math.ceil((x1 - x0) / CHUNK + 1) * Math.ceil((y1 - y0) / CHUNK + 1);
  let note = "";
  if (chunks <= 260) {
    g.imageSmoothingEnabled = false;
    for (let cy = Math.floor(y0 / CHUNK); cy * CHUNK < y1; cy++) for (let cx = Math.floor(x0 / CHUNK); cx * CHUNK < x1; cx++) {
      if (cx * CHUNK > t.x1 || (cx + 1) * CHUNK < t.x0 || cy * CHUNK > t.y1 || (cy + 1) * CHUNK < t.y0) continue;
      g.drawImage(tileChunk(t, cx, cy).cv, cx * CHUNK, cy * CHUNK);
    }
    // Windmill sails.
    if (k >= 1) for (const b of t.landmarks) if (b.kind === "windmill") {
      const mx = b.rects[0]! + 3, my = b.rects[1]! + 3;
      g.strokeStyle = "#5b4a36";
      g.lineWidth = 0.8;
      g.beginPath();
      for (const a of [0.4, 0.4 + Math.PI / 2, 0.4 + Math.PI, 0.4 + (3 * Math.PI) / 2]) {
        g.moveTo(mx, my);
        g.lineTo(mx + Math.cos(a) * 8, my + Math.sin(a) * 8);
      }
      g.stroke();
    }
    if (L.has("night")) {
      g.fillStyle = "rgba(8,12,34,0.68)";
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.globalCompositeOperation = "lighter";
      const seen = new Set<TileBuilding>();
      const r0 = Math.max(1.6, 2.5 / k);
      for (let cy = Math.floor(y0 / CHUNK); cy * CHUNK < y1; cy++) for (let cx = Math.floor(x0 / CHUNK); cx * CHUNK < x1; cx++) {
        const ch = tileChunks.get(t)?.get(`${cx},${cy}`);
        if (!ch) continue;
        for (const b of ch.R.bs) {
          if (seen.has(b)) continue;
          seen.add(b);
          const L2 = buildingLights(b);
          for (let q = 0; q < L2.length; q += 2) {
            const gr = g.createRadialGradient(L2[q]!, L2[q + 1]!, 0, L2[q]!, L2[q + 1]!, r0);
            gr.addColorStop(0, "rgba(255,200,110,0.9)");
            gr.addColorStop(0.35, "rgba(255,160,60,0.35)");
            gr.addColorStop(1, "rgba(255,140,40,0)");
            g.fillStyle = gr;
            g.fillRect(L2[q]! - r0, L2[q + 1]! - r0, r0 * 2, r0 * 2);
          }
        }
      }
      // Torches at the gates.
      for (const gt of t.wall?.gates ?? []) {
        const gr = g.createRadialGradient(gt.x, gt.y, 0, gt.x, gt.y, 6);
        gr.addColorStop(0, "rgba(255,180,80,0.8)");
        gr.addColorStop(1, "rgba(255,140,40,0)");
        g.fillStyle = gr;
        g.fillRect(gt.x - 6, gt.y - 6, 12, 12);
      }
      g.globalCompositeOperation = "source-over";
    }
    if (L.has("scale")) drawScale(g, t, k);
    if (L.has("access")) {
      const s = 64;
      const wx0 = Math.floor(x0 / s) * s - 64, wy0 = Math.floor(y0 / s) * s - 64, wx1 = Math.ceil(x1 / s) * s + 64, wy1 = Math.ceil(y1 / s) * s + 64;
      if ((wx1 - wx0) * (wy1 - wy0) > 4e6) note = "access: zoom in";
      else {
        const key = `${wx0},${wy0},${wx1},${wy1}`;
        let c = tileAccessCache.get(t);
        if (c?.key !== key) tileAccessCache.set(t, (c = { key, rep: tileAccess(t, wx0, wy0, wx1, wy1, 40) }));
        const rep = c.rep;
        note = `access: ${rep.total - rep.unreached.length}/${rep.total} doors reachable in view`;
        g.fillStyle = "#e030c0";
        for (const b of rep.unreached) for (let q = 0; q < b.rects.length; q += 4) g.fillRect(b.rects[q]!, b.rects[q + 1]!, b.rects[q + 2]!, b.rects[q + 3]!);
        if (k >= 3) {
          g.fillStyle = "#1f7a32";
          for (const b of rep.R.bs) if (b.door) g.fillRect(b.door[0] + 0.25, b.door[1] + 0.25, 0.5, 0.5);
        }
      }
    }
  } else {
    // Far: districts as masses, roads, wall, water.
    const dry = tileDry(t);
    const step = Math.max(4, 3 / k);
    for (const wd of t.wards) {
      if (wd.poly.length < 6) continue;
      poly(g, wd.poly);
      g.fillStyle = wd.zone === "farm" ? "#c3bc78" : wd.zone === "outer" ? "#b9a77c" : wd.zone === "dense" ? "#94705a" : "#a36b52";
      g.fill();
    }
    g.strokeStyle = "#cdbf9a";
    g.lineWidth = Math.max(5, 1 / k);
    for (const wd of t.wards) if (wd.poly.length >= 6) {
      poly(g, wd.poly);
      g.stroke();
    }
    // Water over the districts: the river runs through the town, it is not built over.
    g.fillStyle = "#6f9dc0";
    for (let y = Math.floor(y0 / step) * step; y < y1; y += step) for (let x = Math.floor(x0 / step) * step; x < x1; x += step) if (!dry(x + step / 2, y + step / 2)) g.fillRect(x, y, step, step);
    for (const b of t.bridges) {
      g.fillStyle = "#b8a888";
      g.fillRect(b.r.x, b.r.y, b.r.w, b.r.h);
    }
    g.strokeStyle = "#f1e6c6";
    for (const rd of t.roads) {
      g.lineWidth = Math.max(rd.width, 2.5 / k);
      g.beginPath();
      g.moveTo(rd.pts[0]!, rd.pts[1]!);
      for (let q = 2; q < rd.pts.length; q += 2) g.lineTo(rd.pts[q]!, rd.pts[q + 1]!);
      g.stroke();
    }
    if (t.plaza) {
      g.fillStyle = "#e6dabb";
      g.fillRect(t.plaza.x, t.plaza.y, t.plaza.w, t.plaza.h);
    }
    if (t.wall) {
      poly(g, t.wall.line);
      g.strokeStyle = "#6f757c";
      g.lineWidth = Math.max(3, 1.5 / k);
      g.stroke();
    }
    for (const b of t.landmarks) if (b.kind === "cathedral" || b.kind === "keep" || b.kind === "townhall") {
      g.fillStyle = "#80868e";
      for (let q = 0; q < b.rects.length; q += 4) g.fillRect(b.rects[q]!, b.rects[q + 1]!, b.rects[q + 2]!, b.rects[q + 3]!);
    }
    if (L.has("night")) {
      // From afar the town is a glow, brightest where people are thickest.
      g.fillStyle = "rgba(8,12,34,0.7)";
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.globalCompositeOperation = "lighter";
      for (const wd of t.wards) {
        if (wd.poly.length < 6) continue;
        const dens = wd.zone === "farm" ? 0.1 : wd.zone === "outer" ? 0.3 : wd.zone === "military" ? 0.4 : 0.75;
        const rr = Math.sqrt(wd.area) * 0.75;
        const gr = g.createRadialGradient(wd.cx, wd.cy, 0, wd.cx, wd.cy, rr);
        gr.addColorStop(0, `rgba(255,180,90,${0.35 * dens})`);
        gr.addColorStop(1, "rgba(255,150,60,0)");
        g.fillStyle = gr;
        g.fillRect(wd.cx - rr, wd.cy - rr, rr * 2, rr * 2);
      }
      g.globalCompositeOperation = "source-over";
    }
  }
  g.restore();
  scaleBar(g, k, h, true);
  if (note) {
    g.font = "12px sans-serif";
    g.fillStyle = "rgba(20,16,12,0.85)";
    g.fillRect(8, 8, g.measureText(note).width + 16, 22);
    g.fillStyle = "#efe5cf";
    g.fillText(note, 16, 23);
  }
  if (focus >= 0 && hover) {
    const mx = Math.floor(v.cx + (hover.x - w / 2) / k), my = Math.floor(v.cy + (hover.y - h / 2) / k);
    const lines = [`tile ${mx}, ${my} (m from the centre) · map ${(t.cx + mx / t.k).toFixed(3)}, ${(t.cy + my / t.k).toFixed(3)}`];
    const ch = tileChunks.get(t)?.get(`${Math.floor(mx / CHUNK)},${Math.floor(my / CHUNK)}`);
    if (ch) {
      const c = (my - ch.R.y0) * ch.R.w + mx - ch.R.x0;
      const bi = ch.R.b[c]!;
      lines.push(GROUND_NAME[ch.R.g[c]!] ?? "?");
      if (bi >= 0) {
        const b: TileBuilding = ch.R.bs[bi]!;
        const area = b.rects.reduce((s2, _, q) => (q % 4 === 2 ? s2 + b.rects[q]! * b.rects[q + 1]! : s2), 0);
        lines.push(`${b.trade ? `${b.trade} (${b.kind})` : b.kind} · ${b.rects[2]}×${b.rects[3]} m${b.rects.length > 4 ? ` + ${b.rects.length / 4 - 1} part(s)` : ""} · ${area} m² · ${b.storeys} storey(s) · ${b.people} people`);
      }
    }
    g.font = "12px sans-serif";
    const wBox = Math.max(...lines.map((l) => g.measureText(l).width)) + 16;
    g.fillStyle = "rgba(20,16,12,0.85)";
    g.fillRect(w - wBox - 8, 8, wBox, lines.length * 16 + 10);
    g.fillStyle = "#efe5cf";
    lines.forEach((l, i) => g.fillText(l, w - wBox, 24 + i * 16));
  }
}
