// Map-mode bar (v0.3): political, terrain and data modes (population, wealth,
// development, control), bottom-left, with a legend for data modes.
// Hotkey M cycles forward, Shift+M back.
import { MAP_MODES, MAP_MODE_LABEL, type MapMode } from "../render/territoryOverlay";

const KEYS: Record<MapMode, string> = { political: "P", terrain: "T", land: "Land", resources: "Res", markets: "Mkt", food: "Food", soil: "Soil", sites: "Sites", population: "Pop", wealth: "$", development: "Dev", control: "Ctl" };

export function initMapModes(onMode: (m: MapMode) => void): { set(m: MapMode): void; cycle(dir: number): void; current(): MapMode; legend(l: { unit: string; max: number } | null): void } {
  const bar = document.getElementById("modeBtns")!;
  let mode: MapMode = "political";
  const buttons = MAP_MODES.map((m) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "modeBtn";
    // v0.5: the user's map-mode icons next to the short key.
    b.innerHTML = `<img src="${import.meta.env.BASE_URL}icons/mapmodes/${m === "land" ? "land_use" : m === "food" ? "supply" : m}.png" alt="" />${KEYS[m]}`;
    b.title = m === "land"
      ? "Land use map (M to cycle): red towns and temples, grey castles, gold worked fields, pale green fields being cleared, dull green unworked land of a realm, dark unclaimed"
      : m === "resources"
        ? "Resources map (M to cycle): food yellow-green, materials brown, coin metals gold, valuables purple, arcane cyan — brighter where worked; grey: hidden until settled"
        : m === "sites"
        ? "Good sites map (M to cycle): the best spot around with a harbour (blue), a river (teal), ore (grey) or rich soil (green) — towns there grow bigger"
        : `${MAP_MODE_LABEL[m]} map (M to cycle)`;
    b.addEventListener("click", () => set(m));
    bar.appendChild(b);
    return b;
  });
  const set = (m: MapMode) => {
    mode = m;
    buttons.forEach((b, k) => b.classList.toggle("on", MAP_MODES[k] === m));
    onMode(m);
  };
  set(mode);
  const legendEl = document.getElementById("modeLegend")!;
  const maxEl = document.getElementById("modeMax")!;
  let lastLegend = "";
  return {
    set,
    current: () => mode,
    cycle(dir) {
      const k = MAP_MODES.indexOf(mode);
      set(MAP_MODES[(k + dir + MAP_MODES.length) % MAP_MODES.length]!);
    },
    legend(l) {
      const txt = l ? `${Math.round(l.max).toLocaleString("en-US")}${l.unit ? ` ${l.unit}` : ""}+` : "";
      if (txt === lastLegend) return;
      lastLegend = txt;
      legendEl.classList.toggle("hidden", !l);
      maxEl.textContent = txt;
    },
  };
}
