// Town editor (v0.7, dev tool — Vite dev server only, never shipped): shape the
// scenario's towns by hand. Pick a settlement, generate it from a seed, paint the
// cells it covers, reshape and lock wards, draw roads and the wall, place landmarks,
// then export towns-534.json (or save it straight into the repo from the dev server).
//
// The editor edits designs (sim/world/townDesign.ts) through EditorModel (commands
// with undo/redo); the map draws the working copy through Markers, rebuilding only the
// edited town, at most once per animation frame. The sim is not touched until the
// scenario is restarted with the designs ("Restart with these towns").
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { GameState } from "../sim/game/types";
import type { Camera } from "../render/camera";
import type { Markers } from "../render/markers";
import type { WorldTiles } from "../sim/world/world";
import { SUB, type SubGrid } from "../sim/world/subcells";
import {
  LANDMARK_KINDS, LAYOUT_VARIANTS, WARD_KINDS, blankDesign, compactDesign, designFormIssues, designId, parseTownFile, ringArea, stableJson,
  type DesignIssue, type LandmarkKind, type SeatKind, type TownDesign, type WardDesign, type WardKind,
} from "../sim/world/townDesign";
import { designCasillas, designIssues, townPeople } from "../sim/game/sprawl";
import { designGeoIssues } from "../render/townDesign";
import { QUARTER_GUILDS, polyArea, type TownPlan } from "../render/townPlan";
import { ROAD_CELL, rasterizeTown, type TownRaster } from "../render/townGrid";
import { PEOPLE_PER_ROOF, settlementTier, tierName } from "../sim/game/towns";
import { EditorModel, autoWall, mergePolygons, snap, splitPolygon, vertexAt, wardAt } from "./model";

export interface EditorHost {
  session: () => { state: GameState; camera: Camera; markers: Markers; world: Container };
  tiles: WorldTiles;
  subgrid: SubGrid;
  canvas: HTMLCanvasElement;
  /** The baked designs (towns-534.json as loaded). */
  baked: () => Promise<TownDesign[]>;
  /** Start the scenario again with these designs in the sim (sprawl, names, holdings). */
  restart: (towns: TownDesign[]) => Promise<void>;
  /** Dev-server endpoint that writes towns-534.json into the repo. */
  saveUrl?: string;
}

type Tool = "select" | "cells" | "centre" | "wards" | "split" | "merge" | "roads" | "wall" | "landmarks";
const TOOLS: { id: Tool; key: string; label: string; tip: string }[] = [
  { id: "select", key: "1", label: "Pick", tip: "Click a settlement to edit it; drag to pan." },
  { id: "cells", key: "2", label: "Cells", tip: "Click a cell to add it to the town or take it out (red = not allowed, see the status line)." },
  { id: "centre", key: "3", label: "Centre", tip: "Drag the town's centre; the square follows." },
  { id: "wards", key: "4", label: "Wards", tip: "Click a ward to select it (a generated one is locked as it is); drag a corner to move it (Shift snaps)." },
  { id: "split", key: "5", label: "Split", tip: "Drag a line across a ward to cut it in two." },
  { id: "merge", key: "6", label: "Merge", tip: "Click two wards that share a side to join them." },
  { id: "roads", key: "7", label: "Roads", tip: "Click to draw a road (Enter or double-click ends it, Shift snaps); Alt+click a road removes it." },
  { id: "wall", key: "8", label: "Wall", tip: "Click to draw the wall (click the first point to close). Drag a corner; Ctrl+click toggles a gate; Alt+click removes a corner; click a side to add one." },
  { id: "landmarks", key: "9", label: "Marks", tip: "Click to place the chosen landmark; drag one to move it; Del removes the selected one." },
];

const WARD_COLOR: Record<WardKind, number> = {
  market: 0xe8c560, castle: 0x8d8f9e, cathedral: 0xb6a6dd, merchant: 0xd8843e, patriciate: 0x5c83cc,
  craft: 0xa8653a, common: 0xc9b98e, military: 0xc8423e, slum: 0x7f6450, farm: 0x93b45e,
};
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const LAYERS = ["wards", "buildings", "roads", "wall", "cells", "raster", "water", "fields", "marks"] as const;
type Layer = (typeof LAYERS)[number];
const LOD_SCALES = [2, 6, 12, 40];
const AUTOSAVE_KEY = "marches.townEditor.v1";

const CSS = `
#townEditor { position: fixed; top: 64px; right: 10px; bottom: 10px; width: 330px; z-index: 40; overflow-y: auto; font-size: 12px;
  background: rgba(28,22,16,0.94); color: #efe5cf; border: 1px solid #8a6b3a; border-radius: 6px; padding: 8px; font-family: system-ui, sans-serif; }
#townEditor h3 { margin: 10px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #e3c27a; border-bottom: 1px solid #5a4528; }
#townEditor button { background: #3a2d1e; color: #efe5cf; border: 1px solid #7a5d33; border-radius: 3px; padding: 3px 6px; margin: 2px 2px 2px 0; cursor: pointer; font-size: 12px; }
#townEditor button:hover { background: #57432b; } #townEditor button.on { background: #8a6b3a; color: #fff; } #townEditor button:disabled { opacity: 0.4; cursor: default; }
#townEditor input[type=text], #townEditor input[type=number], #townEditor select { background: #1c160f; color: #efe5cf; border: 1px solid #7a5d33; border-radius: 3px; padding: 2px 4px; font-size: 12px; }
#townEditor .row { display: flex; align-items: center; gap: 6px; margin: 3px 0; } #townEditor .row > label { min-width: 62px; color: #cdb68a; }
#townEditor .kinds button { padding: 2px 5px; color: #111; font-weight: 600; } #townEditor .muted { color: #9d8a68; }
#townEditor .issue.error { color: #ff8a7a; } #townEditor .issue.warning { color: #f3cf6b; } #townEditor .ok { color: #9fd58a; }
#townEditor #teStatus { position: sticky; bottom: -8px; background: rgba(28,22,16,0.98); padding: 4px 0; border-top: 1px solid #5a4528; margin-top: 8px; color: #cdb68a; }
#townEditor .tools button { min-width: 46px; } #townEditor .kbd { font-size: 10px; color: #9d8a68; margin-left: 2px; }
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};

let opened: TownEditor | null = null;

/** Open the editor (once). */
export function openEditor(host: EditorHost): void {
  if (opened) return;
  opened = new TownEditor(host);
}

class TownEditor {
  private model = new EditorModel();
  private bakedText = new Map<string, string>();
  private root = el("div", { id: "townEditor" });
  private g = new Graphics();
  private labels = new Container();
  private attachedTo: Container | null = null;
  private tool: Tool = "select";
  /** Seat world cell of the town being edited. */
  private cell = -1;
  private ward = -1; // selected locked ward
  private landmark = -1;
  private mergeFirst = -1;
  private drawing: number[] = []; // road / wall / split points in progress
  private drag: { kind: "pan" | "vertex" | "centre" | "wallVertex" | "landmark" | "split"; sx: number; sy: number; moved: boolean; refs?: [number, number][]; index?: number } | null = null;
  private layers: Record<Layer, boolean> = { wards: true, buildings: true, roads: true, wall: true, cells: true, raster: false, water: false, fields: false, marks: true };
  private lmKind: LandmarkKind = "keep";
  private roadMain = true;
  private previewSize = false;
  private hover = { x: 0, y: 0, cell: -1, why: "" };
  private pending = new Set<string>();
  private dirtyOverlay = true;
  private lastView = "";
  private status = "";
  private rasterCache: { plan: TownPlan; raster: TownRaster } | null = null;
  private autosaveTimer = 0;
  private lodIndex = 3;

  constructor(private host: EditorHost) {
    const style = el("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    document.body.appendChild(this.root);
    this.g.eventMode = "none";
    this.labels.eventMode = "none";
    this.model.onChange = (id) => {
      if (id === null) for (const d of this.model.list()) this.pending.add(d.id);
      else this.pending.add(id);
      this.dirtyOverlay = true;
      this.scheduleAutosave();
      this.render();
    };
    this.bindInput();
    (window as unknown as { townEditor: TownEditor }).townEditor = this; // console/tests poke at it
    void this.init();
    requestAnimationFrame(this.frame);
  }

  private get s() {
    return this.host.session();
  }

  private async init(): Promise<void> {
    const baked = await this.host.baked();
    for (const d of baked) this.bakedText.set(d.id, JSON.stringify(compactDesign(d)));
    let list = baked;
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { at: string; towns: unknown };
        const parsed = parseTownFile({ v: 1, towns: saved.towns });
        const same = stableJson(parsed.towns.map(compactDesign)) === stableJson(baked.map(compactDesign));
        if (!same && parsed.towns.length && confirm(`Town editor: restore your unsaved work from ${new Date(saved.at).toLocaleString()}? (Cancel loads towns-534.json)`)) list = parsed.towns;
      }
    } catch {
      /* no storage or a broken autosave: start from the baked file */
    }
    this.model.load(list);
    if (list !== baked) this.model.markDirty(); // restored work is unsaved against the file
    this.render();
    this.say("Town editor open. Pick a settlement (tool 1) or search by name.");
  }

  // ---------- helpers ----------

  private design(): TownDesign | undefined {
    return this.cell >= 0 ? this.model.designs.get(designId(this.cell)) : undefined;
  }

  private seatCounty(cell = this.cell): number {
    return cell >= 0 ? this.s.state.geo.cellCounty[cell]! : -1;
  }

  /** Every settlement: its seat cell, name and drawn centre. */
  private towns(): { cell: number; name: string; x: number; y: number }[] {
    const st = this.s.state;
    const out: { cell: number; name: string; x: number; y: number }[] = [];
    for (const c of st.counties) {
      const h = c.holdings.find((x) => x.daysLeft <= 0) ?? c.holdings[0];
      if (!h) continue;
      const d = this.model.designs.get(designId(h.cell));
      out.push({ cell: h.cell, name: d?.name ?? h.name, x: d ? d.centre[0] : st.world.cx[h.cell]!, y: d ? d.centre[1] : st.world.cy[h.cell]! });
    }
    return out;
  }

  private plan(): TownPlan | undefined {
    return this.cell >= 0 ? this.s.markers.planOf(this.cell) : undefined;
  }

  /** Patches with a building standing at the town's size now (its people, or the previewed size). */
  private shownPatches(plan: TownPlan): Set<number> {
    const d = this.design();
    const pop = this.previewSize && d?.size ? d.size : townPeople(this.s.state, this.seatCounty()).population;
    const n = Math.max(12, Math.round(pop / PEOPLE_PER_ROOF));
    return new Set(plan.buildings.slice(0, n).map((b) => b.patch));
  }

  private geoFor(d: TownDesign) {
    const st = this.s.state;
    const c = this.seatCounty(d.cell);
    return this.s.markers.designGeo(Math.max(0, c), d.centre[0], d.centre[1], d.holding ?? (c >= 0 ? st.counties[c]!.kind : undefined));
  }

  private say(msg: string): void {
    this.status = msg;
    const s = this.root.querySelector("#teStatusMsg");
    if (s) s.textContent = msg;
  }

  /** Make sure the picked town has a design, starting from what is drawn now (same seed: nothing moves). */
  private ensure(label = "Start design"): TownDesign | undefined {
    if (this.cell < 0) return undefined;
    const have = this.design();
    if (have) return have;
    const st = this.s.state;
    const c = this.seatCounty();
    const h = c >= 0 ? st.counties[c]!.holdings[0] : undefined;
    if (!h) return undefined;
    const plan = this.plan();
    const d = blankDesign(this.cell, plan?.x ?? st.world.cx[this.cell]!, plan?.y ?? st.world.cy[this.cell]!, h.id * 31 + 7);
    this.model.put(d, label);
    return this.design();
  }

  private issues(d: TownDesign): DesignIssue[] {
    const others = this.model.list().filter((o) => o.id !== d.id);
    return [...designFormIssues(d), ...designIssues(this.s.state, d, others), ...designGeoIssues(d, this.geoFor(d))];
  }

  private status3(d: TownDesign | undefined): string {
    if (!d) return "generated";
    const baked = this.bakedText.get(d.id);
    const now = JSON.stringify(compactDesign(d));
    return baked === now ? "baked" : baked ? "edited (unsaved)" : "new (unsaved)";
  }

  // ---------- panel ----------

  private render(): void {
    const st = this.s.state;
    const d = this.design();
    const root = this.root;
    root.innerHTML = "";
    const head = el("div", { class: "row" });
    head.append(el("b", {}, "Town editor"), el("span", { class: "muted" }, ` ${this.model.list().length} designs${this.model.dirty ? " · unsaved" : ""}`));
    const close = el("button", { title: "Close the editor (designs stay drawn; reload to drop them)" }, "✕");
    close.onclick = () => this.close();
    head.append(close);
    root.append(head);

    // Search.
    const search = el("input", { type: "text", placeholder: "Find a settlement by name…", list: "teTowns", style: "width: 100%" });
    const dl = el("datalist", { id: "teTowns" });
    for (const t of this.towns().sort((a, b) => a.name.localeCompare(b.name))) dl.append(el("option", { value: t.name }));
    search.onchange = () => {
      const t = this.towns().find((x) => x.name.toLowerCase() === search.value.trim().toLowerCase());
      if (t) this.pick(t.cell, true);
      else this.say(`No settlement called "${search.value}".`);
    };
    root.append(search, dl);

    // Tools.
    root.append(el("h3", {}, "Tools"));
    const tools = el("div", { class: "tools" });
    for (const t of TOOLS) {
      const b = el("button", { title: `${t.tip} (key ${t.key})`, class: this.tool === t.id ? "on" : "" });
      b.append(t.label, el("span", { class: "kbd" }, t.key));
      b.onclick = () => this.setTool(t.id);
      tools.append(b);
    }
    root.append(tools);
    const ur = el("div", { class: "row" });
    const undo = el("button", { title: `Undo ${this.model.undoLabel ?? ""} (Ctrl+Z)` }, "↶ Undo");
    undo.disabled = !this.model.canUndo;
    undo.onclick = () => this.model.undo();
    const redo = el("button", { title: `Redo ${this.model.redoLabel ?? ""} (Ctrl+Y)` }, "↷ Redo");
    redo.disabled = !this.model.canRedo;
    redo.onclick = () => this.model.redo();
    const lod = el("button", { title: "Preview the town at each zoom: far marker → mid → near → full plan (key L)" }, `Zoom: ${["far", "mid", "near", "plan"][this.lodIndex]}`);
    lod.onclick = () => this.cycleLod();
    ur.append(undo, redo, lod);
    root.append(ur);

    // Town.
    root.append(el("h3", {}, "Settlement"));
    if (this.cell < 0) {
      root.append(el("div", { class: "muted" }, "None picked: click a settlement with Pick (1), or search above."));
    } else {
      const c = this.seatCounty();
      const county = st.counties[c]!;
      const owner = st.realms[st.countyOwner[c]!];
      const people = townPeople(st, c);
      const h = county.holdings[0];
      root.append(el("div", {}, `${d?.name ?? h?.name ?? "?"} — cell ${this.cell} · ${owner?.name ?? "nobody"}`));
      root.append(el("div", { class: "muted" }, `${Math.round(people.population).toLocaleString()} people · ${tierName(settlementTier(people.population))} · ${this.status3(d)}`));
      if (!d) {
        const start = el("button", { title: "Start a design from the town as drawn now (nothing moves until you change it)" }, "Start design");
        start.onclick = () => this.ensure();
        root.append(start);
      } else {
        const row = el("div", { class: "row" });
        const revert = el("button", { title: "Back to the baked version (or to the generated town if it was never baked)" }, "Revert");
        revert.onclick = () => {
          const baked = this.bakedText.get(d.id);
          if (baked) this.model.put(JSON.parse(baked) as TownDesign, "Revert to baked");
          else this.model.remove(d.id, "Drop design");
        };
        const del = el("button", { title: "Delete this design: the town is generated again" }, "Delete design");
        del.onclick = () => this.model.remove(d.id);
        const exp = el("button", { title: "Download this design alone (JSON)" }, "Export one");
        exp.onclick = () => this.download(`${d.id.replace(":", "-")}.json`, stableJson(compactDesign(d)) + "\n");
        row.append(revert, del, exp);
        root.append(row);
        this.renderGenerate(d);
        this.renderToolPanel(d);
        this.renderIssues(d);
      }
    }

    // Layers.
    root.append(el("h3", {}, "Layers"));
    const layers = el("div");
    for (const l of LAYERS) {
      const lab = el("label", { title: `Show ${l}` });
      const cb = el("input", { type: "checkbox" });
      cb.checked = this.layers[l];
      cb.onchange = () => {
        this.layers[l] = cb.checked;
        this.dirtyOverlay = true;
        if (l === "buildings") this.s.markers.settlements.visible = cb.checked;
      };
      lab.append(cb, ` ${l} `);
      layers.append(lab);
    }
    root.append(layers);

    // File.
    root.append(el("h3", {}, "Save"));
    const file = el("div", { class: "row", style: "flex-wrap: wrap" });
    const exp = el("button", { title: "Download towns-534.json (all designs, sorted, stable). Blocked while any design has an error." }, "Export file");
    exp.onclick = () => this.exportAll(false);
    file.append(exp);
    if (this.host.saveUrl) {
      const save = el("button", { title: "Write public/world/avantrere/towns-534.json in the repo (dev server only)" }, "Save to repo");
      save.onclick = () => this.exportAll(true);
      file.append(save);
    }
    const imp = el("button", { title: "Load a towns file (replaces the working copy) or a single design (adds or replaces it)" }, "Import…");
    imp.onclick = () => this.importFile();
    const restart = el("button", { title: "Start the 534 scenario again with these designs in the simulation (sprawl, names, holdings)" }, "Restart with these towns");
    restart.onclick = () => void this.restart();
    file.append(imp, restart);
    root.append(file);
    root.append(el("div", { class: "muted" }, "Downloads don't work in the claude.ai artifact viewer — use the Vite dev server (npm run dev)."));

    const status = el("div", { id: "teStatus" });
    status.append(el("div", { id: "teStatusMsg" }, this.status), el("div", { id: "tePerf", class: "muted" }, ""));
    root.append(status);
  }

  private renderGenerate(d: TownDesign): void {
    const root = this.root;
    root.append(el("h3", {}, "Generate"));
    const row = (label: string, ...nodes: Node[]) => {
      const r = el("div", { class: "row" });
      r.append(el("label", {}, label), ...nodes);
      root.append(r);
    };
    const name = el("input", { type: "text", value: d.name ?? "", placeholder: "(the scenario's name)", title: "Name of the settlement (applied to the game at scenario start)" });
    name.onchange = () => this.model.set(d.id, "name", name.value.trim() || undefined, "Rename");
    row("Name", name);
    const seat = el("select", { title: "Holding kind of the seat (applied to the game at scenario start)" });
    for (const k of ["", "city", "castle", "temple"]) seat.append(el("option", { value: k }, k || "(as in game)"));
    seat.value = d.holding ?? "";
    seat.onchange = () => this.model.set(d.id, "holding", (seat.value || undefined) as SeatKind | undefined, "Holding kind");
    row("Seat", seat);
    const seed = el("input", { type: "number", value: String(d.seed), style: "width: 90px", title: "Generator seed" });
    seed.onchange = () => this.model.set(d.id, "seed", Math.round(Number(seed.value)) || 0, "Seed");
    const reroll = el("button", { title: "New seed: everything not locked is generated again" }, "Reroll");
    reroll.onclick = () => this.model.set(d.id, "seed", Math.floor(Math.random() * 1e9), "Reroll");
    row("Seed", seed, reroll);
    const variant = el("select", { title: "Layout variant" });
    for (const v of LAYOUT_VARIANTS) variant.append(el("option", { value: v }, v));
    variant.value = d.variant ?? "radial";
    variant.onchange = () => this.model.set(d.id, "variant", variant.value === "radial" ? undefined : (variant.value as TownDesign["variant"]), "Layout");
    const rural = el("input", { type: "checkbox", title: "Drawn as a farming hamlet" });
    rural.checked = !!d.rural;
    rural.onchange = () => this.model.set(d.id, "rural", rural.checked || undefined, "Rural");
    row("Layout", variant, rural, el("span", {}, "rural"));
    const density = el("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(d.density ?? 0.5), title: "How full of buildings the generated wards are (0.5 = default)" });
    density.oninput = () => this.model.setLive(d.id, "density", Number(density.value) === 0.5 ? undefined : Number(density.value));
    density.onchange = () => this.model.commit("Density");
    row("Density", density);
    const size = el("input", { type: "range", min: "100", max: "20000", step: "100", value: String(d.size ?? 3000), title: "Population to preview the town at (saved as the design's size)" });
    const sizeVal = el("span", {}, String(d.size ?? "—"));
    size.oninput = () => {
      sizeVal.textContent = size.value;
      this.model.setLive(d.id, "size", Number(size.value));
      if (this.previewSize) this.s.markers.setPreview(d.cell, Number(size.value));
    };
    size.onchange = () => this.model.commit("Size");
    const pv = el("input", { type: "checkbox", title: "Draw the town at this size instead of its population" });
    pv.checked = this.previewSize;
    pv.onchange = () => {
      this.previewSize = pv.checked;
      this.s.markers.setPreview(d.cell, pv.checked ? (d.size ?? 3000) : null);
    };
    row("Size", size, sizeVal, pv, el("span", {}, "preview"));
    const lc = el("input", { type: "checkbox", title: "Lock the centre (the Centre tool won't move it)" });
    lc.checked = !!d.locks?.centre;
    lc.onchange = () => this.model.set(d.id, "locks", { ...d.locks, centre: lc.checked || undefined }, "Lock centre");
    row("Centre", el("span", {}, `${d.centre[0].toFixed(2)}, ${d.centre[1].toFixed(2)}`), lc, el("span", {}, "locked"));
    root.append(el("div", { class: "muted" }, `${d.cells.length} cell(s) · ${d.wards.length} locked ward(s) · ${d.roads.length ? `${d.roads.length} designed road(s)` : "generated roads"} · ${d.wall ? `wall, ${d.wall.gates.length} gate(s)` : "generated wall"}`));
  }

  private renderToolPanel(d: TownDesign): void {
    const root = this.root;
    const plan = this.plan();
    if (this.tool === "wards" || this.tool === "split" || this.tool === "merge") {
      root.append(el("h3", {}, "Ward"));
      const all = el("div", { class: "row" });
      const lockAll = el("button", { title: "Lock every generated ward as it is now (a reroll then only changes the lots)" }, "Lock all");
      lockAll.onclick = () => {
        if (!plan) return;
        // Only wards with lots in them: the empty outskirts stay the generator's.
        const built = this.shownPatches(plan);
        const wards = [...d.wards, ...plan.patches.filter((p, i) => p.locked === undefined && built.has(i) && !p.edge && !p.water && p.ward !== "farm" && p.poly.length >= 6).map((p): WardDesign => ({ poly: p.poly.slice(), kind: p.ward, locked: true, ...(p.guild ? { guild: p.guild } : {}) }))];
        this.model.set(d.id, "wards", wards, "Lock all wards");
      };
      const unlockAll = el("button", { title: "Hand every ward back to the generator" }, "Unlock all");
      unlockAll.onclick = () => this.model.set(d.id, "wards", [], "Unlock all wards");
      all.append(lockAll, unlockAll);
      root.append(all);
      const w = d.wards[this.ward];
      if (!w) {
        root.append(el("div", { class: "muted" }, "Click a ward. A generated ward is locked as it is when you select it."));
        return;
      }
      const kinds = el("div", { class: "kinds" });
      for (const k of WARD_KINDS) {
        const b = el("button", { style: `background:${hex(WARD_COLOR[k])}${w.kind === k ? "; outline: 2px solid #fff" : ""}`, title: `Make it a ${k} ward` }, k);
        b.onclick = () => this.setWard(this.ward, { ...w, kind: k }, `Ward kind: ${k}`);
        kinds.append(b);
      }
      root.append(kinds);
      const r = el("div", { class: "row" });
      const dens = el("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(w.density ?? 0.5), title: "How full of buildings this ward is" });
      dens.oninput = () => {
        const wards = d.wards.slice();
        wards[this.ward] = { ...w, density: Number(dens.value) };
        this.model.setLive(d.id, "wards", wards);
      };
      dens.onchange = () => this.model.commit("Ward density");
      r.append(el("label", {}, "Density"), dens);
      root.append(r);
      if (w.kind === "craft") {
        const guild = el("select", { title: "The guild that works here" });
        for (const g of ["", ...QUARTER_GUILDS]) guild.append(el("option", { value: g }, g || "(none)"));
        guild.value = w.guild ?? "";
        guild.onchange = () => this.setWard(this.ward, { ...w, guild: guild.value || undefined }, "Guild");
        const gr = el("div", { class: "row" });
        gr.append(el("label", {}, "Guild"), guild);
        root.append(gr);
      }
      const n = plan ? plan.buildings.filter((b) => plan.patches[b.patch]?.locked === this.ward).length : 0;
      const area = Math.abs(ringArea(w.poly));
      root.append(el("div", { class: "muted" }, `Ward ${this.ward}: ${area.toFixed(3)} tiles² (${(area * 16).toFixed(2)} km²) · ${n} lot(s) · locked`));
      const unlock = el("button", { title: "Hand this ward back to the generator (Del)" }, "Unlock / remove");
      unlock.onclick = () => this.deleteSelection();
      root.append(unlock);
    } else if (this.tool === "roads") {
      root.append(el("h3", {}, "Roads"));
      const r = el("div", { class: "row" });
      const main = el("button", { class: this.roadMain ? "on" : "", title: "New roads are main roads (wide, with gates)" }, "Main road");
      main.onclick = () => ((this.roadMain = true), this.render());
      const lane = el("button", { class: this.roadMain ? "" : "on", title: "New roads are lanes" }, "Lane");
      lane.onclick = () => ((this.roadMain = false), this.render());
      r.append(main, lane);
      root.append(r);
      const r2 = el("div", { class: "row" });
      const copy = el("button", { title: "Copy the generated main roads into the design (then edit them)" }, "Copy generated");
      copy.onclick = () => this.copyRoads();
      const clear = el("button", { title: "Drop the designed roads: the generator lays them again" }, "Use generated");
      clear.onclick = () => this.model.set(d.id, "roads", [], "Generated roads");
      r2.append(copy, clear);
      root.append(r2);
    } else if (this.tool === "wall") {
      root.append(el("h3", {}, "Wall"));
      const r = el("div", { class: "row" });
      const auto = el("button", { title: "The hull of the locked wards (or all wards) a little out, gates where the roads cross" }, "Auto-wall");
      auto.onclick = () => {
        const built = plan ? this.shownPatches(plan) : new Set<number>();
        const wards = d.wards.length ? d : { ...d, wards: (plan?.patches ?? []).filter((p, i) => built.has(i) && !p.edge && !p.water && p.ward !== "farm").map((p): WardDesign => ({ poly: p.poly, kind: p.ward })) };
        const wall = autoWall(wards, (plan?.roads ?? []).map((x) => [...x.pts, x.out.x, x.out.y]));
        if (wall) this.model.set(d.id, "wall", { ...wall, locked: true }, "Auto-wall");
        else this.say("No wards to wall in.");
      };
      const clear = el("button", { title: "Remove the designed wall (the town walls itself by size again)" }, "Clear wall");
      clear.onclick = () => this.model.set(d.id, "wall", undefined, "Clear wall");
      r.append(auto, clear);
      root.append(r);
      if (d.wall) root.append(el("div", { class: "muted" }, `${d.wall.pts.length / 2} corners, gates at ${d.wall.gates.join(", ") || "none"}`));
    } else if (this.tool === "landmarks") {
      root.append(el("h3", {}, "Landmarks"));
      const kinds = el("div");
      for (const k of LANDMARK_KINDS) {
        const b = el("button", { class: this.lmKind === k ? "on" : "", title: k === "keep" || k === "cathedral" || k === "market" ? `Place the ${k}: the ward under it becomes the ${k}` : `A ${k} marker (drawn and labelled)` }, k);
        b.onclick = () => ((this.lmKind = k), this.render());
        kinds.append(b);
      }
      root.append(kinds);
      const l = d.landmarks[this.landmark];
      if (l) {
        const lab = el("input", { type: "text", value: l.label ?? "", placeholder: "label" });
        lab.onchange = () => {
          const list = d.landmarks.slice();
          list[this.landmark] = { ...l, ...(lab.value ? { label: lab.value } : {}) };
          if (!lab.value) delete list[this.landmark]!.label;
          this.model.set(d.id, "landmarks", list, "Landmark label");
        };
        const r = el("div", { class: "row" });
        r.append(el("label", {}, `${l.kind}`), lab);
        root.append(r);
      }
    } else if (this.tool === "cells") {
      root.append(el("h3", {}, "Cells"));
      root.append(el("div", { class: "muted" }, `${d.cells.length} cell(s): ${d.cells.join(", ")}. Click a cell to add or remove it; the seat stays.`));
    }
  }

  private renderIssues(d: TownDesign): void {
    this.root.append(el("h3", {}, "Validation"));
    const list = this.issues(d);
    if (!list.length) this.root.append(el("div", { class: "ok" }, "No problems."));
    for (const i of list) this.root.append(el("div", { class: `issue ${i.level}` }, `${i.level === "error" ? "✖" : "⚠"} ${i.msg}`));
    this.root.append(el("div", { class: "muted" }, `Design format v${d.v}. Errors block export; warnings don't.`));
  }

  // ---------- actions ----------

  private setTool(t: Tool): void {
    this.tool = t;
    this.drawing = [];
    this.mergeFirst = -1;
    this.dirtyOverlay = true;
    this.say(TOOLS.find((x) => x.id === t)!.tip);
    this.render();
  }

  private pick(cell: number, fly: boolean): void {
    if (this.previewSize && this.cell >= 0) this.s.markers.setPreview(this.cell, null);
    this.cell = cell;
    this.ward = this.landmark = this.mergeFirst = -1;
    this.drawing = [];
    if (this.previewSize) {
      const d = this.design();
      if (d) this.s.markers.setPreview(cell, d.size ?? 3000);
    }
    if (fly) {
      const t = this.towns().find((x) => x.cell === cell);
      if (t) this.s.camera.centerOn(t.x, t.y, LOD_SCALES[(this.lodIndex = 3)]);
    }
    this.dirtyOverlay = true;
    this.render();
  }

  private cycleLod(): void {
    const t = this.towns().find((x) => x.cell === this.cell);
    this.lodIndex = (this.lodIndex + 1) % LOD_SCALES.length;
    if (t) this.s.camera.centerOn(t.x, t.y, LOD_SCALES[this.lodIndex]);
    else this.s.camera.centerOn(...this.viewCentre(), LOD_SCALES[this.lodIndex]);
    this.render();
  }

  private viewCentre(): [number, number] {
    const p = this.s.camera.screenToTile(window.innerWidth / 2, window.innerHeight / 2);
    return [p.x, p.y];
  }

  private setWard(i: number, w: WardDesign, label: string): void {
    const d = this.design();
    if (!d) return;
    const wards = d.wards.slice();
    wards[i] = w;
    if (w.guild === undefined) delete wards[i]!.guild;
    this.model.set(d.id, "wards", wards, label);
  }

  /** Select the ward under a point: a locked one, or lock the generated patch there. */
  private selectWardAt(x: number, y: number, label = "Lock ward"): number {
    const d = this.ensure();
    if (!d) return -1;
    let i = wardAt(d.wards, x, y);
    if (i >= 0) return i;
    const plan = this.plan();
    if (!plan) return -1;
    const pi = plan.patches.findIndex((p) => p.locked === undefined && p.poly.length >= 6 && !p.edge && pointIn(p.poly, x, y));
    if (pi < 0) return -1;
    const p = plan.patches[pi]!;
    const w: WardDesign = { poly: p.poly.slice(), kind: p.ward, locked: true };
    if (p.guild) w.guild = p.guild;
    this.model.set(d.id, "wards", [...d.wards, w], label);
    i = this.design()!.wards.length - 1;
    return i;
  }

  private copyRoads(): void {
    const d = this.ensure();
    const plan = this.plan();
    if (!d || !plan) return;
    this.model.set(d.id, "roads", plan.roads.map((r) => ({ pts: [...r.pts, r.out.x, r.out.y], main: !r.minor, locked: true })), "Copy generated roads");
    this.say("The generated roads are now part of the design: edit or remove them.");
  }

  private deleteSelection(): void {
    const d = this.design();
    if (!d) return;
    if ((this.tool === "wards" || this.tool === "split" || this.tool === "merge") && d.wards[this.ward]) {
      this.model.set(d.id, "wards", d.wards.filter((_, i) => i !== this.ward), "Unlock ward");
      this.ward = -1;
    } else if (this.tool === "landmarks" && d.landmarks[this.landmark]) {
      this.model.set(d.id, "landmarks", d.landmarks.filter((_, i) => i !== this.landmark), "Remove landmark");
      this.landmark = -1;
    }
  }

  private finishDrawing(): void {
    const d = this.design();
    if (!d) return;
    if (this.tool === "roads" && this.drawing.length >= 4) {
      this.model.set(d.id, "roads", [...d.roads, { pts: this.drawing.slice(), main: this.roadMain, locked: true }], this.roadMain ? "Draw main road" : "Draw lane");
    }
    if (this.tool === "wall" && this.drawing.length >= 6) {
      this.model.set(d.id, "wall", { pts: this.drawing.slice(), gates: [], locked: true }, "Draw wall");
      this.say("Wall closed. Ctrl+click corners to make gates.");
    }
    this.drawing = [];
    this.dirtyOverlay = true;
  }

  /** Why a world cell can't join the picked town (null = it can). */
  private cellWhy(d: TownDesign, cell: number): string | null {
    const st = this.s.state;
    const c = cell >= 0 && cell < st.geo.cellCounty.length ? st.geo.cellCounty[cell]! : -1;
    if (c < 0) return "Water.";
    const seat = this.seatCounty(d.cell);
    if (c === seat) return null;
    if (st.counties[c]!.holdings.length) return `${st.counties[c]!.holdings[0]!.name} stands there.`;
    if (st.countyOwner[c] !== st.countyOwner[seat]) return `Held by ${st.realms[st.countyOwner[c]!]?.name ?? "nobody"}, not the seat's lord.`;
    const mine = new Set(designCasillas(st, d));
    if (!mine.has(c) && !st.geo.counties[c]!.neighbors.some((n) => mine.has(n))) return "Not next to the town.";
    for (const o of this.model.list()) if (o.id !== d.id && designCasillas(st, o).includes(c)) return `Part of ${o.name ?? o.id}.`;
    return null;
  }

  private toggleCell(cell: number): void {
    const d = this.ensure();
    if (!d) return;
    if (d.locks?.cells) return this.say("The cells are locked.");
    if (cell === d.cell) return this.say("The seat cell always belongs to the town.");
    if (d.cells.includes(cell)) {
      this.model.set(d.id, "cells", d.cells.filter((c) => c !== cell), "Remove cell");
      const left = this.design()!;
      const bad = designIssues(this.s.state, left).find((i) => /not joined/.test(i.msg));
      if (bad) this.say(`Cell removed — ${bad.msg}`);
      return;
    }
    const why = this.cellWhy(d, cell);
    if (why) return this.say(`Can't add cell ${cell}: ${why}`);
    this.model.set(d.id, "cells", [...d.cells, cell], "Add cell");
  }

  private async exportAll(toRepo: boolean): Promise<void> {
    const errors: string[] = [];
    for (const d of this.model.list()) for (const i of this.issues(d)) if (i.level === "error") errors.push(`${d.name ?? d.id}: ${i.msg}`);
    if (errors.length) {
      this.say(`Export blocked: ${errors.length} error(s). ${errors.slice(0, 3).join(" · ")}`);
      return;
    }
    const text = this.model.toFile();
    if (toRepo && this.host.saveUrl) {
      try {
        const r = await fetch(this.host.saveUrl, { method: "POST", headers: { "content-type": "application/json" }, body: text });
        if (!r.ok) throw new Error(await r.text());
        this.afterSave(text);
        this.say(`Saved ${this.model.list().length} designs to public/world/avantrere/towns-534.json — commit it.`);
      } catch (e) {
        this.say(`Save failed: ${(e as Error).message}`);
      }
      return;
    }
    this.download("towns-534.json", text);
    this.afterSave(text);
    this.say(`Exported ${this.model.list().length} designs. Put the file in public/world/avantrere/ and commit it.`);
  }

  private afterSave(text: string): void {
    this.model.markSaved();
    this.bakedText.clear();
    for (const d of parseTownFile(JSON.parse(text)).towns) this.bakedText.set(d.id, JSON.stringify(compactDesign(d)));
    this.render();
  }

  private download(name: string, text: string): void {
    const a = el("a", { download: name, href: URL.createObjectURL(new Blob([text], { type: "application/json" })) });
    document.body.append(a);
    a.click();
    a.remove();
  }

  private importFile(): void {
    const input = el("input", { type: "file", accept: ".json,application/json" });
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const json = JSON.parse(await f.text()) as Record<string, unknown>;
        if (json && "towns" in json) {
          const { towns, warnings } = parseTownFile(json);
          if (this.model.dirty && !confirm("Replace the working copy (unsaved edits are lost)?")) return;
          this.model.load(towns);
          this.say(`Imported ${towns.length} designs.${warnings.length ? ` ${warnings.length} dropped: ${warnings[0]}` : ""}`);
        } else {
          const { towns, warnings } = parseTownFile({ v: 1, towns: [json] });
          if (!towns[0]) return this.say(`Not a design: ${warnings[0] ?? "unknown"}`);
          this.model.put(towns[0], "Import design");
          this.pick(towns[0].cell, true);
        }
      } catch (e) {
        this.say(`Import failed: ${(e as Error).message}`);
      }
    };
    input.click();
  }

  private async restart(): Promise<void> {
    const errors = this.model.list().flatMap((d) => designFormIssues(d).filter((i) => i.level === "error"));
    if (errors.length) return this.say(`Fix the errors first: ${errors[0]!.msg}`);
    this.say("Restarting the scenario with these towns…");
    await this.host.restart(this.model.list());
    this.attachedTo = null; // a new session: attach the overlay again and draw the working copy
    for (const d of this.model.list()) this.pending.add(d.id);
    this.render();
    this.say("Scenario restarted with these towns in the simulation.");
  }

  private scheduleAutosave(): void {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ at: new Date().toISOString(), towns: this.model.list().map(compactDesign) }));
      } catch {
        /* storage full or blocked: the working copy stays in memory */
      }
    }, 400);
  }

  private close(): void {
    this.g.destroy();
    this.labels.destroy({ children: true });
    this.root.remove();
    window.removeEventListener("pointerdown", this.onDown, true);
    window.removeEventListener("pointermove", this.onMove, true);
    window.removeEventListener("pointerup", this.onUp, true);
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("dblclick", this.onDbl, true);
    this.s.markers.settlements.visible = true;
    opened = null;
    this.closed = true;
  }
  private closed = false;

  // ---------- input ----------

  private bindInput(): void {
    window.addEventListener("pointerdown", this.onDown, true);
    window.addEventListener("pointermove", this.onMove, true);
    window.addEventListener("pointerup", this.onUp, true);
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("dblclick", this.onDbl, true);
  }

  private tileAt(e: { clientX: number; clientY: number }) {
    return this.s.camera.screenToTile(e.clientX, e.clientY);
  }

  private worldCellAt(x: number, y: number): number {
    const w = this.s.state.world;
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w.width || ty >= w.height) return -1;
    return this.host.tiles.cell[ty * w.width + tx]!;
  }

  /** Snap targets: corners of wards and generated patches, wall corners, road points. */
  private snapTargets(d: TownDesign): number[] {
    const out: number[] = [];
    for (const w of d.wards) out.push(...w.poly);
    const plan = this.plan();
    if (plan) for (const p of plan.patches) if (!p.edge) out.push(...p.poly);
    if (d.wall) out.push(...d.wall.pts);
    for (const r of d.roads) out.push(...r.pts);
    if (plan) for (const r of plan.roads) out.push(...r.pts, r.out.x, r.out.y);
    out.push(d.centre[0], d.centre[1]);
    return out;
  }

  private onDown = (e: PointerEvent) => {
    if (e.target !== this.host.canvas || e.button !== 0 || this.closed) return;
    e.stopImmediatePropagation();
    const p = this.tileAt(e);
    const r = 8 / this.s.camera.scale;
    const d = this.design();
    this.drag = { kind: "pan", sx: e.clientX, sy: e.clientY, moved: false };
    if (!d && this.tool !== "select" && this.tool !== "cells") {
      if (this.cell < 0) return this.say("Pick a settlement first (tool 1).");
    }
    switch (this.tool) {
      case "centre": {
        const dd = this.ensure();
        if (dd?.locks?.centre) return this.say("The centre is locked.");
        if (dd) this.drag = { kind: "centre", sx: e.clientX, sy: e.clientY, moved: false };
        return;
      }
      case "wards": {
        const dd = this.ensure();
        if (!dd) return;
        const cur = dd.wards[this.ward];
        const v = cur ? vertexAt(cur.poly, p.x, p.y, r) : -1;
        if (cur && v >= 0) {
          // Every locked corner at this spot moves with it (wards stay joined).
          const vx = cur.poly[v * 2]!, vy = cur.poly[v * 2 + 1]!;
          const refs: [number, number][] = [];
          dd.wards.forEach((w, wi) => {
            for (let k = 0; k < w.poly.length; k += 2) if (Math.abs(w.poly[k]! - vx) < 1e-6 && Math.abs(w.poly[k + 1]! - vy) < 1e-6) refs.push([wi, k]);
          });
          this.drag = { kind: "vertex", sx: e.clientX, sy: e.clientY, moved: false, refs };
          return;
        }
        this.ward = this.selectWardAt(p.x, p.y);
        this.render();
        return;
      }
      case "split": {
        const dd = this.ensure();
        if (!dd) return;
        this.drawing = [p.x, p.y, p.x, p.y];
        this.drag = { kind: "split", sx: e.clientX, sy: e.clientY, moved: false };
        return;
      }
      case "wall": {
        const dd = this.ensure();
        if (!dd) return;
        const wall = dd.wall;
        if (wall && !this.drawing.length) {
          const v = vertexAt(wall.pts, p.x, p.y, r);
          if (v >= 0 && (e.ctrlKey || e.metaKey)) {
            const gates = wall.gates.includes(v) ? wall.gates.filter((g) => g !== v) : [...wall.gates, v].sort((a, b) => a - b);
            this.model.set(dd.id, "wall", { ...wall, gates }, wall.gates.includes(v) ? "Remove gate" : "Add gate");
            return;
          }
          if (v >= 0 && e.altKey) {
            if (wall.pts.length <= 6) return this.say("A wall needs three corners.");
            const pts = wall.pts.filter((_, k) => k >> 1 !== v);
            const gates = wall.gates.filter((g) => g !== v).map((g) => (g > v ? g - 1 : g));
            this.model.set(dd.id, "wall", { ...wall, pts, gates }, "Remove wall corner");
            return;
          }
          if (v >= 0) {
            this.drag = { kind: "wallVertex", sx: e.clientX, sy: e.clientY, moved: false, index: v };
            return;
          }
          const edge = nearestEdge(wall.pts, p.x, p.y, r);
          if (edge >= 0) {
            const at = (edge + 1) * 2;
            const pts = [...wall.pts.slice(0, at), p.x, p.y, ...wall.pts.slice(at)];
            const gates = wall.gates.map((g) => (g > edge ? g + 1 : g));
            this.model.set(dd.id, "wall", { ...wall, pts, gates }, "Add wall corner");
            return;
          }
          return this.say("Clear the wall first to draw a new one, or edit its corners.");
        }
        let [x, y] = e.shiftKey ? snap(p.x, p.y, this.snapTargets(dd), r * 1.5) : [p.x, p.y];
        if (this.drawing.length >= 6 && Math.hypot(this.drawing[0]! - x, this.drawing[1]! - y) < r) return this.finishDrawing();
        this.drawing.push(x, y);
        this.dirtyOverlay = true;
        return;
      }
      case "roads": {
        const dd = this.ensure();
        if (!dd) return;
        if (e.altKey) {
          const i = dd.roads.findIndex((rd) => nearestEdge(rd.pts, p.x, p.y, r, false) >= 0);
          if (i >= 0) this.model.set(dd.id, "roads", dd.roads.filter((_, k) => k !== i), "Remove road");
          else if (!dd.roads.length) this.say("These are generated roads: Copy generated first to edit them.");
          return;
        }
        if (!dd.roads.length && !this.drawing.length && this.plan()?.roads.length) this.copyRoads();
        const [x, y] = e.shiftKey ? snap(p.x, p.y, this.snapTargets(this.design()!), r * 1.5) : [p.x, p.y];
        this.drawing.push(x, y);
        this.dirtyOverlay = true;
        return;
      }
      case "landmarks": {
        const dd = this.ensure();
        if (!dd) return;
        const i = dd.landmarks.findIndex((l) => Math.hypot(l.x - p.x, l.y - p.y) < r);
        if (i >= 0) {
          this.landmark = i;
          this.drag = { kind: "landmark", sx: e.clientX, sy: e.clientY, moved: false, index: i };
          this.render();
          return;
        }
        this.model.set(dd.id, "landmarks", [...dd.landmarks, { kind: this.lmKind, x: p.x, y: p.y }], `Place ${this.lmKind}`);
        this.landmark = this.design()!.landmarks.length - 1;
        this.render();
        return;
      }
      default:
        return;
    }
  };

  private onMove = (e: PointerEvent) => {
    if (this.closed) return;
    const p = this.tileAt(e);
    if (e.target === this.host.canvas) {
      const cell = this.worldCellAt(p.x, p.y);
      if (cell !== this.hover.cell || this.tool === "roads" || this.tool === "wall") this.dirtyOverlay = true;
      this.hover = { x: p.x, y: p.y, cell, why: "" };
      const d = this.design();
      if (this.tool === "cells" && d && cell >= 0) {
        const why = d.cells.includes(cell) ? (cell === d.cell ? "the seat" : "in the town — click to take it out") : this.cellWhy(d, cell);
        this.hover.why = why ?? "free — click to add it";
        this.say(`Cell ${cell}: ${this.hover.why}`);
      }
    }
    const g = this.drag;
    if (!g) return;
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 4) g.moved = true;
    if (!g.moved) return;
    e.stopImmediatePropagation();
    const d = this.design();
    const r = 8 / this.s.camera.scale;
    switch (g.kind) {
      case "pan":
        this.s.camera.panBy(e.movementX, e.movementY);
        return;
      case "centre":
        if (d) this.model.setLive(d.id, "centre", [p.x, p.y]);
        return;
      case "vertex": {
        if (!d || !g.refs) return;
        const [x, y] = e.shiftKey ? snap(p.x, p.y, this.snapTargets({ ...d, wards: d.wards.filter((_, i) => !g.refs!.some(([wi]) => wi === i)) }), r * 1.5) : [p.x, p.y];
        const wards = d.wards.map((w) => ({ ...w, poly: w.poly.slice() }));
        for (const [wi, k] of g.refs) {
          wards[wi]!.poly[k] = x;
          wards[wi]!.poly[k + 1] = y;
        }
        this.model.setLive(d.id, "wards", wards);
        return;
      }
      case "wallVertex": {
        if (!d?.wall || g.index === undefined) return;
        const [x, y] = e.shiftKey ? snap(p.x, p.y, this.snapTargets(d), r * 1.5) : [p.x, p.y];
        const pts = d.wall.pts.slice();
        pts[g.index * 2] = x;
        pts[g.index * 2 + 1] = y;
        this.model.setLive(d.id, "wall", { ...d.wall, pts });
        return;
      }
      case "landmark": {
        if (!d || g.index === undefined) return;
        const list = d.landmarks.slice();
        list[g.index] = { ...list[g.index]!, x: p.x, y: p.y };
        this.model.setLive(d.id, "landmarks", list);
        return;
      }
      case "split":
        this.drawing[2] = p.x;
        this.drawing[3] = p.y;
        this.dirtyOverlay = true;
        return;
    }
  };

  private onUp = (e: PointerEvent) => {
    if (this.closed) return;
    const g = this.drag;
    this.drag = null;
    if (!g) return;
    e.stopImmediatePropagation();
    const p = this.tileAt(e);
    const d = this.design();
    if (g.kind === "centre") return this.model.commit("Move centre");
    if (g.kind === "vertex") return this.model.commit("Move ward corner");
    if (g.kind === "wallVertex") return this.model.commit("Move wall corner");
    if (g.kind === "landmark") return this.model.commit("Move landmark");
    if (g.kind === "split") {
      const [ax, ay, bx, by] = this.drawing as [number, number, number, number];
      this.drawing = [];
      this.dirtyOverlay = true;
      if (!d || Math.hypot(bx - ax, by - ay) < 1e-3) return;
      let i = wardAt(d.wards, (ax + bx) / 2, (ay + by) / 2);
      if (i < 0) i = this.selectWardAt((ax + bx) / 2, (ay + by) / 2, "Lock ward to split");
      const dd = this.design();
      const w = dd?.wards[i];
      if (!dd || !w) return this.say("Draw the line across a ward.");
      const parts = splitPolygon(w.poly, ax, ay, bx, by);
      if (!parts) return this.say("The line must cross the ward's edge exactly twice.");
      const wards = dd.wards.slice();
      wards.splice(i, 1, { ...w, poly: parts[0] }, { ...w, poly: parts[1] });
      this.model.set(dd.id, "wards", wards, "Split ward");
      this.ward = i;
      return;
    }
    if (g.moved) return; // a pan
    if (this.tool === "select") {
      const r = Math.max(1.2, 14 / this.s.camera.scale);
      let best: { cell: number; d: number } | null = null;
      for (const t of this.towns()) {
        const dd = Math.hypot(t.x - p.x, t.y - p.y);
        if (dd < r && (!best || dd < best.d)) best = { cell: t.cell, d: dd };
      }
      if (best) this.pick(best.cell, false);
      else this.say("No settlement there.");
      return;
    }
    if (this.tool === "cells") {
      if (this.cell < 0) return this.say("Pick a settlement first (tool 1).");
      const cell = this.worldCellAt(p.x, p.y);
      if (cell >= 0) this.toggleCell(cell);
      return;
    }
    if (this.tool === "merge" && d) {
      const i = this.selectWardAt(p.x, p.y, "Lock ward to merge");
      if (i < 0) return;
      if (this.mergeFirst < 0 || this.mergeFirst === i) {
        this.mergeFirst = i;
        this.ward = i;
        this.say("Now click a ward next to it.");
        this.render();
        return;
      }
      const dd = this.design()!;
      const a = dd.wards[this.mergeFirst]!, b = dd.wards[i]!;
      const poly = mergePolygons(a.poly, b.poly);
      if (!poly) {
        this.say("These wards don't share a side.");
        this.mergeFirst = i;
        return;
      }
      const wards = dd.wards.filter((_, k) => k !== i && k !== this.mergeFirst);
      wards.push({ ...a, poly, ...(polyArea(b.poly) > polyArea(a.poly) ? { kind: b.kind } : {}) });
      this.model.set(dd.id, "wards", wards, "Merge wards");
      this.ward = wards.length - 1;
      this.mergeFirst = -1;
      this.render();
    }
  };

  private onDbl = (e: MouseEvent) => {
    if (e.target !== this.host.canvas || this.closed) return;
    if (this.tool === "roads" || this.tool === "wall") {
      e.stopImmediatePropagation();
      // The double-click's second click added a point: drop the duplicate.
      const n = this.drawing.length;
      if (n >= 4 && this.drawing[n - 2] === this.drawing[n - 4] && this.drawing[n - 1] === this.drawing[n - 3]) this.drawing.length = n - 2;
      this.finishDrawing();
    }
  };

  private onKey = (e: KeyboardEvent) => {
    if (this.closed) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
    const k = e.key.toLowerCase();
    let used = true;
    if ((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) this.model.undo();
    else if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) this.model.redo();
    else if (TOOLS.some((x) => x.key === e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) this.setTool(TOOLS.find((x) => x.key === e.key)!.id);
    else if (k === "escape") {
      this.model.cancelLive();
      this.drawing = [];
      this.drag = null;
      this.mergeFirst = -1;
      this.dirtyOverlay = true;
      this.say("Cancelled.");
    } else if (k === "enter") this.finishDrawing();
    else if (k === "delete" || k === "backspace") this.deleteSelection();
    else if (k === "l") this.cycleLod();
    else used = false;
    if (used) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  // ---------- frame: apply edits to the map (one rebuild per frame), draw the overlay ----------

  private frame = () => {
    if (this.closed) return;
    requestAnimationFrame(this.frame);
    const s = this.s;
    if (this.attachedTo !== s.world) {
      // A new session destroyed the old world with its children: the overlay too.
      if (this.g.destroyed) (this.g = new Graphics()).eventMode = "none";
      if (this.labels.destroyed) (this.labels = new Container()).eventMode = "none";
      s.world.addChild(this.g, this.labels);
      this.attachedTo = s.world;
      s.markers.setDesigns(this.model.list());
      s.markers.settlements.visible = this.layers.buildings;
      this.pending.clear();
      this.dirtyOverlay = true;
    } else {
      // Keep the overlay on top of whatever the game added.
      if (s.world.children[s.world.children.length - 1] !== this.labels) s.world.addChild(this.g, this.labels);
    }
    if (this.pending.size) {
      for (const id of this.pending) {
        const d = this.model.designs.get(id);
        const cell = d?.cell ?? Number(id.slice(5));
        s.markers.setDesign(cell, d ?? null);
      }
      this.pending.clear();
      this.rasterCache = null;
      this.dirtyOverlay = true;
    }
    const cam = s.camera;
    const view = `${cam.scale.toFixed(3)}|${Math.round(cam.x)}|${Math.round(cam.y)}`;
    if (view !== this.lastView) {
      this.lastView = view;
      this.dirtyOverlay = true;
    }
    if (this.dirtyOverlay) {
      this.dirtyOverlay = false;
      this.draw();
    }
    const perf = this.root.querySelector("#tePerf");
    if (perf) perf.textContent = `last plan rebuild ${s.markers.lastPlanMs.toFixed(1)} ms · zoom ${cam.scale.toFixed(1)} px/tile${this.model.undoLabel ? ` · undo: ${this.model.undoLabel}` : ""}`;
  };

  private draw(): void {
    const g = this.g;
    g.clear();
    this.labels.removeChildren().forEach((c) => c.destroy());
    const d = this.design();
    const scale = this.s.camera.scale;
    const px = 1 / scale;
    // Every design's town marked faintly, so baked ones are easy to find.
    for (const o of this.model.list()) if (o.cell !== this.cell) g.circle(o.centre[0], o.centre[1], 10 * px).stroke({ width: 2 * px, color: 0xe3c27a, alpha: 0.8 });
    if (this.cell < 0) return;
    const plan = this.plan();
    const L = this.layers;
    const c = d ?? (plan ? { centre: [plan.x, plan.y] as [number, number], cells: [this.cell], wards: [] as WardDesign[], roads: [], landmarks: [], wall: undefined, cell: this.cell } : null);
    if (!c) return;
    const [cx, cy] = c.centre;

    if (L.cells) this.drawCells(d, cx, cy, px);
    if (L.water) {
      const sub = this.host.subgrid;
      const R = 6;
      for (let sy = Math.floor((cy - R) * SUB); sy < (cy + R) * SUB; sy += 2) for (let sx = Math.floor((cx - R) * SUB); sx < (cx + R) * SUB; sx += 2) {
        if (sub.isWaterSub(sx, sy)) g.rect(sx / SUB, sy / SUB, 2 / SUB, 2 / SUB);
      }
      g.fill({ color: 0x3a7bd5, alpha: 0.45 });
    }
    if (L.fields) {
      const st = this.s.state;
      const seat = this.seatCounty();
      if (seat >= 0) {
        const fields = new Set(st.counties.filter((k) => k.worked).map((k) => k.id));
        this.fillCellTiles(cx, cy, (cell) => fields.has(st.geo.cellCounty[cell]!) && Math.hypot(st.world.cx[cell]! - cx, st.world.cy[cell]! - cy) < 14, 0x93b45e, 0.35);
      }
    }
    if (L.raster && plan) {
      if (!this.rasterCache || this.rasterCache.plan !== plan) this.rasterCache = { plan, raster: rasterizeTown(plan, (sx, sy) => this.host.subgrid.isWaterSub(sx, sy)) };
      const ras = this.rasterCache.raster;
      for (let q = 0; q < ras.cells.length; q++) {
        const v = ras.cells[q]!;
        if (v === -1) continue;
        g.rect((ras.x0 + (q % ras.w)) / SUB, (ras.y0 + Math.floor(q / ras.w)) / SUB, 1 / SUB, 1 / SUB).fill({ color: v === ROAD_CELL ? 0xc9a86a : 0x2a1f14, alpha: 0.75 });
      }
    }
    if (L.wards && plan) {
      // Generated patches: thin outlines; locked wards: coloured.
      for (const p of plan.patches) {
        if (p.locked !== undefined || p.poly.length < 6 || p.edge || p.ward === "farm") continue;
        g.poly(p.poly).stroke({ width: 1 * px, color: 0xffffff, alpha: 0.35 });
      }
    }
    if (L.wards && d) {
      d.wards.forEach((w, i) => {
        g.poly(w.poly).fill({ color: WARD_COLOR[w.kind], alpha: i === this.ward ? 0.45 : 0.22 }).stroke({ width: (i === this.ward ? 3 : 1.5) * px, color: i === this.mergeFirst ? 0xffffff : WARD_COLOR[w.kind], alpha: 0.95 });
        if (i === this.ward && this.tool === "wards") for (let k = 0; k < w.poly.length; k += 2) g.rect(w.poly[k]! - 4 * px, w.poly[k + 1]! - 4 * px, 8 * px, 8 * px).fill({ color: 0xffffff }).stroke({ width: px, color: 0x000000 });
      });
    }
    if (L.roads) {
      const roads = d?.roads.length ? d.roads.map((r) => ({ pts: r.pts, main: r.main, designed: true })) : (plan?.roads ?? []).map((r) => ({ pts: [...r.pts, r.out.x, r.out.y], main: !r.minor, designed: false }));
      for (const r of roads) {
        g.moveTo(r.pts[0]!, r.pts[1]!);
        for (let k = 2; k < r.pts.length; k += 2) g.lineTo(r.pts[k]!, r.pts[k + 1]!);
        g.stroke({ width: (r.main ? 3 : 1.5) * px, color: r.designed ? 0xffb347 : 0xffe2a8, alpha: r.designed ? 0.95 : 0.5 });
      }
    }
    if (L.wall && d?.wall) {
      const w = d.wall;
      g.poly(w.pts).stroke({ width: 3 * px, color: 0x4a5560, alpha: 0.95 });
      for (let k = 0; k < w.pts.length; k += 2) {
        const gate = w.gates.includes(k / 2);
        g.circle(w.pts[k]!, w.pts[k + 1]!, (gate ? 6 : 4) * px).fill({ color: gate ? 0xffb347 : 0xdddddd }).stroke({ width: px, color: 0x000000 });
      }
    }
    if (this.drawing.length >= 2) {
      const pts = [...this.drawing];
      if (this.tool !== "split") pts.push(this.hover.x, this.hover.y);
      g.moveTo(pts[0]!, pts[1]!);
      for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k]!, pts[k + 1]!);
      g.stroke({ width: 2 * px, color: this.tool === "split" ? 0xff5050 : 0xffffff, alpha: 0.9 });
      for (let k = 0; k < this.drawing.length; k += 2) g.circle(this.drawing[k]!, this.drawing[k + 1]!, 3 * px).fill({ color: 0xffffff });
    }
    if (L.marks && d) {
      const style = new TextStyle({ fontSize: 13, fill: 0xffffff, stroke: { color: 0x000000, width: 3 } });
      d.landmarks.forEach((l, i) => {
        g.circle(l.x, l.y, 6 * px).fill({ color: i === this.landmark ? 0xffb347 : 0xe3c27a }).stroke({ width: px, color: 0x000000 });
        const t = new Text({ text: l.label ? `${l.kind}: ${l.label}` : l.kind, style, resolution: 2 });
        t.scale.set(px);
        t.position.set(l.x + 8 * px, l.y - 8 * px);
        this.labels.addChild(t);
      });
    }
    // The centre.
    g.moveTo(cx - 8 * px, cy).lineTo(cx + 8 * px, cy).moveTo(cx, cy - 8 * px).lineTo(cx, cy + 8 * px).stroke({ width: 2 * px, color: d?.locks?.centre ? 0xff5050 : 0xffffff });
  }

  /** Fill the tiles of world cells that pass `want`, around a point. */
  private fillCellTiles(cx: number, cy: number, want: (cell: number) => boolean, color: number, alpha: number): void {
    const w = this.s.state.world;
    const R = 16;
    const tiles = this.host.tiles.cell;
    for (let ty = Math.max(0, Math.floor(cy - R)); ty < Math.min(w.height, cy + R); ty++) {
      for (let tx = Math.max(0, Math.floor(cx - R)); tx < Math.min(w.width, cx + R); tx++) if (want(tiles[ty * w.width + tx]!)) this.g.rect(tx, ty, 1, 1);
    }
    this.g.fill({ color, alpha });
  }

  private drawCells(d: TownDesign | undefined, cx: number, cy: number, px: number): void {
    const g = this.g;
    const w = this.s.state.world;
    const tiles = this.host.tiles.cell;
    const R = 16;
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(w.width - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(w.height - 1, Math.ceil(cy + R));
    // Cell borders (tile edges between two cells).
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const c = tiles[ty * w.width + tx]!;
      if (tx < x1 && tiles[ty * w.width + tx + 1] !== c) g.moveTo(tx + 1, ty).lineTo(tx + 1, ty + 1);
      if (ty < y1 && tiles[(ty + 1) * w.width + tx] !== c) g.moveTo(tx, ty + 1).lineTo(tx + 1, ty + 1);
    }
    g.stroke({ width: 1.5 * px, color: 0x000000, alpha: 0.45 });
    const cells = new Set(d?.cells ?? [this.cell]);
    const bad = new Set<number>();
    if (d) for (const c of d.cells) if (c !== d.cell && this.cellWhy({ ...d, cells: d.cells.filter((x) => x !== c) }, c)) bad.add(c);
    this.fillCellTiles(cx, cy, (c) => cells.has(c) && !bad.has(c), 0x3a7bd5, 0.18);
    if (bad.size) this.fillCellTiles(cx, cy, (c) => bad.has(c), 0xff3030, 0.35);
    if (this.tool === "cells" && this.hover.cell >= 0 && d && !cells.has(this.hover.cell)) {
      const ok = !this.cellWhy(d, this.hover.cell);
      this.fillCellTiles(cx, cy, (c) => c === this.hover.cell, ok ? 0x7cd36a : 0xff3030, 0.3);
    }
  }
}

function pointIn(poly: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i]!, yi = poly[i + 1]!, xj = poly[j]!, yj = poly[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Index of the edge (closed ring, or open polyline) within `r` of a point, or −1. */
function nearestEdge(pts: number[], x: number, y: number, r: number, closed = true): number {
  const n = pts.length / 2;
  let best = -1, bd = r;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n;
    const ax = pts[i * 2]!, ay = pts[i * 2 + 1]!, bx = pts[j * 2]!, by = pts[j * 2 + 1]!;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const dd = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (dd < bd) [best, bd] = [i, dd];
  }
  return best;
}
