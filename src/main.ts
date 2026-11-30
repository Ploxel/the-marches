// Bootstrap (Phase 01.35): loads the fixed Avantrere world, bakes its terrain
// and territory textures, and runs the day-based sim. Left-click a county to
// inspect or settle it, left-click an army to select it, right-click to
// march; drag or WASD to pan, wheel to zoom.
import "@fontsource/marcellus-sc/400.css";
import { Application, Container, Sprite, Texture } from "pixi.js";
import { createGame, spawnBlocker } from "./sim/game/createGame";
import { applyCommands, step } from "./sim/game/step";
import { armiesOf, findPath, maxArmies } from "./sim/game/armies";
import { canEnter } from "./sim/game/diplomacy";
import { topLiege } from "./sim/game/territory";
import { SPEED_DAYS_PER_SECOND } from "./sim/game/calendar";
import type { GameState, HoldingKind } from "./sim/game/types";
import { HOLDING_MIN_SPACING, holdingBlocker } from "./sim/game/actions";
import { HOUSE_COST, HOUSE_RADIUS, HOUSE_SPACING, MAX_ROW, houseAnchors, houseSpotBlocker } from "./sim/game/houses";
import type { World, WorldTiles } from "./sim/world/world";
import { loadWorld } from "./render/loadWorld";
import { bakeTerrain } from "./render/terrainTexture";
import { TerritoryOverlay } from "./render/territoryOverlay";
import { RealmLabels } from "./render/labels";
import { Markers } from "./render/markers";
import { Camera } from "./render/camera";
import { ArmyLayer } from "./render/armyLayer";
import { BorderLayer, extractEdges } from "./render/borders";
import { MapDecor } from "./render/mapDecor";
import { closePanel, initPanels, openBattle, openCounty, openDiplomacy, openMenAtArms, openRaise, openWar, renderPanels } from "./ui/panels";
import { initHud, renderBattleReport, renderHover, renderHud, resetHud, setSpeedDisplay, showToast } from "./ui/hud";

const WORLD_URL = "/world/avantrere";
const DRAG_THRESHOLD_PX = 6;

interface Session {
  state: GameState;
  world: Container;
  overlay: TerritoryOverlay;
  overlayTex: Texture;
  labels: RealmLabels;
  markers: Markers;
  camera: Camera;
  armies: ArmyLayer;
  borders: BorderLayer;
  decor: MapDecor;
  territory: Sprite;
}

async function bootstrap(): Promise<void> {
  const loading = document.getElementById("loading");
  const [{ world, tiles }] = await Promise.all([
    loadWorld(WORLD_URL),
    document.fonts.load("64px 'Marcellus SC'").catch(() => undefined),
  ]);
  const app = new Application();
  await app.init({ background: 0x2c3e4d, resizeTo: window, antialias: true });
  document.querySelector("#app")!.appendChild(app.canvas);
  const terrainTex = Texture.from(bakeTerrain(world, tiles));
  terrainTex.source.scaleMode = "nearest"; // crisp pixel terrain when zoomed in
  loading?.remove();

  let speed = 2; // Paradox speed level 0 (paused) .. 5
  let session: Session;

  function newSession(seed: number, w: World, t: WorldTiles): Session {
    if (session) {
      app.stage.removeChild(session.world);
      session.world.destroy({ children: true });
    }
    const state = createGame(w, { seed });
    const container = new Container();
    const terrain = new Sprite(terrainTex);
    const overlay = new TerritoryOverlay(state, t);
    const overlayTex = Texture.from(overlay.canvas);
    overlayTex.source.scaleMode = "linear";
    const territory = new Sprite(overlayTex);
    const labels = new RealmLabels(state);
    const markers = new Markers(state, t);
    const armies = new ArmyLayer(state);
    const borders = new BorderLayer(state, extractEdges(overlay.tileCounty, w.width, w.height));
    const decor = new MapDecor(w, t);
    container.addChild(terrain, decor.under, territory, borders.container, decor.over, markers.settlements, labels.container, armies.paths, armies.container, armies.battles, markers.feedback);
    app.stage.addChild(container);
    const camera = new Camera(container, w.width, w.height);
    camera.fit();
    labels.relayout();
    resetHud();
    return { state, world: container, overlay, overlayTex, labels, markers, camera, armies, borders, decor, territory };
  }

  session = newSession(Math.floor(Math.random() * 1e6), world, tiles);
  if (import.meta.env.DEV) (window as unknown as { marches: () => Session }).marches = () => session;

  let pendingSelectRaise = false;
  let hoverCounty = -1;
  let placing: { county: number; kind: HoldingKind } | null = null;
  let placingWhy: string | null = null;
  /** House-building mode (v0.2): click places one house, a left-drag lays out a row. */
  let housing: { county: number } | null = null;
  initPanels(
    (cmd) => {
      session.state.commands.push(cmd);
      if (cmd.kind === "raise") pendingSelectRaise = true;
    },
    (county, kind) => {
      placing = { county, kind };
      closePanel();
      showToast(`Click where the new ${kind} should stand. Right-click or Esc to cancel.`);
    },
    (county) => {
      cancelPlacing();
      housing = { county };
      closePanel();
      showToast("Click to place a house, drag to lay out a street. Right-click or Esc when done.");
    },
  );

  initHud({
    onSpeed: (s) => (speed = s),
    onRaise: () => openRaiseNear(-1),
    onMenAtArms: () => openMenAtArms(),
    onDiplomacy: () => openDiplomacy(),
    onOpenWar: (war) => openWar(war),
    onAssault: () => {
      const sel = session.armies.selected;
      if (sel) session.state.commands.push({ kind: "assault", army: sel });
    },
    onMerge: () => {
      // Merge every selected army (or every army sharing the primary's county) into the primary;
      // selected armies elsewhere march to join it first.
      const s = session.state;
      const army = s.armies.find((a) => a.id === session.armies.selected);
      if (!army) return;
      const sel = session.armies.selection.slice(1).map((id) => s.armies.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => !!a);
      const pool = sel.length ? sel : s.armies.filter((o) => o !== army && o.owner === army.owner && o.county === army.county);
      let marching = 0;
      for (const o of pool) {
        if (o.battle || o.state === "routed") continue;
        if (o.county === army.county) s.commands.push({ kind: "merge", army: o.id, into: army.id });
        else {
          s.commands.push({ kind: "move", army: o.id, county: army.county });
          marching++;
        }
      }
      session.armies.selected = army.id;
      if (marching) showToast(`${marching} army(ies) marching to join — merge again when they arrive.`);
    },
    onSplit: () => {
      const sel = session.armies.selected;
      if (sel) session.state.commands.push({ kind: "split", army: sel });
    },
    onBattle: () => {
      const army = session.state.armies.find((a) => a.id === session.armies.selected);
      if (army?.battle) openBattle(army.battle);
    },
    onAssignCommander: (army, character) => session.state.commands.push({ kind: "assignCommander", army, character }),
    onDisband: () => {
      const sel = session.armies.selected;
      if (sel) session.state.commands.push({ kind: "disband", army: sel });
    },
    onRestart: () => {
      closePanel();
      session = newSession(Math.floor(Math.random() * 1e6), world, tiles);
    },
  });

  // ---------- input ----------
  const canvas = app.canvas;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    session.camera.wheel(e);
  }, { passive: false });
  window.addEventListener("resize", () => session.camera.onResize());

  let lastSpeed = 2;
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const s = session.state;
    if (e.key === "Escape") {
      if (placing || housing) cancelPlacing();
      closePanel();
      session.armies.selected = 0;
    }
    if (e.key === " ") {
      e.preventDefault();
      if (speed > 0) lastSpeed = speed;
      speed = speed > 0 ? 0 : lastSpeed;
      setSpeedDisplay(speed);
    }
    if (["1", "2", "3", "4", "5"].includes(e.key)) {
      speed = Number(e.key);
      setSpeedDisplay(speed);
    }
    if (e.key === "+" || e.key === "-") {
      speed = Math.min(5, Math.max(1, (speed || lastSpeed) + (e.key === "+" ? 1 : -1)));
      setSpeedDisplay(speed);
    }
    if (e.key === "r") openRaiseNear(hoverCounty);
    if (e.key === "Delete" || e.key === "x") {
      const sel = session.armies.selected;
      if (sel) s.commands.push({ kind: "disband", army: sel });
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const mine = armiesOf(s, s.playerId);
      if (mine.length) {
        const k = mine.findIndex((a) => a.id === session.armies.selected);
        const next = mine[(k + 1) % mine.length]!;
        session.armies.selected = next.id;
        const p = session.armies.position(next);
        session.camera.centerOn(p.x, p.y);
      }
    }
    if (e.key === "c") {
      const cap = s.realms[s.playerId]!.capital;
      if (cap >= 0) {
        const p = session.armies.seatOf(cap);
        session.camera.centerOn(p.x, p.y, Math.max(session.camera.scale, 3));
      }
    }
  });

  function countyAt(sx: number, sy: number): number {
    const { x, y } = session.camera.screenToTile(sx, sy);
    const W = world.width;
    if (x < 0 || y < 0 || x >= W || y >= world.height) return -1;
    return session.overlay.tileCounty[Math.floor(y) * W + Math.floor(x)]!;
  }

  /** Open the raise dialog rallying at the own county nearest `county` (D-46). */
  function openRaiseNear(county: number): void {
    const s = session.state;
    const p = s.realms[s.playerId]!;
    if (s.phase !== "play") return;
    if (armiesOf(s, p.id).length >= maxArmies(p)) {
      showToast(`Army limit reached (${maxArmies(p)}) — more counties allow more armies.`);
      return;
    }
    let rally = p.capital;
    if (county >= 0) {
      let best = Infinity;
      const g = s.geo.counties[county]!;
      for (let c = 0; c < s.countyOwner.length; c++) {
        if (s.countyOwner[c] !== p.id) continue;
        const o = s.geo.counties[c]!;
        const d = Math.hypot(o.x - g.x, o.y - g.y);
        if (d < best) {
          best = d;
          rally = c;
        }
      }
    }
    if (rally >= 0) openRaise(rally);
  }

  // Input, RTS-style: left-drag = box select, left-click = select / inspect,
  // right-click = march the selection, right- or middle-drag (or WASD) = pan.
  type Drag = { button: number; sx: number; sy: number; lastX: number; lastY: number; moved: boolean; shift: boolean };
  let drag: Drag | null = null;
  const selBox = document.getElementById("selBox")!;

  /** Map px → screen px. */
  const toScreen = (x: number, y: number) => ({ x: session.camera.x + x * session.camera.scale, y: session.camera.y + y * session.camera.scale });

  function cellAt(sx: number, sy: number): number {
    const { x, y } = session.camera.screenToTile(sx, sy);
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return -1;
    return tiles.cell[Math.floor(y) * world.width + Math.floor(x)]!;
  }

  type Spot = { x: number; y: number; rot: number; ok: boolean };
  /** The county houses go into: the player's county under the cursor, else the one chosen. */
  function houseCounty(sx: number, sy: number): number {
    const c = countyAt(sx, sy);
    const s = session.state;
    return c >= 0 && s.countyOwner[c] === s.playerId ? c : housing!.county;
  }
  /** Planned houses for a click (one) or a drag (a row along the drag), checked like the sim will. */
  function planHouses(county: number, ax: number, ay: number, bx: number, by: number, row: boolean): Spot[] {
    const s = session.state;
    const p = s.realms[s.playerId]!;
    const a = session.camera.screenToTile(ax, ay);
    const b = session.camera.screenToTile(bx, by);
    const out: Spot[] = [];
    const accepted: { x: number; y: number; rot: number; daysLeft: number }[] = [];
    let budget = Math.floor(p.gold / HOUSE_COST);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!row || len < HOUSE_SPACING) {
      // A lone house faces the nearest settlement.
      const anchor = houseAnchors(s, s.counties[county]!).reduce((m, o) => (Math.hypot(o.x - b.x, o.y - b.y) < Math.hypot(m.x - b.x, m.y - b.y) ? o : m));
      const rot = Math.atan2(anchor.y - b.y, anchor.x - b.x) + Math.PI / 2;
      return [{ x: b.x, y: b.y, rot, ok: budget > 0 && !houseSpotBlocker(s, p, county, b.x, b.y) }];
    }
    const rot = Math.atan2(b.y - a.y, b.x - a.x);
    const stepLen = HOUSE_SPACING * 1.4;
    const n = Math.min(MAX_ROW, Math.floor(len / stepLen) + 1);
    for (let k = 0; k < n; k++) {
      const x = a.x + Math.cos(rot) * stepLen * k;
      const y = a.y + Math.sin(rot) * stepLen * k;
      const ok = budget > 0 && !houseSpotBlocker(s, p, county, x, y, accepted);
      if (ok) {
        accepted.push({ x, y, rot, daysLeft: 1 });
        budget--;
      }
      out.push({ x, y, rot, ok });
    }
    return out;
  }
  function showHouseGhosts(spots: Spot[], county: number): void {
    const s = session.state;
    const rings = houseAnchors(s, s.counties[county]!).map((o) => ({ ...o, r: HOUSE_RADIUS }));
    session.markers.houseGhosts(spots, rings, session.camera.scale);
  }

  canvas.addEventListener("pointerdown", (e) => {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointer */
    }
    drag = { button: e.button, sx: e.clientX, sy: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, shift: e.shiftKey };
  });

  canvas.addEventListener("pointermove", (e) => {
    const s = session.state;
    hoverCounty = countyAt(e.clientX, e.clientY);
    const owner = hoverCounty >= 0 ? s.countyOwner[hoverCounty]! : 0;
    session.overlay.setHovered(owner ? topLiege(s, owner) : 0);
    renderHover(s, hoverCounty);
    if (placing) {
      const cell = cellAt(e.clientX, e.clientY);
      const p = s.realms[s.playerId]!;
      const why = cell >= 0 ? holdingBlocker(s, p, placing.county, cell) : "Pick a spot on the map.";
      placingWhy = why;
      if (cell >= 0) session.markers.ghost(world.cx[cell]!, world.cy[cell]!, !why, HOLDING_MIN_SPACING, session.camera.scale);
    }
    if (housing && !(drag && drag.button !== 0 && drag.moved)) {
      const county = houseCounty(drag ? drag.sx : e.clientX, drag ? drag.sy : e.clientY);
      const row = !!drag && drag.button === 0 && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > DRAG_THRESHOLD_PX;
      showHouseGhosts(planHouses(county, drag?.sx ?? e.clientX, drag?.sy ?? e.clientY, e.clientX, e.clientY, row), county);
    }
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > DRAG_THRESHOLD_PX) drag.moved = true;
    if (!drag.moved) return;
    if (housing && drag.button === 0) return; // laying out a row, not panning
    if (drag.button === 0 && !placing) {
      selBox.classList.remove("hidden");
      selBox.style.left = `${Math.min(drag.sx, e.clientX)}px`;
      selBox.style.top = `${Math.min(drag.sy, e.clientY)}px`;
      selBox.style.width = `${Math.abs(e.clientX - drag.sx)}px`;
      selBox.style.height = `${Math.abs(e.clientY - drag.sy)}px`;
    } else {
      session.camera.panBy(e.clientX - drag.lastX, e.clientY - drag.lastY);
    }
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
  });

  canvas.addEventListener("pointerup", (e) => {
    const d = drag;
    drag = null;
    selBox.classList.add("hidden");
    if (!d) return;
    const s = session.state;
    if (housing && d.button === 0) {
      const county = houseCounty(d.sx, d.sy);
      const spots = planHouses(county, d.sx, d.sy, e.clientX, e.clientY, d.moved).filter((p) => p.ok);
      if (spots.length) {
        s.commands.push({ kind: "buildHouses", county, spots: spots.map(({ x, y, rot }) => ({ x, y, rot })) });
        showToast(`${spots.length} house${spots.length > 1 ? "s" : ""} laid out (${spots.length * HOUSE_COST} gold).`);
      } else {
        const p = s.realms[s.playerId]!;
        const { x, y } = session.camera.screenToTile(e.clientX, e.clientY);
        showToast(p.gold < HOUSE_COST ? "Not enough gold." : houseSpotBlocker(s, p, county, x, y) ?? "No room for a house there.");
      }
      return;
    }
    if (d.moved) {
      if (d.button === 0 && !placing) {
        const ids = session.armies.inScreenRect(s.playerId, d.sx, d.sy, e.clientX, e.clientY, toScreen);
        session.armies.selection = d.shift ? [...new Set([...session.armies.selection, ...ids])] : ids;
        if (ids.length > 1) showToast(`${ids.length} armies selected — right-click to march, Merge to join them.`);
      }
      return;
    }
    const county = countyAt(e.clientX, e.clientY);
    if (d.button === 2) {
      if (placing || housing) cancelPlacing();
      else if (county >= 0) orderSelected(county);
      return;
    }
    if (d.button !== 0) return;
    if (placing) {
      const cell = cellAt(e.clientX, e.clientY);
      if (cell >= 0 && !placingWhy) {
        s.commands.push({ kind: "foundHolding", county: placing.county, cell, holding: placing.kind });
        showToast("Builders are on their way.");
        cancelPlacing();
      } else showToast(placingWhy ?? "Pick a spot inside the county.");
      return;
    }
    const { x, y } = session.camera.screenToTile(e.clientX, e.clientY);
    const battle = session.armies.pickBattle(x, y, session.camera.scale);
    if (battle) {
      openBattle(battle);
      return;
    }
    const picked = session.armies.pick(x, y, session.camera.scale);
    const pickedArmy = s.armies.find((a) => a.id === picked);
    if (pickedArmy && pickedArmy.owner === s.playerId) {
      if (d.shift) {
        const sel = session.armies.selection;
        session.armies.selection = sel.includes(picked) ? sel.filter((id) => id !== picked) : [...sel, picked];
      } else session.armies.selected = picked;
      return;
    }
    if (session.armies.selection.length) {
      session.armies.selection = []; // click away deselects (Paradox habit)
      return;
    }
    click(county);
  });

  function cancelPlacing(): void {
    placing = null;
    placingWhy = null;
    housing = null;
    session.markers.clearGhost();
  }

  function orderSelected(county: number): void {
    const s = session.state;
    const armies = session.armies.selection.map((id) => s.armies.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => !!a);
    if (!armies.length) {
      showToast("Select your armies first (click, Tab, or drag a box).");
      return;
    }
    let sent = 0;
    let blocked = 0;
    for (const army of armies) {
      if (army.state === "routed" || army.battle) continue;
      if (army.county !== county && !findPath(s, army.county, county, army.owner)) {
        blocked++;
        continue;
      }
      s.commands.push({ kind: "move", army: army.id, county });
      sent++;
    }
    if (blocked && !sent) {
      const owner = s.realms[s.countyOwner[county]!];
      showToast(owner && !canEnter(s, s.playerId, county)
        ? `No military access to ${owner.name} — declare war (Diplomacy) or ally with them first.`
        : "No road there: neutral realms block the way.");
    } else if (!sent) showToast("Those armies are fighting or fleeing and won't take orders.");
    else session.markers.pulse(county, true, performance.now(), session.camera.scale);
  }

  function click(county: number): void {
    const s = session.state;
    if (county < 0) {
      closePanel();
      return;
    }
    if (s.phase === "spawn") {
      const why = spawnBlocker(s, county);
      if (why) {
        session.markers.pulse(county, false, performance.now(), session.camera.scale);
        showToast(why);
        return;
      }
      s.commands.push({ kind: "spawn", county });
      return;
    }
    if (s.phase === "play") openCounty(county);
  }

  // ---------- loop ----------
  let acc = 0;
  let frame = 0;
  let hudAcc = 0;
  let lastZoomKey = NaN;
  app.ticker.add((ticker) => {
    const { state, overlay, overlayTex, labels, markers, camera } = session;
    const dt = Math.min(ticker.deltaMS, 250);
    camera.update(dt / 1000);
    if (state.commands.length) applyCommands(state);
    acc += (dt / 1000) * SPEED_DAYS_PER_SECOND[speed]!;
    let days = 0;
    while (acc >= 1 && days++ < 8) {
      acc -= 1;
      if (state.phase !== "over") step(state);
    }
    acc = Math.min(acc, 2);
    if (pendingSelectRaise && state.commands.length === 0) {
      pendingSelectRaise = false;
      const mine = armiesOf(state, state.playerId);
      const newest = mine[mine.length - 1];
      if (newest) session.armies.selected = newest.id;
    }
    session.armies.update(camera.scale, dt / 1000);
    if (overlay.update()) overlayTex.source.update();
    frame++;
    // Redraw zoom-dependent layers as soon as the zoom bucket changes.
    const zoomKey = Math.round(Math.log2(camera.scale) * 4);
    const zoomed = zoomKey !== lastZoomKey;
    lastZoomKey = zoomKey;
    if (zoomed || frame % 5 === 0) session.borders.update(camera.scale);
    session.decor.update(camera.scale);
    // Realm colour steps back when zoomed in so the land and towns show (borders stay).
    session.territory.alpha = camera.scale <= 2.5 ? 1 : Math.max(0.28, 1 - (camera.scale - 2.5) / 9);
    const tl = camera.screenToTile(0, 0);
    const br = camera.screenToTile(window.innerWidth, window.innerHeight);
    const view = { x0: tl.x, y0: tl.y, x1: br.x, y1: br.y };
    if (zoomed) markers.redrawSettlements(camera.scale, view);
    if (frame % 15 === 0) {
      labels.relayout();
      markers.redrawSettlements(camera.scale, view);
    }
    labels.refresh(camera.scale);
    markers.scaleNames(camera.scale);
    markers.animate(performance.now(), camera.scale);
    markers.tick(performance.now());
    hudAcc += dt;
    if (hudAcc > 150) {
      hudAcc = 0;
      renderHud(state, session.armies.selected);
      renderBattleReport(state);
      renderPanels(state);
    }
    canvas.style.cursor = state.phase === "spawn" || housing ? "crosshair" : "default";
    if (housing && state.countyOwner[housing.county] !== state.playerId) cancelPlacing();
  });
}

bootstrap();
