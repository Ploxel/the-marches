// Menus (v0.3): the main menu before a match (logo, music, new kingdom, load),
// the kingdom setup (name and banner colour), and the game menu during a
// match (Esc or ☰: save, load, leaderboard, settings, main menu). Saves are
// files the player keeps and can open in any browser.
import { changelogHtml } from "./changelog";
import { setMood, unlockMusic } from "./music";
import { initSettings, toggleMusicSetting } from "./settings";
import { readAutosave } from "./autosave";
import { roadmapHtml } from "./roadmap";
import type { GameState } from "../sim/game/types";
import { MAX_KINGDOMS, MAX_MINORS, WORLD_PRESETS } from "../sim/game/createGame";
import { formatDate } from "../sim/game/calendar";
import { saveGame, type SaveFile } from "../sim/game/save";
import { blocArea } from "../sim/game/territory";
import { formatCount } from "../render/labels";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

/** Heraldic tinctures for the banner. */
export const TINCTURES: { name: string; color: number }[] = [
  { name: "Azure", color: 0x2346d8 },
  { name: "Gules", color: 0xb3262e },
  { name: "Vert", color: 0x2f7d3a },
  { name: "Purpure", color: 0x6e3a8e },
  { name: "Or", color: 0xd8a21f },
  { name: "Sable", color: 0x2b2b30 },
  { name: "Tenné", color: 0xc0641e },
  { name: "Sanguine", color: 0x7d1f24 },
  { name: "Celeste", color: 0x5aa6d6 },
  { name: "Murrey", color: 0x8b2f5a },
  { name: "Argent", color: 0xcfd2d6 },
  { name: "Bronze", color: 0x8a6a3a },
];

const NAMES = ["Valmarch", "Ashenreach", "Corwynne", "Highmere", "Duncairn", "Eastholt", "Ravensward", "Thornvale", "Greywater", "Stonehelm", "Wyndmoor", "Caerlyn"];

export interface MenuHandlers {
  /** Start a new match with this kingdom; the player then picks a starting county. */
  onNewKingdom(name: string, color: number, world: { kingdoms: number; minors: number }): void;
  /** v0.6: start the "Realms of Astrenne, 534 AS" scenario; resolves to why it can't start, or null. */
  onKingdoms(): Promise<string | null>;
  /** A save file was chosen (main menu or game menu). Returns why it can't load, or null. */
  onLoad(file: unknown): string | null;
  /** The game menu opened or closed (the match pauses while it is open). */
  onGameMenu(open: boolean): void;
  /** Back to the main menu from a match. */
  onExitToMain(): void;
  state(): GameState;
}

let handlers: MenuHandlers;
let chosen = TINCTURES[0]!.color;
/** v0.4.2: how many kingdoms and minor lords the new world gets (remembered between games). */
const WORLD_KEY = "marches.world";
let world: { kingdoms: number; minors: number } = (() => {
  try {
    const w = JSON.parse(localStorage.getItem(WORLD_KEY) ?? "null") as { kingdoms: number; minors: number } | null;
    if (w && Number.isFinite(w.kingdoms) && Number.isFinite(w.minors)) return { kingdoms: Math.min(MAX_KINGDOMS, Math.max(0, w.kingdoms)), minors: Math.min(MAX_MINORS, Math.max(0, w.minors)) };
  } catch { /* private window or blocked storage: defaults */ }
  return { kingdoms: WORLD_PRESETS.normal.kingdoms, minors: WORLD_PRESETS.normal.minors };
})();

/** Music (v0.5 music.ts): the menu theme here; the game plays peace or war playlists. Sound starts on the first click. */
function playMusic(): void {
  setMood("menu");
  unlockMusic();
}
function stopMusic(): void {
  setMood("peace"); // leaving the menu means the match begins
}

export function initMenus(h: MenuHandlers): void {
  handlers = h;
  $("versionTag").textContent = `v${__APP_VERSION__}`;
  // Main menu
  $("mmNew").addEventListener("click", () => {
    playMusic();
    openSetup();
  });
  $("mmKingdoms").addEventListener("click", () => {
    playMusic();
    const btn = $<HTMLButtonElement>("mmKingdoms");
    btn.disabled = true;
    void handlers.onKingdoms().then((why) => {
      btn.disabled = false;
      if (why) {
        $("mmKingdomsNote").textContent = why;
        return;
      }
      hideMainMenu();
    });
  });
  $("mmLoad").addEventListener("click", () => {
    playMusic();
    pickSave();
  });
  $("mmSettings").addEventListener("click", () => openModal("settingsModal"));
  $("mmCredits").addEventListener("click", () => openModal("creditsModal"));
  const news = () => {
    $("newsBody").innerHTML = changelogHtml();
    openModal("newsModal");
  };
  $("mmNews").addEventListener("click", news);
  $("gmNews").addEventListener("click", news);
  const roadmap = () => {
    $("roadmapBody").innerHTML = roadmapHtml();
    openModal("roadmapModal");
  };
  $("mmRoadmap").addEventListener("click", roadmap);
  $("gmRoadmap").addEventListener("click", roadmap);
  $("mainMenu").addEventListener("pointerdown", () => playMusic(), { once: true });
  $("musicToggle").addEventListener("click", () => toggleMusicSetting());
  initSettings();
  // v0.5: Continue the autosaved match (kept in this browser).
  $("mmContinue").addEventListener("click", async () => {
    const file = await readAutosave();
    if (!file) return say("There is no autosave in this browser yet.");
    const why = handlers.onLoad(file);
    if (why) return say(why);
    hideMainMenu();
  });
  // Kingdom setup
  const sw = $("tinctures");
  for (const t of TINCTURES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tincture";
    b.style.background = hex(t.color);
    b.title = t.name;
    b.setAttribute("aria-label", t.name);
    b.addEventListener("click", () => {
      chosen = t.color;
      refreshSetup();
    });
    sw.appendChild(b);
  }
  $<HTMLInputElement>("kingdomName").addEventListener("input", refreshSetup);
  // v0.4.2: world size — presets and two sliders.
  const presets = $("worldPresets");
  for (const [id, p] of Object.entries(WORLD_PRESETS)) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.preset = id;
    b.textContent = p.label;
    b.title = `${p.kingdoms} kingdoms, ${p.minors} minor lords`;
    b.addEventListener("click", () => {
      world = { kingdoms: p.kingdoms, minors: p.minors };
      refreshSetup();
    });
    presets.appendChild(b);
  }
  $<HTMLInputElement>("kingdomsRange").addEventListener("input", (e) => {
    world.kingdoms = Number((e.target as HTMLInputElement).value);
    refreshSetup();
  });
  $<HTMLInputElement>("minorsRange").addEventListener("input", (e) => {
    world.minors = Number((e.target as HTMLInputElement).value);
    refreshSetup();
  });
  $("setupBack").addEventListener("click", () => closeModal("setupModal"));
  $("setupStart").addEventListener("click", () => {
    const name = $<HTMLInputElement>("kingdomName").value.trim() || "Your Realm";
    closeModal("setupModal");
    hideMainMenu();
    try { localStorage.setItem(WORLD_KEY, JSON.stringify(world)); } catch { /* not kept: fine */ }
    handlers.onNewKingdom(name, chosen, { ...world });
  });
  // Game menu
  $("menuBtn").addEventListener("click", () => toggleGameMenu());
  $("gmResume").addEventListener("click", () => toggleGameMenu(false));
  $("gmSave").addEventListener("click", () => saveToFile());
  $("gmLoad").addEventListener("click", () => pickSave());
  $("gmLeaderboard").addEventListener("click", () => {
    renderLeaderboard(handlers.state());
    openModal("leaderboardModal");
  });
  $("gmSettings").addEventListener("click", () => openModal("settingsModal"));
  $("gmExit").addEventListener("click", () => {
    $("gmExitConfirm").classList.toggle("hidden");
  });
  $("gmExitYes").addEventListener("click", () => {
    toggleGameMenu(false);
    handlers.onExitToMain();
    showMainMenu();
  });
  for (const el of document.querySelectorAll<HTMLElement>("[data-close]")) el.addEventListener("click", () => closeModal(el.dataset.close!));
  $<HTMLInputElement>("saveInput").addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      return say("That file is not a save: it could not be read.");
    }
    const why = handlers.onLoad(data);
    if (why) return say(why);
    toggleGameMenu(false);
    hideMainMenu();
  });
}

function say(text: string): void {
  $("menuNotice").textContent = text;
  openModal("noticeModal");
}

function pickSave(): void {
  $<HTMLInputElement>("saveInput").click();
}

function saveToFile(): void {
  const state = handlers.state();
  if (state.phase === "spawn") return say("Found your kingdom first: there is nothing to save yet.");
  const file: SaveFile = saveGame(state, __APP_VERSION__);
  const blob = new Blob([JSON.stringify(file)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const realm = state.realms[state.playerId]!.name.replace(/[^\w-]+/g, "_");
  a.href = url;
  a.download = `marches-${realm}-${formatDate(state.tick).replace(/\s+/g, "_")}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  $("gmSaved").textContent = `Saved as ${a.download}`;
}

function openSetup(): void {
  const input = $<HTMLInputElement>("kingdomName");
  if (!input.value) input.value = NAMES[Math.floor(Math.random() * NAMES.length)]!;
  refreshSetup();
  openModal("setupModal");
  input.focus();
  input.select();
}

function refreshSetup(): void {
  $("setupBanner").style.background = hex(chosen);
  $("setupName").textContent = $<HTMLInputElement>("kingdomName").value.trim() || "Your Realm";
  const t = TINCTURES.find((x) => x.color === chosen);
  $("setupTincture").textContent = t ? `${t.name} banner` : "";
  document.querySelectorAll<HTMLElement>(".tincture").forEach((b, k) => b.classList.toggle("on", TINCTURES[k]!.color === chosen));
  $<HTMLInputElement>("kingdomsRange").value = String(world.kingdoms);
  $<HTMLInputElement>("minorsRange").value = String(world.minors);
  $("kingdomsVal").textContent = String(world.kingdoms);
  $("minorsVal").textContent = String(world.minors);
  document.querySelectorAll<HTMLElement>("#worldPresets button").forEach((b) => {
    const p = WORLD_PRESETS[b.dataset.preset as keyof typeof WORLD_PRESETS];
    b.classList.toggle("on", !!p && p.kingdoms === world.kingdoms && p.minors === world.minors);
  });
  $("worldNote").textContent =
    world.kingdoms === 0 && world.minors === 0 ? "An empty continent: no one but you." :
    world.kingdoms >= 16 || world.minors >= 300 ? "A crowded continent: borders meet early and wars come sooner. Large worlds run slower." :
    world.kingdoms <= 2 && world.minors <= 40 ? "A quiet continent: room to grow before you meet anyone." : "";
}

export function openModal(id: string): void {
  $(id).classList.remove("hidden");
}
export function closeModal(id: string): void {
  $(id).classList.add("hidden");
}
/** Closes the topmost open modal; true if one was open. */
export function closeTopModal(): boolean {
  for (const id of ["lordModal", "noticeModal", "newsModal", "roadmapModal", "leaderboardModal", "settingsModal", "creditsModal", "setupModal"]) {
    if (!$(id).classList.contains("hidden")) {
      closeModal(id);
      return true;
    }
  }
  return false;
}

export const mainMenuOpen = () => !$("mainMenu").classList.contains("hidden");
export function showMainMenu(): void {
  $("mainMenu").classList.remove("hidden");
  document.body.classList.add("inMenu");
  playMusic();
  void readAutosave().then((f) => {
    $("mmContinue").classList.toggle("hidden", !f);
    if (f) $("mmContinueNote").textContent = `${f.summary.realm} · ${formatDate(f.summary.tick)}`;
  });
}
export function hideMainMenu(): void {
  $("mainMenu").classList.add("hidden");
  document.body.classList.remove("inMenu");
  stopMusic();
}

export const gameMenuOpen = () => !$("gameMenu").classList.contains("hidden");
export function toggleGameMenu(open = !gameMenuOpen()): void {
  if (mainMenuOpen()) return;
  $("gameMenu").classList.toggle("hidden", !open);
  $("gmExitConfirm").classList.add("hidden");
  $("gmSaved").textContent = "";
  if (open) {
    const s = handlers.state();
    $("gmTitle").textContent = s.realms[s.playerId]!.name;
    $("gmDate").textContent = formatDate(s.tick);
  }
  handlers.onGameMenu(open);
}

/** Leaderboard (v0.3: in the game menu, no longer on screen). */
export function renderLeaderboard(state: GameState): void {
  const size = (id: number) => blocArea(state, id);
  const all = state.realms.filter((r) => r && r.id !== 0 && r.alive && !r.liege).sort((a, b) => size(b.id) - size(a.id));
  const player = state.realms[state.playerId]!;
  const pct = (a: number) => `${((a / state.world.landArea) * 100).toFixed(1)}%`;
  $("leaderboardBody").innerHTML =
    `<tr><th class="num">#</th><th>Realm</th><th class="num">Land</th><th class="num">People</th><th class="num">Cells</th></tr>` +
    all.slice(0, 30)
      .map((r, k) => `<tr class="${r.id === player.id ? "me" : ""}"><td class="num">${k + 1}</td><td><span class="swatch" style="background:${hex(r.color)}"></span>${r.name}${r.kind === "minor" ? ' <span class="dim">minor</span>' : ""}</td><td class="num">${pct(size(r.id))}</td><td class="num">${formatCount(r.population)}</td><td class="num">${r.counties}</td></tr>`)
      .join("") +
    (player.alive && all.indexOf(player) >= 30 ? `<tr class="me"><td class="num">${all.indexOf(player) + 1}</td><td>${player.name}</td><td class="num">${pct(size(player.id))}</td><td class="num">${formatCount(player.population)}</td><td class="num">${player.counties}</td></tr>` : "");
}
