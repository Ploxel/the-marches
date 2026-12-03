// v0.6 Realm Life: decisions (a faction's ultimatum, an event) shown as a modal. The game pauses when a
// new one arrives; "Decide later" hides it (an alert brings it back) until its deadline, when the
// fallback option is taken for you.
import { choicesOf, eventDef, type Choice } from "../sim/game/choices";
import type { Command, GameState } from "../sim/game/types";

const BASE = import.meta.env.BASE_URL;
const seen = new Set<number>();
let shown = -1;
let issue: (cmd: Command) => void = () => undefined;
let pause: () => void = () => undefined;
let stateRef: GameState | null = null;

export function initChoiceModal(hooks: { issue: (cmd: Command) => void; pause: () => void }): void {
  issue = hooks.issue;
  pause = hooks.pause;
  const modal = document.getElementById("choiceModal")!;
  modal.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-opt]");
    if (b && !b.disabled && shown >= 0) {
      issue({ kind: "answerChoice", choice: shown, option: Number(b.dataset.opt) });
      hide();
    }
  });
  document.getElementById("choiceLater")!.addEventListener("click", hide);
}

function hide(): void {
  shown = -1;
  document.getElementById("choiceModal")!.classList.add("hidden");
}

/** True when a decision the player has not seen yet is waiting (the game should pause). */
export function hasNewChoice(state: GameState): boolean {
  return choicesOf(state, state.playerId).some((c) => !seen.has(c.id));
}

export function openChoice(state: GameState, ch?: Choice): void {
  const c = ch ?? choicesOf(state, state.playerId)[0];
  if (!c) return;
  const def = eventDef(c.event);
  if (!def) return;
  stateRef = state;
  seen.add(c.id);
  shown = c.id;
  const days = Math.max(0, c.deadline - state.tick);
  document.getElementById("choiceTitle")!.textContent = def.title(state, c);
  document.getElementById("choiceIcon")!.innerHTML = def.icon ? `<img src="${BASE}icons/${def.icon}.png" alt="" />` : "";
  document.getElementById("choiceText")!.textContent = def.text(state, c);
  document.getElementById("choiceOpts")!.innerHTML = def.options
    .map((o, i) => {
      const why = o.blocked?.(state, c) ?? null;
      const tip = o.tip?.(state, c) ?? "";
      return `<button class="btn choiceOpt" type="button" data-opt="${i}" ${why ? "disabled" : ""}><b>${o.label}</b>${tip ? `<small>${tip}</small>` : ""}${why ? `<small class="why">${why}</small>` : ""}</button>`;
    })
    .join("");
  document.getElementById("choiceDeadline")!.textContent = `Answer within ${days} day${days === 1 ? "" : "s"}; otherwise: ${def.options[def.fallback]?.label ?? "—"}.`;
  document.getElementById("choiceModal")!.classList.remove("hidden");
}

/** Called with the HUD: opens new decisions (pausing the game) and closes ones that are gone. */
export function renderChoices(state: GameState): void {
  if (state.phase !== "play") return;
  const list = choicesOf(state, state.playerId);
  if (shown >= 0 && !list.some((c) => c.id === shown)) hide();
  const fresh = list.find((c) => !seen.has(c.id));
  if (fresh && shown < 0) {
    pause();
    openChoice(state, fresh);
  } else if (shown >= 0 && stateRef === state) {
    // keep the countdown fresh
    const c = list.find((x) => x.id === shown);
    const def = c && eventDef(c.event);
    if (c && def) document.getElementById("choiceDeadline")!.textContent = `Answer within ${Math.max(0, c.deadline - state.tick)} days; otherwise: ${def.options[def.fallback]?.label ?? "—"}.`;
  }
}
