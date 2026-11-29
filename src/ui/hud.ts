// Plain-DOM HUD (UI-01): resource bar, native commit-% slider, AI attitude
// list, invalid-attack error banner, and the match-outcome modal. No
// framework (CLAUDE.md's binding ban), no reactive state library — every
// live value write below uses textContent only, never innerHTML (T-01-14),
// since 01-UI-SPEC.md's grep acceptance criterion locks this in.
import type { GameState, MatchResult } from "../sim/state/GameState";

// 01-UI-SPEC.md Copywriting Contract "Error state" row's auto-dismiss.
const ERROR_DISMISS_MS = 2000;
let errorDismissTimer: ReturnType<typeof setTimeout> | undefined;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`hud.ts: missing #${id} in index.html`);
  return el as T;
}

export function getCommitSliderValue(): number {
  return Number(byId<HTMLInputElement>("commitSlider").value);
}

// 01-UI-SPEC.md Game-World Interaction row: slider track/thumb use the
// accent color only while a non-zero commit % is queued — plain DOM
// `accent-color` covers both track and thumb in one property, no custom
// widget needed (RESEARCH.md Don't Hand-Roll).
function syncCommitSliderAccent(): void {
  const slider = byId<HTMLInputElement>("commitSlider");
  slider.classList.toggle("accent-active", Number(slider.value) > 0);
}

// Wired once at bootstrap (src/main.ts) — the only DOM listeners this module
// owns outside the per-frame renderHud() sync.
export function initHud(): void {
  const slider = byId<HTMLInputElement>("commitSlider");
  slider.addEventListener("input", syncCommitSliderAccent);
  syncCommitSliderAccent(); // reflect the default value=50 immediately

  byId<HTMLButtonElement>("startNewMatchBtn").addEventListener("click", () => {
    // Guarantees a fresh module-level GameState on reload rather than
    // attempting in-place state reset (T-01-16 — avoids stale-closure risk).
    location.reload();
  });
}

export function renderHud(state: GameState): void {
  const playerRealmId = state.playerRealmId;
  const playerRealm = playerRealmId !== undefined ? state.realms.get(playerRealmId) : undefined;

  byId("goldValue").textContent = playerRealm ? String(Math.floor(playerRealm.gold)) : "0";
  byId("populationValue").textContent = playerRealm
    ? String(Math.floor(playerRealm.population))
    : "0";
  byId("armyValue").textContent = playerRealm ? String(Math.floor(playerRealm.army)) : "0";

  const totalTiles = state.tiles.length;
  const ownedTiles =
    playerRealmId !== undefined
      ? state.tiles.filter((tile) => {
          const { owner } = tile;
          return owner === playerRealmId;
        }).length
      : 0;
  const territoryPct = totalTiles > 0 ? Math.round((ownedTiles / totalTiles) * 100) : 0;
  byId("territoryValue").textContent = `${territoryPct}%`;

  const panel = byId("attitudePanel");
  const existingRows = new Map<string, HTMLDivElement>();
  for (const child of Array.from(panel.children)) {
    if (child instanceof HTMLDivElement && child.dataset.realmId) {
      existingRows.set(child.dataset.realmId, child);
    }
  }

  const seen = new Set<string>();
  for (const [realmId, attitude] of state.attitudes) {
    seen.add(realmId);
    const realm = state.realms.get(realmId);
    const name = realm?.name ?? "Unknown Realm";
    const rounded = Math.round(attitude);
    const sign = rounded >= 0 ? "+" : "";
    let row = existingRows.get(realmId);
    if (!row) {
      row = document.createElement("div");
      row.dataset.realmId = realmId;
      row.className = "attitude-row";
      panel.appendChild(row);
    }
    row.textContent = `${name}: ${sign}${rounded}`;
  }
  for (const [realmId, row] of existingRows) {
    if (!seen.has(realmId)) row.remove();
  }
}

// 01-UI-SPEC.md Copywriting Contract "Error state" row's exact locked
// microcopy is passed in by the caller (src/render/input/attackInput.ts) —
// this function only owns the display/auto-dismiss mechanics.
export function showAttackError(message: string): void {
  const banner = byId("errorBanner");
  banner.textContent = message;
  banner.classList.remove("hidden");
  if (errorDismissTimer) clearTimeout(errorDismissTimer);
  errorDismissTimer = setTimeout(() => {
    banner.classList.add("hidden");
  }, ERROR_DISMISS_MS);
}

// Takes the full GameState (rather than a pre-computed realmName/dominancePct
// per the plan's illustrative signature) so the caller in main.ts doesn't
// have to duplicate the winner-lookup/percentage-computation logic this
// function already needs internally — see 01-08-SUMMARY.md's key-decisions.
export function showOutcome(result: MatchResult, state: GameState): void {
  if (!result.ended || result.winnerId === undefined) return;

  const winnerRealm = state.realms.get(result.winnerId);
  const realmName = winnerRealm?.name ?? "Unknown Realm";
  const isPlayerWin = result.winnerId === state.playerRealmId;

  byId("outcomeHeading").textContent = isPlayerWin ? "Victory" : "Defeat";

  let body: string;
  if (result.reason === "elimination") {
    body = `${realmName} eliminated all rivals.`;
  } else {
    const totalTiles = state.tiles.length;
    const ownedTiles = state.tiles.filter((tile) => tile.owner === result.winnerId).length;
    const pct = totalTiles > 0 ? Math.round((ownedTiles / totalTiles) * 100) : 0;
    body = `${realmName} reached ${pct}% of the map.`;
  }
  byId("outcomeBody").textContent = body;

  byId("outcomeModal").classList.remove("hidden");
}
