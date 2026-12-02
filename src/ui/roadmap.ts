// v0.5: the roadmap inside the game (main menu and game menu), next to "What's new".
// Kept by hand: one entry per version, with what is done, in progress and planned.

type Status = "done" | "now" | "next";
interface Step {
  version: string;
  title: string;
  status: Status;
  items: [string, boolean][]; // [text, done]
}

export const ROADMAP: Step[] = [
  {
    version: "v0.1 – v0.3",
    title: "Foundations",
    status: "done",
    items: [
      ["One continent from Azgaar, realms, armies, battles, sieges, diplomacy", true],
      ["Living towns, population, rivers, hand-built roads", true],
      ["Clock and calendar, seasons and weather, map modes, saves, menus and HUD", true],
    ],
  },
  {
    version: "v0.4",
    title: "Cells and the army",
    status: "done",
    items: [
      ["33,000 cells (one per map cell), counties born with towns, duchies you name", true],
      ["Towns spaced apart, castles that shield land, worked land by hand", true],
      ["Levies vs professional troops, navy, sieges, hourly battles", true],
    ],
  },
  {
    version: "v0.4.1",
    title: "Food, trade and supply — and bug fixes",
    status: "done",
    items: [
      ["Slow realistic growth, war damage, refugees, siege hunger", true],
      ["Markets and prices by scarcity; food in granaries, realm stores and the market, with famine", true],
      ["Caravans between markets by land and sea, closed by war; tracks worn into roads", true],
      ["Armies carry food: supply lines, foraging, starving", true],
      ["Court, garrisons and buildings cost upkeep", true],
      ["Coin: mint or sell bullion, inflation; mines run out, prospecting", true],
      ["A bolder AI that wars across the wilds and seizes chances", true],
      ["Kingdom and empire titles; vassals on the map; alerts; redesigned windows", true],
      ["Settings: music volume, interface scale, autosave, edge pan", true],
      ["Names for 23 peoples: people, families, places, mottos, arms", true],
      ["Bug fixes from the debug session; the simulation runs about twice as fast", true],
    ],
  },
  {
    version: "v0.4.2",
    title: "Your world, your size",
    status: "done",
    items: [
      ["Choose how many kingdoms (0–24) and minor lords (0–400) a new game has", true],
      ["Names and colours for any number of realms", true],
    ],
  },
  {
    version: "v0.5",
    title: "The land and its weather",
    status: "done",
    items: [
      ["Improve the land: orchards, vineyards, fisheries, pastures, lumber camps, quarries, mines, apiaries, hunting lodges", true],
      ["Two goods from one cell; improvements burned in war", true],
      ["Droughts that cut harvests; passes shut by snow; rivers in flood", true],
      ["Lightning in storms, weather signs on the map, alerts", true],
    ],
  },
  {
    version: "v0.6",
    title: "Land and buildings",
    status: "now",
    items: [
      ["One building per cell, cities spreading over cells", false],
      ["Organic borders: influence of towns and castles, not only settlers", false],
      ["Colonist ships", false],
      ["\"Kingdoms\" scenario: fixed realms with dukes and counts — play at any rank, vassal wars and independence", false],
      ["Goods produced in towns from the land's resources", false],
    ],
  },
  {
    version: "v0.7",
    title: "War and diplomacy",
    status: "next",
    items: [
      ["Coalitions, marriages, fog of war", false],
      ["Mercenaries, unit visuals, richer peace deals", false],
    ],
  },
  {
    version: "v0.8",
    title: "Society and dynasty",
    status: "next",
    items: [
      ["Succession and heirs, your own character", false],
      ["Revolts, famine and plague, faith, laws and estates", false],
    ],
  },
  {
    version: "v0.9",
    title: "Multiplayer prototype",
    status: "next",
    items: [
      ["A small server running this same simulation for a handful of players", false],
      ["Offline presence: your realm run by an AI steward, Home Anchoring, \"while you were away\"", false],
    ],
  },
  {
    version: "v1.0 +",
    title: "The world",
    status: "next",
    items: [
      ["Many fixed kingdoms with their own lore — roleplay between realms over .io expansion", false],
      ["More continents: the whole planet", false],
      ["Races that each play differently; mythic beasts; mana", false],
      ["The persistent MMO world on a dedicated server", false],
    ],
  },
];

const LABEL: Record<Status, string> = { done: "Done", now: "In progress", next: "Planned" };

export function roadmapHtml(): string {
  return `<div class="rmList">${ROADMAP.map(
    (s) => `<div class="rmStep ${s.status}"><div class="rmDot"></div><div class="rmBody">
      <div class="rmHead"><b>${s.version}</b> ${s.title}<span class="rmTag">${LABEL[s.status]}</span></div>
      <ul>${s.items.map(([t, done]) => `<li class="${done ? "ok" : ""}">${done ? "✓" : "○"} ${t}</li>`).join("")}</ul>
    </div></div>`,
  ).join("")}</div>`;
}
