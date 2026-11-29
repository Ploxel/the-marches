// Bootstrap (Phase 01.35): loads the fixed Avantrere world, bakes its terrain
// and territory textures, and runs the day-based sim. Left-click a county to
// inspect or settle it, left-click an army to select it, right-click to
// march; drag or WASD to pan, wheel to zoom.
import "@fontsource/marcellus-sc/400.css";
import { Application, Container, Sprite, Texture } from "pixi.js";
import { createGame, spawnBlocker } from "./sim/game/createGame";
import { applyCommands, step } from "./sim/game/step";
import { armiesOf, maxArmies } from "./sim/game/armies";
import { SPEED_DAYS_PER_SECOND } from "./sim/game/calendar";
import type { GameState } from "./sim/game/types";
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
import { closePanel, initPanels, openBattle, openCounty, openMenAtArms, openRaise, renderPanels } from "./ui/panels";
import { initHud, renderHover, renderHud, resetHud, setSpeedDisplay, showToast } from "./ui/hud";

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
  initPanels((cmd) => {
    session.state.commands.push(cmd);
    if (cmd.kind === "raise") pendingSelectRaise = true;
  });

  initHud({
    onSpeed: (s) => (speed = s),
    onRaise: () => openRaiseNear(-1),
    onMenAtArms: () => openMenAtArms(),
    onAssault: () => {
      const sel = session.armies.selected;
      if (sel) session.state.commands.push({ kind: "assault", army: sel });
    },
    onMerge: () => {
      const s = session.state;
      const army = s.armies.find((a) => a.id === session.armies.selected);
      const other = army && s.armies.find((o) => o !== army && o.owner === army.owner && o.county === army.county && !o.battle && o.state !== "routed");
      if (army && other) s.commands.push({ kind: "merge", army: other.id, into: army.id });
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

  type Drag = { button: number; sx: number; sy: number; lastX: number; lastY: number; moved: boolean };
  let drag: Drag | null = null;

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { button: e.button, sx: e.clientX, sy: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
  });

  canvas.addEventListener("pointermove", (e) => {
    const s = session.state;
    hoverCounty = countyAt(e.clientX, e.clientY);
    const owner = hoverCounty >= 0 ? s.countyOwner[hoverCounty]! : 0;
    session.overlay.setHovered(owner);
    renderHover(s, hoverCounty);
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > DRAG_THRESHOLD_PX) drag.moved = true;
    if (!drag.moved) return;
    session.camera.panBy(e.clientX - drag.lastX, e.clientY - drag.lastY);
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
  });

  canvas.addEventListener("pointerup", (e) => {
    const d = drag;
    drag = null;
    if (!d || d.moved) return;
    const county = countyAt(e.clientX, e.clientY);
    if (d.button === 2) {
      if (county >= 0) orderSelected(county);
      return;
    }
    if (d.button !== 0) return;
    const { x, y } = session.camera.screenToTile(e.clientX, e.clientY);
    const battle = session.armies.pickBattle(x, y, session.camera.scale);
    if (battle) {
      openBattle(battle);
      return;
    }
    const picked = session.armies.pick(x, y, session.camera.scale);
    const pickedArmy = session.state.armies.find((a) => a.id === picked);
    if (pickedArmy && pickedArmy.owner === session.state.playerId) {
      session.armies.selected = picked;
      return;
    }
    if (session.armies.selected) {
      session.armies.selected = 0; // click away deselects (Paradox habit)
      return;
    }
    click(county);
  });

  function orderSelected(county: number): void {
    const s = session.state;
    const army = s.armies.find((a) => a.id === session.armies.selected);
    if (!army) {
      showToast("Select one of your armies first (click it, or Tab).");
      return;
    }
    if (army.state === "routed") {
      showToast("That army is fleeing and won't take orders.");
      return;
    }
    s.commands.push({ kind: "move", army: army.id, county });
    session.markers.pulse(county, true, performance.now(), session.camera.scale);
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
      renderPanels(state);
    }
    canvas.style.cursor = state.phase === "spawn" ? "crosshair" : "default";
  });
}

bootstrap();
