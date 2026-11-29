// Bootstrap for the Crownage-style sandbox (Phase 1.1): one terrain texture,
// one territory texture, labels and markers in a camera-driven world
// container, DOM HUD on top, fixed 100 ms sim ticks.
import "@fontsource/marcellus-sc/400.css";
import { Application, Container, Sprite, Texture } from "pixi.js";
import { createGame, spawnBlocker } from "./sim/game/createGame";
import { sharesBorder } from "./sim/game/conquest";
import { settleBlocker } from "./sim/game/economy";
import { step } from "./sim/game/step";
import { isLand } from "./sim/map/generateMap";
import { TICKS_PER_SECOND, type GameState } from "./sim/game/types";
import { bakeTerrain } from "./render/terrainTexture";
import { TerritoryOverlay } from "./render/territoryOverlay";
import { RealmLabels } from "./render/labels";
import { Markers } from "./render/markers";
import { Camera } from "./render/camera";
import { initHud, renderHover, renderHud, resetHud, setRatioDisplay, setSpeedDisplay, showToast } from "./ui/hud";

const STEP_MS = 1000 / TICKS_PER_SECOND;
const DRAG_THRESHOLD_PX = 6;

interface Session {
  state: GameState;
  world: Container;
  overlay: TerritoryOverlay;
  overlayTex: Texture;
  labels: RealmLabels;
  markers: Markers;
  camera: Camera;
}

async function bootstrap(): Promise<void> {
  await document.fonts.load("64px 'Marcellus SC'").catch(() => undefined);
  const app = new Application();
  await app.init({ background: 0x2c3e4d, resizeTo: window, antialias: true });
  document.querySelector("#app")!.appendChild(app.canvas);

  let speed = 1;
  let ratio = 0.25;
  let settleMode = false;
  let session: Session;

  function newSession(seed: number): Session {
    if (session) {
      app.stage.removeChild(session.world);
      session.world.destroy({ children: true });
    }
    const state = createGame({ seed });
    const world = new Container();
    const terrainTex = Texture.from(bakeTerrain(state.map));
    terrainTex.source.scaleMode = "nearest";
    const terrain = new Sprite(terrainTex);
    const overlay = new TerritoryOverlay(state);
    const overlayTex = Texture.from(overlay.canvas);
    overlayTex.source.scaleMode = "nearest";
    const territory = new Sprite(overlayTex);
    territory.width = state.map.width;
    territory.height = state.map.height;
    const labels = new RealmLabels(state);
    const markers = new Markers(state);
    world.addChild(terrain, territory, markers.settlements, labels.container, markers.feedback);
    app.stage.addChild(world);
    const camera = new Camera(world, state.map.width, state.map.height);
    camera.fit();
    labels.relayout();
    markers.redrawSettlements();
    resetHud();
    return { state, world, overlay, overlayTex, labels, markers, camera };
  }

  session = newSession(Math.floor(Math.random() * 1e6));
  if (import.meta.env.DEV) (window as unknown as { marches: () => Session }).marches = () => session;

  initHud({
    onSpeed: (s) => (speed = s),
    onRatio: (r) => (ratio = r),
    onSettleToggle: () => {
      settleMode = !settleMode;
      if (settleMode) showToast("Click your own land to found a settlement. Esc to cancel.");
    },
    onRestart: () => {
      settleMode = false;
      session = newSession(Math.floor(Math.random() * 1e6));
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
  let lastSpeed = 1;
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "Escape") settleMode = false;
    if (e.key === " ") {
      e.preventDefault();
      if (speed > 0) lastSpeed = speed;
      speed = speed > 0 ? 0 : lastSpeed;
      setSpeedDisplay(speed);
    }
    if (["1", "2", "3"].includes(e.key)) {
      speed = [1, 2, 4][Number(e.key) - 1]!;
      setSpeedDisplay(speed);
    }
    if (e.key === "t" || e.key === "y") {
      ratio = Math.min(1, Math.max(0.05, Math.round((ratio + (e.key === "y" ? 0.1 : -0.1)) * 20) / 20));
      setRatioDisplay(ratio);
    }
    if (e.key === "c" && session.state.realms[session.state.playerId]!.alive) {
      const cap = session.state.realms[session.state.playerId]!.settlements[0];
      if (cap !== undefined) session.camera.centerOn((cap % session.state.map.width) + 0.5, Math.floor(cap / session.state.map.width) + 0.5);
    }
  });

  function tileAt(sx: number, sy: number): number {
    const { x, y } = session.camera.screenToTile(sx, sy);
    const { width, height } = session.state.map;
    if (x < 0 || y < 0 || x >= width || y >= height) return -1;
    return Math.floor(y) * width + Math.floor(x);
  }

  type Drag = { button: number; sx: number; sy: number; lastX: number; lastY: number; moved: boolean; attack: boolean; tile: number };
  let drag: Drag | null = null;

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    const tile = tileAt(e.clientX, e.clientY);
    const s = session.state;
    const attack = e.button === 0 && s.phase === "play" && tile >= 0 && s.owner[tile] === s.playerId && !settleMode;
    drag = { button: e.button, sx: e.clientX, sy: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, attack, tile };
  });

  canvas.addEventListener("pointermove", (e) => {
    const s = session.state;
    const hover = tileAt(e.clientX, e.clientY);
    const hoverOwner = hover >= 0 ? s.owner[hover]! : 0;
    session.overlay.setHovered(hoverOwner);
    renderHover(s, hoverOwner);
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > DRAG_THRESHOLD_PX) drag.moved = true;
    if (!drag.moved) return;
    if (drag.attack) {
      const from = session.camera.screenToTile(drag.sx, drag.sy);
      const to = session.camera.screenToTile(e.clientX, e.clientY);
      session.markers.arrow(from.x, from.y, to.x, to.y);
    } else {
      session.camera.panBy(e.clientX - drag.lastX, e.clientY - drag.lastY);
    }
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
  });

  canvas.addEventListener("pointerup", (e) => {
    const d = drag;
    drag = null;
    if (!d) return;
    const tile = tileAt(e.clientX, e.clientY);
    if (d.attack && d.moved) {
      session.markers.clearFeedback();
      if (tile >= 0) directedAttack(tile);
      return;
    }
    if (!d.moved && d.button === 0 && tile >= 0) click(tile);
  });

  function attackOwner(tile: number, focus: number): void {
    const s = session.state;
    let target = s.owner[tile]!;
    // Aiming at a realm we don't touch yet: march through open land toward it.
    if (target !== 0 && !sharesBorder(s, s.playerId, target) && sharesBorder(s, s.playerId, 0)) {
      target = 0;
      focus = tile;
    }
    const name = target ? s.realms[target]!.name : "open land";
    if (!sharesBorder(s, s.playerId, target)) {
      session.markers.pulse(tile, false, performance.now());
      showToast(`You don't border ${name} yet.`);
      return;
    }
    if (Math.floor(s.realms[s.playerId]!.troops * ratio) < 1) {
      session.markers.pulse(tile, false, performance.now());
      showToast("No troops to send — wait for your population to grow.");
      return;
    }
    s.commands.push({ kind: "attack", target, tile, ratio, focus });
    session.markers.pulse(tile, true, performance.now());
  }

  function directedAttack(tile: number): void {
    const s = session.state;
    if (!isLand(s.map.terrain[tile]!) || s.owner[tile] === s.playerId) return;
    attackOwner(tile, tile);
  }

  function click(tile: number): void {
    const s = session.state;
    if (s.phase === "spawn") {
      const why = spawnBlocker(s, tile);
      if (why) {
        session.markers.pulse(tile, false, performance.now());
        showToast(why);
        return;
      }
      s.commands.push({ kind: "spawn", tile });
      return;
    }
    if (s.phase !== "play") return;
    if (settleMode) {
      const why = settleBlocker(s, s.realms[s.playerId]!, tile);
      if (why) {
        showToast(why);
        session.markers.pulse(tile, false, performance.now());
        return;
      }
      s.commands.push({ kind: "settle", tile });
      settleMode = false;
      return;
    }
    if (!isLand(s.map.terrain[tile]!)) {
      showToast("Fleets aren't in this build — attack across land.");
      return;
    }
    if (s.owner[tile] === s.playerId) return;
    attackOwner(tile, -1);
  }

  // ---------- loop ----------
  let acc = 0;
  let frame = 0;
  let hudAcc = 0;
  app.ticker.add((ticker) => {
    const { state, overlay, overlayTex, labels, markers, camera } = session;
    const dt = Math.min(ticker.deltaMS, 250);
    camera.update(dt / 1000);
    acc += dt * speed;
    // Spawn commands must apply even while the clock is paused.
    if (state.phase === "spawn" && state.commands.length) step(state);
    while (acc >= STEP_MS) {
      acc -= STEP_MS;
      if (state.phase !== "over") step(state);
    }
    if (overlay.update()) overlayTex.source.update();
    frame++;
    if (frame % 12 === 0) {
      labels.relayout();
      markers.redrawSettlements();
    }
    labels.refresh(camera.scale);
    markers.tick(performance.now());
    hudAcc += dt;
    if (hudAcc > 150) {
      hudAcc = 0;
      renderHud(state, ratio, settleMode);
    }
    canvas.style.cursor = settleMode ? "copy" : state.phase === "spawn" ? "crosshair" : "default";
  });
}

bootstrap();
