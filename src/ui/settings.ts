// v0.5 settings (user 2026-12-02): general options, kept in this browser.
// Storage can be missing (private windows, the artifact viewer's previews): every read
// and write is guarded and the defaults always work.
import { setMusicEnabled, setMusicVolume } from "./music";

export interface Settings {
  musicOn: boolean;
  /** 0..100 */
  musicVolume: number;
  /** Interface scale, percent (80..140). */
  uiScale: number;
  /** Autosave every N months of game time (0 = off). */
  autosaveMonths: number;
  /** Pan the map when the pointer touches the screen edge. */
  edgePan: boolean;
  /** Speed a new match starts at (1..5). */
  startSpeed: number;
  /** Debug tools (testing only; removed before release). */
  debug: boolean;
}

const KEY = "marches.settings.v1";
const DEFAULTS: Settings = { musicOn: true, musicVolume: 55, uiScale: 100, autosaveMonths: 3, edgePan: false, startSpeed: 2, debug: false };

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings: Settings = load();
const listeners: (() => void)[] = [];
export const onSettingsChange = (fn: () => void) => listeners.push(fn);

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable: settings last for this visit */
  }
}

/** Interface elements that scale with the "Interface scale" option (the map does not). */
const SCALED = ["topBar", "leftRail", "outliner", "hoverCard", "clockPanel", "mapModes", "fleetPanel", "armyPanel", "sidePanel", "battleReport", "feed", "toast", "spawnToast", "debugPanel"];

export function applySettings(): void {
  setMusicVolume(settings.musicVolume / 100);
  setMusicEnabled(settings.musicOn);
  const z = String(settings.uiScale / 100);
  for (const id of SCALED) {
    const el = document.getElementById(id);
    if (el) el.style.setProperty("zoom", z);
  }
  for (const el of document.querySelectorAll<HTMLElement>(".modalBox")) el.style.setProperty("zoom", z);
  document.getElementById("debugPanel")?.classList.toggle("off", !settings.debug);
  const t = document.getElementById("musicToggle");
  if (t) t.innerHTML = `<img src="${import.meta.env.BASE_URL}icons/ui/${settings.musicOn ? "music_on" : "music_off"}.png" alt="" />${settings.musicOn ? "Music: on" : "Music: off"}`;
  for (const fn of listeners) fn();
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  settings[key] = value;
  save();
  applySettings();
}

const row = (label: string, control: string, note = "") => `<label class="setRow"><span>${label}${note ? `<small>${note}</small>` : ""}</span>${control}</label>`;

/** Fill the Settings window and wire its controls. */
export function initSettings(): void {
  const body = document.getElementById("settingsBody")!;
  const sel = (id: string, opts: [number, string][], v: number) =>
    `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}"${k === v ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  body.innerHTML =
    `<div class="spSection">Sound</div>` +
    row("Music", `<input id="setMusicOn" type="checkbox"${settings.musicOn ? " checked" : ""} />`) +
    row("Music volume", `<input id="setMusicVol" type="range" min="0" max="100" step="5" value="${settings.musicVolume}" /><b id="setMusicVolText">${settings.musicVolume} %</b>`) +
    `<div class="spSection">Interface</div>` +
    row("Interface scale", sel("setUiScale", [[80, "80 %"], [90, "90 %"], [100, "100 %"], [110, "110 %"], [125, "125 %"], [140, "140 %"]], settings.uiScale), "Panels and menus; the map is not scaled") +
    row("Pan at screen edge", `<input id="setEdgePan" type="checkbox"${settings.edgePan ? " checked" : ""} />`, "Move the pointer to an edge of the map to scroll") +
    `<div class="spSection">Game</div>` +
    row("Starting speed", sel("setStartSpeed", [[1, "1 — slowest"], [2, "2"], [3, "3"], [4, "4"], [5, "5 — fastest"]], settings.startSpeed), "For new matches") +
    row("Autosave", sel("setAutosave", [[0, "Off"], [1, "Every month"], [3, "Every 3 months"], [6, "Every 6 months"], [12, "Every year"]], settings.autosaveMonths), "Kept in this browser: Continue on the main menu") +
    `<div class="spSection">Testing</div>` +
    row("Debug mode", `<input id="setDebug" type="checkbox"${settings.debug ? " checked" : ""} />`, "Testing tools on the map: gold, finish buildings, play as another realm… Will be removed.");
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  $<HTMLInputElement>("setMusicOn").addEventListener("change", (e) => setSetting("musicOn", (e.target as HTMLInputElement).checked));
  $<HTMLInputElement>("setMusicVol").addEventListener("input", (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    $("setMusicVolText").textContent = `${v} %`;
    setSetting("musicVolume", v);
  });
  $<HTMLSelectElement>("setUiScale").addEventListener("change", (e) => setSetting("uiScale", Number((e.target as HTMLSelectElement).value)));
  $<HTMLInputElement>("setEdgePan").addEventListener("change", (e) => setSetting("edgePan", (e.target as HTMLInputElement).checked));
  $<HTMLSelectElement>("setStartSpeed").addEventListener("change", (e) => setSetting("startSpeed", Number((e.target as HTMLSelectElement).value)));
  $<HTMLSelectElement>("setAutosave").addEventListener("change", (e) => setSetting("autosaveMonths", Number((e.target as HTMLSelectElement).value)));
  $<HTMLInputElement>("setDebug").addEventListener("change", (e) => setSetting("debug", (e.target as HTMLInputElement).checked));
  applySettings();
}

/** The main menu's quick music button keeps the setting in step. */
export function toggleMusicSetting(): void {
  setSetting("musicOn", !settings.musicOn);
  const box = document.getElementById("setMusicOn") as HTMLInputElement | null;
  if (box) box.checked = settings.musicOn;
}
