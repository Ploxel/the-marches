// Bootstrap (Phase 01.35): loads the fixed world (Sundermark; file id "avantrere"), bakes its terrain
// and territory textures, and runs the day-based sim. Left-click a county to
// inspect or settle it, left-click an army to select it, right-click to
// march; drag or WASD to pan, wheel to zoom.
import "@fontsource/marcellus-sc/400.css";
import { Application, Container, Sprite, Texture } from "pixi.js";
import { createGame, spawnBlocker } from "./sim/game/createGame";
import { lordsOf, type ScenarioData } from "./sim/game/scenario";
import { parseTownFile, type TownDesign } from "./sim/world/townDesign";
import { applyCommands, step, stepHour } from "./sim/game/step";
import { settings } from "./ui/settings";
import { initMinimize } from "./ui/minimize";
import { initAlerts, renderAlerts } from "./ui/alerts";
import { recordHistory } from "./ui/history";
import { WeatherIcons } from "./render/weatherIcons";
import { ResourceIcons } from "./render/resourceIcons";
import { CaravanLayer } from "./render/caravanLayer";
import { ExpansionMarks } from "./render/expansionMarks";
import { writeAutosave } from "./ui/autosave";
import { dateOf } from "./sim/game/calendar";
import { armiesOf, findPath, maxArmies } from "./sim/game/armies";
import { canEnter } from "./sim/game/diplomacy";
import { blocOf, blocPopulation, topLiege } from "./sim/game/territory";
import { DAYLIGHT_MAX_SPEED, SPEED_DAYS_PER_SECOND } from "./sim/game/calendar";
import { Sunlight, darkness, moonlight } from "./render/sunlight";
import { WeatherLayer } from "./render/weatherLayer";
import { FleetLayer } from "./render/fleetLayer";
import { BattleView } from "./render/battleView";
import { boardBlocker, isPort } from "./sim/game/navy";
import type { GameState, HoldingKind, Realm } from "./sim/game/types";
import { HOLDING_MIN_SPACING, holdingBlocker } from "./sim/game/actions";
import type { World, WorldTiles } from "./sim/world/world";
import { loadWorld } from "./render/loadWorld";
import { bakeTerrain } from "./render/terrainTexture";
import { TerritoryOverlay } from "./render/territoryOverlay";
import { RealmLabels, formatCount } from "./render/labels";
import { Markers } from "./render/markers";
import { Camera } from "./render/camera";
import { ArmyLayer } from "./render/armyLayer";
import { BorderLayer, extractEdges } from "./render/borders";
import { TitleHighlight } from "./render/titleHighlight";
import { MapDecor } from "./render/mapDecor";
import { RiverLayer } from "./render/rivers";
import { RoadLayer } from "./render/roads";
import { SubGrid } from "./sim/world/subcells";
import { raiseChoice } from "./sim/game/choices";
import { hasNewChoice, initChoiceModal, openChoice, renderChoices } from "./ui/choiceModal";
import { closePanel, initPanels, openBattle, openCounty, openDiplomacy, openCountyId, openMarket, openMenAtArms, openRaise, openWar, openWindow, renderPanels } from "./ui/panels";
import { initMapModes } from "./ui/mapModes";
import { closeTopModal, gameMenuOpen, initMenus, hideMainMenu, mainMenuOpen, showMainMenu, toggleGameMenu } from "./ui/menus";
import { setMood } from "./ui/music";
import { atWar as realmAtWar } from "./sim/game/economy";
import { loadGame, saveBlocker, saveGame, type SaveFile } from "./sim/game/save";
import { initTooltips } from "./ui/tooltip";
import { initRail, renderRail } from "./ui/rail";
import { initOutliner, renderOutliner } from "./ui/outliner";
import { onSelectArmy } from "./ui/panels";
import { initHud, renderBattleReport, renderClock, renderMoon, renderHover, renderHud, resetHud, setSpeedDisplay, showToast } from "./ui/hud";

/** Zoom (px per tile) where the political map starts showing vassals, then every holder. */
const VASSAL_DEPTH_FROM = [1.4, 2.5] as const;
const WORLD_URL = `${import.meta.env.BASE_URL}world/avantrere`; // relative builds (tablet/artifact) too
const DRAG_THRESHOLD_PX = 6;

interface Session {
  state: GameState;
  resIcons: ResourceIcons;
  weatherIcons: WeatherIcons;
  caravans: CaravanLayer;
  expansion: ExpansionMarks;
  world: Container;
  overlay: TerritoryOverlay;
  overlayTex: Texture;
  labels: RealmLabels;
  markers: Markers;
  camera: Camera;
  armies: ArmyLayer;
  borders: BorderLayer;
  titleHighlight: TitleHighlight;
  decor: MapDecor;
  territory: Sprite;
  rivers: RiverLayer;
  roads: RoadLayer;
  sun: Sunlight;
  weather: WeatherLayer;
  fleets: FleetLayer;
  battleView: BattleView;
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
  // v0.2: one subcell grid per world (rivers as tiles, water strips, town ground).
  const subgrid = new SubGrid(world, tiles);
  terrainTex.source.scaleMode = "nearest"; // crisp pixel terrain when zoomed in
  loading?.remove();

  let speed = 2; // Paradox speed level 0 (paused) .. 5
  let scenarioData: ScenarioData | undefined; // v0.6: fetched the first time the scenario is chosen
  let townDesigns: TownDesign[] | undefined; // v0.7: baked towns of the scenario, fetched with it
  /** v0.7: the scenario's baked towns (towns-534.json). Missing or broken: none, with a warning — towns are generated. */
  async function loadTownDesigns(): Promise<TownDesign[]> {
    if (townDesigns) return townDesigns;
    try {
      const r = await fetch(`${WORLD_URL}/towns-534.json`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { towns, warnings } = parseTownFile(await r.json());
      for (const w of warnings) console.warn(w);
      townDesigns = towns;
    } catch (e) {
      console.warn(`towns-534.json not loaded (${(e as Error).message}): every town is generated.`);
      townDesigns = [];
    }
    return townDesigns;
  }
  let session: Session;

  /** A new match (kingdom from the main menu, or a backdrop behind it) or a loaded one. */
  function newSession(from: { seed: number; name?: string; color?: number; kingdoms?: number; minors?: number; scenario?: ScenarioData; towns?: TownDesign[] } | GameState, w: World, t: WorldTiles): Session {
    if (session) {
      app.stage.removeChild(session.world);
      session.world.destroy({ children: true });
    }
    const state = "tick" in from
      ? from
      : createGame(w, { seed: from.seed, tiles: t, ...(from.name ? { playerName: from.name } : {}), ...(from.color !== undefined ? { playerColor: from.color } : {}), ...(from.kingdoms !== undefined ? { kingdoms: from.kingdoms } : {}), ...(from.minors !== undefined ? { minors: from.minors } : {}), ...(from.scenario ? { scenario: from.scenario } : {}), ...(from.towns ? { towns: from.towns } : {}) });
    const container = new Container();
    const terrain = new Sprite(terrainTex);
    const overlay = new TerritoryOverlay(state, t);
    const overlayTex = Texture.from(overlay.canvas);
    overlayTex.source.scaleMode = "linear";
    const territory = new Sprite(overlayTex);
    const labels = new RealmLabels(state);
    const decor = new MapDecor(w, t);
    const markers = new Markers(state, t, subgrid);
    // v0.7: the scenario's baked towns are drawn as designed (a loaded save fetches them too).
    if (state.scenario) {
      if (townDesigns) markers.setDesigns(townDesigns);
      else void loadTownDesigns().then((list) => markers.setDesigns(list));
    }
    const rivers = new RiverLayer(w, t, subgrid);
    const roads = new RoadLayer(state, t, subgrid);
    const sun = new Sunlight(w.width, w.height);
    const weather = new WeatherLayer(w, t);
    const fleets = new FleetLayer(state, t);
    const battleView = new BattleView(state, (c) => armies.seatOf(c));
    const armies = new ArmyLayer(state);
    const edges = extractEdges(overlay.tileCounty, w.width, w.height);
    const borders = new BorderLayer(state, edges);
    const titleHighlight = new TitleHighlight(state, edges);
    const resIcons = new ResourceIcons(state);
    const weatherIcons = new WeatherIcons(state);
    const caravans = new CaravanLayer(state, t);
    const expansion = new ExpansionMarks(state);
    container.addChild(terrain, weather.under, rivers.container, decor.under, territory, borders.container, titleHighlight.container, decor.over, roads.container, caravans.container, expansion.container, markers.settlements, weather.over, sun.sprite, markers.lights, resIcons.container, weatherIcons.container, labels.container, armies.paths, fleets.paths, armies.container, fleets.container, battleView.g, armies.battles, markers.feedback);
    app.stage.addChild(container);
    const camera = new Camera(container, w.width, w.height);
    camera.fit();
    labels.relayout();
    resetHud();
    return { resIcons, weatherIcons, caravans, expansion, state, world: container, overlay, overlayTex, labels, markers, camera, armies, borders, titleHighlight, decor, territory, rivers, roads, sun, weather, fleets, battleView };
  }

  const randomSeed = () => Math.floor(Math.random() * 1e6);
  // v0.3: the game opens on the main menu, over a live map.
  session = newSession({ seed: randomSeed() }, world, tiles);
  showMainMenu();
  if (import.meta.env.DEV) {
    (window as unknown as { marches: () => Session }).marches = () => session;
    // Dev: raise any event for the player (e.g. marchesEvent("plague", {county: 12})).
    (window as unknown as { marchesEvent: (id: string, data?: Record<string, number>) => unknown }).marchesEvent = (id, data = {}) => raiseChoice(session.state, id, session.state.playerId, data, 45);
    // v0.7 town editor: dev server only, loaded on demand (never in a build).
    const startScenario = async (towns?: TownDesign[]) => {
      scenarioData ??= (await fetch(`${WORLD_URL}/kingdoms-534.json`).then((r) => r.json())) as ScenarioData;
      closePanel();
      session = newSession({ seed: 1, scenario: scenarioData, towns: towns ?? (await loadTownDesigns()) }, world, tiles);
      if (towns) session.markers.setDesigns(towns);
      hideMainMenu();
      speed = 0;
      setSpeedDisplay(0);
    };
    const openTownEditor = async () => {
      if (!session.state.scenario) await startScenario();
      const { openEditor } = await import("./editor/editor");
      openEditor({
        session: () => session,
        tiles,
        subgrid,
        canvas: app.canvas,
        baked: () => loadTownDesigns(),
        restart: (towns) => startScenario(towns),
        saveUrl: "/__towns534",
      });
    };
    const dbg = document.getElementById("debugPanel");
    if (dbg) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Town editor";
      b.onclick = () => void openTownEditor();
      dbg.appendChild(b);
    }
    if (new URLSearchParams(location.search).has("editor")) void openTownEditor();
  }

  let pendingSelectRaise = false;
  let hoverCounty = -1;
  let placing: { county: number; kind: HoldingKind } | null = null;
  let placingWhy: string | null = null;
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
  );

  initMinimize();
  initChoiceModal({
    issue: (cmd) => session.state.commands.push(cmd),
    pause: () => {
      if (speed > 0) lastSpeed = speed;
      speed = 0;
      setSpeedDisplay(0);
    },
  });
  initAlerts({
    openChoice: () => openChoice(session.state),
    openCounty: (c, tab) => openCounty(c, tab),
    openWindow: (id) => openWindow(id),
    selectArmy: (id) => (session.armies.selected = id),
  });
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
    onBoard: () => {
      const s = session.state;
      const army = s.armies.find((a) => a.id === session.armies.selected);
      if (!army) return;
      const fleet = (s.fleets ?? []).find((f) => f.owner === army.owner && f.county === army.county && !f.path.length && !boardBlocker(s, army, f));
      if (!fleet) return showToast("No fleet of yours in this port with room for this army.");
      s.commands.push({ kind: "boardFleet", army: army.id, fleet: fleet.id });
      session.fleets.selected = fleet.id;
      session.armies.selection = [];
      showToast("Aboard. Right-click a coastal county to set sail; the army lands when the fleet arrives.");
    },
    onLand: (army) => session.state.commands.push({ kind: "landArmy", army }),
    onDisbandFleet: (fleet) => {
      session.state.commands.push({ kind: "disbandFleet", fleet });
      session.fleets.selected = 0;
    },
    onDisband: () => {
      const sel = session.armies.selected;
      if (sel) session.state.commands.push({ kind: "disband", army: sel });
    },
    onRestart: () => {
      closePanel();
      session = newSession({ seed: randomSeed() }, world, tiles);
      showMainMenu();
    },
  });

  // ---------- menus (v0.3) ----------
  let speedBeforeMenu = 0;
  initMenus({
    state: () => session.state,
    onNewKingdom: (name, color, size) => {
      closePanel();
      session = newSession({ seed: randomSeed(), name, color, ...size }, world, tiles);
      speed = settings.startSpeed;
      setSpeedDisplay(speed);
    },
    onKingdoms: async () => {
      try {
        scenarioData ??= (await fetch(`${WORLD_URL}/kingdoms-534.json`).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })) as ScenarioData;
        const towns = await loadTownDesigns();
        closePanel();
        session = newSession({ seed: randomSeed(), scenario: scenarioData, towns }, world, tiles);
      } catch (e) {
        return `Could not open the map of 534: ${(e as Error).message}`;
      }
      speed = settings.startSpeed;
      setSpeedDisplay(speed);
      return null;
    },
    onLoad: (file) => {
      const why = saveBlocker(file, world);
      if (why) return why;
      closePanel();
      session = newSession(loadGame(file as SaveFile, world, tiles), world, tiles);
      speed = 0; // a loaded game starts paused, Paradox-style
      speedBeforeMenu = 0;
      setSpeedDisplay(0);
      const cap = session.state.realms[session.state.playerId]!.capital;
      if (cap >= 0) {
        const p = session.armies.seatOf(cap);
        session.camera.centerOn(p.x, p.y, 3);
      }
      return null;
    },
    onGameMenu: (open) => {
      if (open) {
        speedBeforeMenu = speed;
        speed = 0;
      } else if (speed === 0) speed = speedBeforeMenu;
      setSpeedDisplay(speed);
    },
    onExitToMain: () => {
      closePanel();
      session = newSession({ seed: randomSeed() }, world, tiles);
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

  initTooltips();
  initRail();
  const selectArmy = (id: number) => {
    const a = session.state.armies.find((x) => x.id === id);
    if (!a) return;
    session.armies.selected = id;
    const p = session.armies.position(a);
    session.camera.centerOn(p.x, p.y);
  };
  onSelectArmy(selectArmy);
  initOutliner({
    selectArmy,
    openWar: (id) => openWar(id),
    openCounty: (id) => openCounty(id),
    selectedFleet: () => session.fleets.selected,
    selectFleet: (id) => {
      const f = (session.state.fleets ?? []).find((x) => x.id === id);
      if (!f) return;
      session.fleets.selected = id;
      session.armies.selection = [];
      const p = session.fleets.position(f);
      session.camera.centerOn(p.x, p.y);
    },
  });
  const modes = initMapModes((m) => session?.overlay.setMode(m));
  let lastSpeed = 2;
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const s = session.state;
    if (e.key === "Escape") {
      // v0.3: Esc closes the topmost thing; with nothing open it opens the game menu.
      if (closeTopModal()) return;
      if (gameMenuOpen()) return toggleGameMenu(false);
      if (mainMenuOpen()) return;
      const panelOpen = !document.getElementById("sidePanel")!.classList.contains("hidden");
      if (placing || panelOpen || session.armies.selected || session.armies.selection.length || session.fleets.selected) {
        if (placing) cancelPlacing();
        closePanel();
        session.armies.selected = 0;
        session.armies.selection = [];
        session.fleets.selected = 0;
      } else toggleGameMenu(true);
      return;
    }
    if (mainMenuOpen() || gameMenuOpen()) return;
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
    if (e.key === "l") document.getElementById("feedToggle")!.click();
    if (e.key === "m" || e.key === "M") modes.cycle(e.shiftKey ? -1 : 1);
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
  type Drag = { button: number; sx: number; sy: number; lastX: number; lastY: number; moved: boolean; shift: boolean; touch: boolean };
  let drag: Drag | null = null;
  const selBox = document.getElementById("selBox")!;

  /** Map px → screen px. */
  const toScreen = (x: number, y: number) => ({ x: session.camera.x + x * session.camera.scale, y: session.camera.y + y * session.camera.scale });

  function cellAt(sx: number, sy: number): number {
    const { x, y } = session.camera.screenToTile(sx, sy);
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return -1;
    return tiles.cell[Math.floor(y) * world.width + Math.floor(x)]!;
  }

  // ---------- touch (v0.3, tablets): one finger pans, two fingers pinch-zoom,
  // a tap is a left click, a long press (no movement) is a right click. ----------
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { d: number; cx: number; cy: number } | null = null;
  let longPress: ReturnType<typeof setTimeout> | undefined;
  const pinchOf = () => {
    const [a, b] = [...touches.values()];
    return { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), cx: (a!.x + b!.x) / 2, cy: (a!.y + b!.y) / 2 };
  };
  const endTouch = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return false;
    touches.delete(e.pointerId);
    clearTimeout(longPress);
    if (pinch) {
      if (touches.size < 2) pinch = null;
      drag = null; // lifting fingers after a pinch is not a click
      selBox.classList.add("hidden");
      return true;
    }
    return false;
  };
  canvas.addEventListener("pointercancel", (e) => {
    endTouch(e);
    drag = null;
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      clearTimeout(longPress);
      if (touches.size >= 2) {
        drag = null;
        pinch = pinchOf();
        return;
      }
      longPress = setTimeout(() => {
        if (drag && !drag.moved && drag.button === 0) {
          drag.button = 2; // acts as a right click on release
          navigator.vibrate?.(25);
          showToast(session.armies.selection.length || session.armies.selected ? "Release to march here" : "Release to cancel");
        }
      }, 450);
    }
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointer */
    }
    drag = { button: e.button, sx: e.clientX, sy: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, shift: e.shiftKey, touch: e.pointerType === "touch" };
  });

  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" && touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) {
        const p = pinchOf();
        session.camera.zoomAt(p.cx, p.cy, p.d / Math.max(1, pinch.d));
        session.camera.panBy(p.cx - pinch.cx, p.cy - pinch.cy);
        pinch = p;
        return;
      }
    }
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
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > (drag.touch ? DRAG_THRESHOLD_PX * 2 : DRAG_THRESHOLD_PX)) {
      drag.moved = true;
      clearTimeout(longPress);
    }
    if (!drag.moved) return;
    if (drag.button === 0 && !placing && !drag.touch) {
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
    if (endTouch(e)) return;
    const d = drag;
    drag = null;
    selBox.classList.add("hidden");
    if (!d) return;
    const s = session.state;
    if (d.moved) {
      if (d.button === 0 && !placing && !d.touch) {
        const ids = session.armies.inScreenRect(s.playerId, d.sx, d.sy, e.clientX, e.clientY, toScreen);
        session.armies.selection = d.shift ? [...new Set([...session.armies.selection, ...ids])] : ids;
        if (ids.length > 1) showToast(`${ids.length} armies selected — right-click to march, Merge to join them.`);
      }
      return;
    }
    const county = countyAt(e.clientX, e.clientY);
    if (d.button === 2) {
      if (placing) cancelPlacing();
      else if (session.fleets.selected && county >= 0) orderFleet(county);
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
    // v0.4: fleets first (they ride offshore, armies stand at seats).
    const pickedFleet = session.fleets.pick(x, y, session.camera.scale);
    const fleet = (s.fleets ?? []).find((f) => f.id === pickedFleet);
    if (fleet && fleet.owner === s.playerId) {
      session.fleets.selected = fleet.id;
      session.armies.selection = [];
      return;
    }
    if (session.fleets.selected) {
      session.fleets.selected = 0;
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
    session.markers.clearGhost();
  }

  function orderFleet(county: number): void {
    const s = session.state;
    const f = (s.fleets ?? []).find((x) => x.id === session.fleets.selected);
    if (!f) return;
    if (!isPort(s, county)) {
      showToast("Fleets sail from port to port: right-click a coastal county.");
      return;
    }
    s.commands.push({ kind: "moveFleet", fleet: f.id, county });
    session.markers.pulse(county, true, performance.now(), session.camera.scale);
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
        : "No way there: neutral realms, deep water or a great river without a bridge block it.");
    } else if (!sent) showToast("Those armies are fighting or fleeing and won't take orders.");
    else session.markers.pulse(county, true, performance.now(), session.camera.scale);
  }

  function openLordPicker(s: GameState, county: number, lords: Realm[]): void {
    const titleOf = (r: Realm) => s.kingdoms?.find((k) => k.holder === r.id)?.name ?? s.duchies.find((d) => d.holder === r.id)?.name ?? r.name;
    const list = document.getElementById("lordList")!;
    list.innerHTML = [...lords].reverse().map((r) => {
      const rank = r.liege ? `Sworn to ${s.realms[r.liege]!.name}` : `${blocOf(s, r.id).length - 1} vassals`;
      return `<button class="mmBtn lordBtn" data-realm="${r.id}" type="button"><span class="banner" style="background:#${r.color.toString(16).padStart(6, "0")}"></span><span>${titleOf(r)}<small>${rank} · ${formatCount(blocPopulation(s, r.id))} people · ${r.counties} cells held directly</small></span></button>`;
    }).join("");
    list.querySelectorAll<HTMLButtonElement>(".lordBtn").forEach((b) => b.addEventListener("click", () => {
      document.getElementById("lordModal")!.classList.add("hidden");
      s.commands.push({ kind: "spawn", county, realm: Number(b.dataset.realm) });
    }));
    document.getElementById("lordModal")!.classList.remove("hidden");
  }
  document.getElementById("lordCancel")!.addEventListener("click", () => document.getElementById("lordModal")!.classList.add("hidden"));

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
      // v0.6 (user, CK3): in the scenario the land has a duke and a crown above it: choose whom to play.
      const lords = s.scenario ? lordsOf(s, county) : [];
      if (lords.length > 1) {
        openLordPicker(s, county, lords);
        return;
      }
      s.commands.push({ kind: "spawn", county });
      return;
    }
    if (s.phase === "play") {
      // v0.5 (user): a click opens what the map mode is about — a market's window in the Markets mode,
      // the cell's overview (land, people, granary) in the data modes.
      const mapMode = session.overlay.mapMode;
      const m = s.cellMarket?.[county] ?? -1;
      if (mapMode === "markets" && m >= 0) openMarket(m);
      else openCounty(county, mapMode === "political" ? undefined : "overview");
    }
  }

  // ---------- loop ----------
  let acc = 0;
  let frame = 0;
  // v0.5 debug mode (Settings → Debug mode): testing shortcuts on the open casilla's realm.
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-dbg]")) {
    b.addEventListener("click", () => {
      const st = session.state;
      const op = b.dataset.dbg!;
      if (op === "year") {
        for (let d = 0; d < 365 && st.phase !== "over"; d++) step(st);
        return;
      }
      const c = openCountyId();
      const target = c >= 0 ? st.countyOwner[c]! : 0;
      st.commands.push({ kind: "debug", op: op as "gold", target });
    });
  }
  // v0.5 autosave: every N months of game time, into this browser.
  const monthIndex = (tick: number) => {
    const d = dateOf(tick);
    return d.year * 12 + d.month;
  };
  let autosavedAt = { session: null as unknown, month: 0 };
  const $dbg = document.getElementById("dbgTarget")!;
  let hudAcc = 0;
  let alertTick = 0;
  let menuTime = 0;
  let lastZoomKey = NaN;
  let lastLitSpeed = speed;
  app.ticker.add((ticker) => {
    const { state, overlay, overlayTex, labels, markers, camera } = session;
    const dt = Math.min(ticker.deltaMS, 250);
    if (mainMenuOpen()) camera.drift((menuTime += dt / 1000));
    else camera.update(dt / 1000);
    if (state.commands.length) applyCommands(state);
    camera.edgePan = settings.edgePan;
    if (settings.autosaveMonths && state.phase === "play" && !mainMenuOpen()) {
      const m = monthIndex(state.tick);
      if (autosavedAt.session !== session) autosavedAt = { session, month: m };
      else if (m - autosavedAt.month >= settings.autosaveMonths) {
        autosavedAt.month = m;
        void writeAutosave(saveGame(state, __APP_VERSION__));
      }
    }
    // v0.4: the sim steps hour by hour (battles are fought in hours); `acc` counts game hours.
    acc += (dt / 1000) * SPEED_DAYS_PER_SECOND[speed]! * 24;
    let hours = 0;
    while (acc >= 1 && hours++ < 8 * 24) {
      acc -= 1;
      if (state.phase !== "over") stepHour(state);
      // v0.6: a new decision stops the clock at once (the modal opens with the HUD).
      if (hasNewChoice(state)) {
        acc = 0;
        if (speed > 0) lastSpeed = speed;
        speed = 0;
        setSpeedDisplay(0);
        break;
      }
    }
    acc = Math.min(acc, 48);
    if (pendingSelectRaise && state.commands.length === 0) {
      pendingSelectRaise = false;
      const mine = armiesOf(state, state.playerId);
      const newest = mine[mine.length - 1];
      if (newest) session.armies.selected = newest.id;
    }
    // v0.3: the clock runs minute by minute between daily steps; armies glide; the sun moves.
    const dayFrac = state.phase === "play" ? ((state.hour ?? 0) + (acc % 1)) / 24 : 0.5;
    session.armies.dayFrac = state.phase === "play" ? dayFrac : 0;
    const daylight = speed === 0 ? lastLitSpeed <= DAYLIGHT_MAX_SPEED : speed <= DAYLIGHT_MAX_SPEED;
    if (speed > 0) lastLitSpeed = speed;
    const day = state.tick + dayFrac;
    const moon = moonlight(day);
    session.sun.update(dayFrac * 24, daylight && state.phase === "play", dt / 1000, moon);
    {
      const a = camera.screenToTile(0, 0), b = camera.screenToTile(window.innerWidth, window.innerHeight);
      session.weather.update(day, performance.now(), camera.scale, { x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    }
    // Town lights: as dark as it is at the view's centre (local solar time), when day and night show.
    const viewX = camera.screenToTile(window.innerWidth / 2, 0).x / state.world.width;
    const localHour = dayFrac * 24 + (Math.max(0, Math.min(1, viewX)) - 0.5) * 4;
    markers.lights.alpha = session.sun.strength * darkness(((localHour % 24) + 24) % 24);
    markers.lights.visible = markers.lights.alpha > 0.02;
    renderClock(state, dayFrac, daylight);
    renderMoon(day);
    session.armies.update(camera.scale, dt / 1000);
    session.fleets.dayFrac = state.phase === "play" ? dayFrac : 0;
    session.fleets.update(camera.scale);
    session.battleView.update(camera.scale, performance.now());
    if (overlay.update()) overlayTex.source.update();
    frame++;
    // Redraw zoom-dependent layers as soon as the zoom bucket changes.
    const zoomKey = Math.round(Math.log2(camera.scale) * 4);
    const zoomed = zoomKey !== lastZoomKey;
    lastZoomKey = zoomKey;
    if (zoomed || frame % 5 === 0) session.borders.update(camera.scale);
    session.titleHighlight.update(state.phase === "play" ? openCountyId() : -1, camera.scale);
    // Realm colour steps back when zoomed in so the land and towns show (borders stay).
    const fade = camera.scale <= 2.5 ? 1 : 1 - (camera.scale - 2.5) / 9;
    session.territory.alpha = Math.max(overlay.mapMode === "political" ? 0.28 : 0.6, fade);
    if (overlay.mapMode !== modes.current()) overlay.setMode(modes.current()); // new match keeps the mode
    // v0.5 (CK3 style): far — top lieges; closer — their vassals; close — every holder in its own colour.
    overlay.setDepth(camera.scale < VASSAL_DEPTH_FROM[0] ? 0 : camera.scale < VASSAL_DEPTH_FROM[1] ? 1 : 9);
    if (frame % 10 === 0) modes.legend(overlay.legend);
    const tl = camera.screenToTile(0, 0);
    const br = camera.screenToTile(window.innerWidth, window.innerHeight);
    const view = { x0: tl.x, y0: tl.y, x1: br.x, y1: br.y };
    session.decor.update(camera.scale, view);
    session.rivers.update(camera.scale, view);
    session.resIcons.update(overlay.mapMode === "resources", camera.scale, view);
    session.weatherIcons.update(camera.scale, view);
    session.caravans.update(camera.scale, day, view);
    session.expansion.update(camera.scale, !mainMenuOpen() && (overlay.mapMode === "political" || overlay.mapMode === "land"));
    // Mountains step back while resource icons are shown, so the icons read.
    session.decor.over.alpha = session.resIcons.container.visible ? 0.3 : 1;
    if (frame % 10 === 0 || zoomed) session.roads.update(camera.scale, view);
    if (zoomed || markers.wantsRedraw) markers.redrawSettlements(camera.scale, view); // v0.6: plans still to build go on next frame
    // v0.5 music follows the realm: war playlists while at war, peace otherwise, the lament when it falls.
    if (frame % 60 === 0 && !mainMenuOpen()) {
      const me = state.realms[state.playerId];
      if (state.phase === "play" && me) setMood(!me.alive ? "defeat" : realmAtWar(state, me) ? "war" : "peace");
    }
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
      renderHud(state, session.armies.selected, session.fleets.selected);
      renderBattleReport(state);
      recordHistory(state);
      if (++alertTick % 6 === 0) renderAlerts(state);
      renderPanels(state);
      renderChoices(state);
      if (settings.debug) {
        const c = openCountyId();
        const t = c >= 0 ? state.realms[state.countyOwner[c]!] : undefined;
        $dbg.textContent = t && t.id ? `Target: ${t.name}` : "Open a cell to target its realm";
      }
      renderRail();
      renderOutliner(state, session.armies.selected);
    }
    canvas.style.cursor = state.phase === "spawn" ? "crosshair" : "default";
  });
}

bootstrap();
