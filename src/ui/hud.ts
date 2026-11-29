// DOM HUD in Crownage's layout: realm card + leaderboard (top-left), hover
// card (top-centre), clock/speed (top-right), control bar (bottom-centre),
// live attacks above it, event feed (bottom-right), toasts and end screen.
import { armyUpkeep, atWar, maxTroops, settlementCost, troopGrowth } from "../sim/game/economy";
import type { GameState } from "../sim/game/types";
import { DAYS_PER_MONTH, formatDate } from "../sim/game/calendar";
import { formatCount } from "../render/labels";
import { advantage, armiesOf, availableLevies, maxArmies } from "../sim/game/armies";
import { regimentCap, regimentsOfRealm } from "../sim/game/actions";
import { regimentsOf } from "../sim/game/armyUnits";
import { charactersOf } from "../sim/game/characters";
import { TRAITS, UNITS } from "../sim/game/units";

export interface HudHandlers {
  onSpeed(speed: number): void;
  onRatio(ratio: number): void;
  onSettleToggle(): void;
  onRaise(): void;
  onDisband(): void;
  onMenAtArms(): void;
  onAssignCommander(army: number, character: number): void;
  onRestart(): void;
}

const STATE_TEXT: Record<string, string> = {
  gathering: "Gathering levies…",
  idle: "Holding position",
  moving: "On the march",
  battle: "In battle!",
  siege: "Besieging",
  routed: "Routed — fleeing home",
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const FEED_SIZE = 6;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let lbOpen = true;
let feedSeen = 0;

export function initHud(h: HudHandlers): void {
  document.querySelectorAll<HTMLButtonElement>(".speedBtn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll(".speedBtn").forEach((o) => o.classList.remove("on"));
      b.classList.add("on");
      h.onSpeed(Number(b.dataset.speed));
    });
  });
  const slider = $<HTMLInputElement>("ratioSlider");
  slider.addEventListener("input", () => h.onRatio(Number(slider.value) / 100));
  $("settleBtn").addEventListener("click", () => h.onSettleToggle());
  $("raiseBtn").addEventListener("click", () => h.onRaise());
  $("disbandBtn").addEventListener("click", () => h.onDisband());
  $("maaBtn").addEventListener("click", () => h.onMenAtArms());
  $<HTMLSelectElement>("armyCmd").addEventListener("change", (e) => {
    const sel = e.target as HTMLSelectElement;
    h.onAssignCommander(Number(sel.dataset.army), Number(sel.value));
  });
  $("restartBtn").addEventListener("click", () => h.onRestart());
  $("lbToggle").addEventListener("click", () => {
    lbOpen = !lbOpen;
    $("leaderboard").classList.toggle("hidden", !lbOpen);
    $("lbToggle").textContent = lbOpen ? "LEADERBOARD ▾" : "LEADERBOARD ▸";
  });
}

export function resetHud(): void {
  feedSeen = 0;
  $("feed").innerHTML = "";
  $("outcome").classList.add("hidden");
  $("spawnToast").classList.remove("hidden");
}

export function setSpeedDisplay(speed: number): void {
  document.querySelectorAll<HTMLButtonElement>(".speedBtn").forEach((b) => {
    b.classList.toggle("on", Number(b.dataset.speed) === speed);
  });
}

export function setRatioDisplay(ratio: number): void {
  $<HTMLInputElement>("ratioSlider").value = String(Math.round(ratio * 100));
}

export function showToast(message: string): void {
  const t = $("toast");
  t.textContent = message;
  t.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2200);
}

const signed = (n: number) => (n >= 0 ? `+${n.toFixed(1)}` : n.toFixed(1));

export function renderHud(state: GameState, ratio: number, settleMode: boolean, selectedArmy = 0): void {
  const player = state.realms[state.playerId]!;
  const land = state.map.landCount;

  $("spawnToast").classList.toggle("hidden", state.phase !== "spawn");
  $("clock").textContent = formatDate(state.tick);

  // Realm card + leaderboard
  $("realmBanner").style.background = hex(player.color);
  $("realmName").textContent = player.name;
  const ranked = state.realms
    .filter((r) => r && r.id !== 0 && r.alive && r.kind !== "minor")
    .sort((a, b) => b.tiles - a.tiles);
  const rank = ranked.findIndex((r) => r.id === player.id) + 1;
  $("realmRank").textContent = player.alive ? `Kingdom · Rank #${rank} of ${ranked.length}` : state.phase === "spawn" ? "Unfounded" : "Fallen";
  if (lbOpen) {
    const all = state.realms.filter((r) => r && r.id !== 0 && r.alive).sort((a, b) => b.tiles - a.tiles);
    const top = all.slice(0, 8);
    if (player.alive && !top.includes(player)) top[7] = player;
    $("leaderboard").innerHTML =
      `<tr><td class="num">#</td><td>Realm</td><td class="num">Land</td><td class="num">Pop</td></tr>` +
      top
        .map(
          (r) =>
            `<tr class="${r.id === player.id ? "me" : ""}"><td class="num">${all.indexOf(r) + 1}</td><td><span class="swatch" style="background:${hex(r.color)}"></span>${r.name}</td><td class="num">${((r.tiles / land) * 100).toFixed(1)}%</td><td class="num">${formatCount(r.troops)}</td></tr>`,
        )
        .join("");
  }

  // Control bar
  $("controlBar").classList.toggle("hidden", !player.alive);
  const cap = maxTroops(player);
  $("goldValue").textContent = formatCount(Math.floor(player.gold));
  const net = player.income - player.upkeep;
  $("goldRate").textContent = player.alive ? `${signed(net)}/mo` : "";
  $("goldRate").style.color = net < 0 ? "var(--red)" : "";
  $("goldValue").style.color = player.gold < 0 ? "var(--red)" : "";
  $("goldStat").title =
    `Income ${player.income.toFixed(1)}/month (tax + land, admin efficiency)\n` +
    `Army upkeep −${player.upkeep.toFixed(1)}/month (more far from your settlements)\n` +
    (player.gold < 0 ? "In debt: armies lose morale and desert, fight at ×0.9" : "Solvent: armies fight at ×1.1");
  $("popFill").style.width = `${Math.min(100, (player.troops / cap) * 100)}%`;
  $("popText").textContent = `${formatCount(player.troops)} / ${formatCount(cap)}`;
  const war = player.alive && atWar(state, player);
  const growth = player.alive ? troopGrowth(player, war) * DAYS_PER_MONTH : 0;
  $("popRate").textContent = `${growth >= 0 ? "+" : ""}${formatCount(growth)}/mo${war ? " · war" : ""}`;
  $("ratioText").textContent = `${Math.round(ratio * 100)}%`;
  $("attackTroops").textContent = formatCount(Math.floor(player.troops * ratio));
  const cost = settlementCost(player);
  $("settleCost").textContent = `${cost} gold`;
  const btn = $<HTMLButtonElement>("settleBtn");
  btn.disabled = state.phase !== "play" || player.gold < cost;
  btn.classList.toggle("active", settleMode);
  const fielded = armiesOf(state, player.id).length;
  const cap2 = maxArmies(player);
  $("raiseInfo").textContent = `${fielded}/${cap2} · ${formatCount(availableLevies(state, player.id))} levies`;
  $("raiseBtn").title = "Call up levies and men-at-arms (R raises at the settlement nearest the cursor)";
  $("maaInfo").textContent = `${regimentsOfRealm(state, player.id).length}/${regimentCap(state, player)} regiments`;
  $<HTMLButtonElement>("raiseBtn").disabled = state.phase !== "play" || fielded >= cap2;

  // Selected army
  const army = state.armies.find((a) => a.id === selectedArmy);
  $("armyPanel").classList.toggle("hidden", !army);
  if (army) {
    const owner = state.realms[army.owner]!;
    $("armyBanner").style.background = hex(owner.color);
    $("armyName").textContent = `Army of ${owner.name}`;
    $("armyState").textContent = STATE_TEXT[army.state] ?? army.state;
    $("armyMen").textContent = formatCount(army.size);
    const counts = new Map<string, number>();
    for (const r of regimentsOf(state, army)) counts.set(UNITS[r.type].label, (counts.get(UNITS[r.type].label) ?? 0) + r.size);
    $("armyComp").innerHTML =
      (army.levies >= 1 ? `<span class="tag">Levies ${formatCount(army.levies)}</span>` : "") +
      [...counts].map(([k, v]) => `<span class="tag">${k} ${Math.round(v)}</span>`).join("");
    const cmdSel = $<HTMLSelectElement>("armyCmd");
    const options = charactersOf(state, army.owner).filter((c) => !c.army || c.army === army.id);
    const sig = `${army.id}:${army.commander}:${options.map((c) => c.id).join(",")}`;
    if (cmdSel.dataset.sig !== sig) {
      cmdSel.dataset.sig = sig;
      cmdSel.dataset.army = String(army.id);
      cmdSel.innerHTML = `<option value="0">None</option>` +
        options.map((c) => `<option value="${c.id}" ${c.id === army.commander ? "selected" : ""} title="${TRAITS[c.trait]}">${c.name} — Martial ${c.martial}, ${c.trait}</option>`).join("");
    }
    cmdSel.disabled = army.owner !== state.playerId;
    $("armyAdv").textContent = `+${advantage(state, army)}`;
    $("armyAdv").title = "Commander martial + terrain + traits. Each point of advantage over the enemy is +3 % damage.";
    $("armyUpkeep").textContent = `${armyUpkeep(state, army).toFixed(1)} gold/mo`;
    $("armyMorale").style.width = `${Math.round(army.morale * 100)}%`;
  }

  // Live attacks
  const mine = state.attacks.filter((a) => a.attacker === player.id || a.target === player.id);
  $("attackList").innerHTML = mine
    .map((a) => {
      const incoming = a.target === player.id;
      const other = incoming ? state.realms[a.attacker]! : a.target ? state.realms[a.target]! : null;
      const label = other ? other.name : "Open land";
      return `<span class="atk ${incoming ? "incoming" : ""}">${incoming ? "⚠" : "⚔"} ${label} · ${formatCount(a.troops)}</span>`;
    })
    .join("");

  // Event feed (newest on top)
  if (state.events.length > feedSeen) {
    feedSeen = state.events.length;
    const relevant = state.events.slice(-FEED_SIZE).reverse();
    $("feed").innerHTML = relevant
      .map((e) => `<div class="ev ${e.kind}"><span class="swatch" style="background:${hex(state.realms[e.realm]?.color ?? 0x888888)}"></span>${e.text}</div>`)
      .join("");
  }

  // Outcome
  if (state.result && $("outcome").classList.contains("hidden")) {
    const winner = state.realms[state.result.winner];
    $("outcomeTitle").textContent = state.result.playerWon ? "Victory" : "Defeat";
    $("outcomeBody").textContent = state.result.playerWon
      ? state.result.reason === "dominance"
        ? "Your banner flies over most of the land."
        : "Every rival kingdom has fallen."
      : `${winner?.name ?? "A rival"} has taken your lands.`;
    $("outcome").classList.remove("hidden");
  }
}

export function renderHover(state: GameState, realmId: number): void {
  const card = $("hoverCard");
  const realm = realmId ? state.realms[realmId] : undefined;
  if (!realm || !realm.alive) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  $("hoverBanner").style.background = hex(realm.color);
  $("hoverName").textContent = realm.name;
  const kind = realm.kind === "minor" ? "Minor polity" : realm.kind === "player" ? "Your kingdom" : "Kingdom";
  const att =
    realm.kind === "kingdom"
      ? ` · <b>${realm.attitude >= 20 ? "Friendly" : realm.attitude <= -20 ? "Hostile" : "Wary"}</b>`
      : "";
  $("hoverStats").innerHTML =
    `<span>${kind}${att}</span><span>Pop <b>${formatCount(realm.troops)}</b></span><span>Land <b>${((realm.tiles / state.map.landCount) * 100).toFixed(1)}%</b></span>`;
}
