// Unit catalogue (v0.4): the long list of troops the world will field. Culture and race will define
// most units in the future, so nearly everything here is a placeholder (`active: false`): it is design
// data, not yet recruitable. Only the generic types in units.ts are in play. Stats use the same scale as
// units.ts (per man; a levy is damage 8 / toughness 8 / discipline 0.85) so they can be switched on later.
//
// Families: levy, infantry, ranged, cavalry, siege, beast (trained beasts in an army), magic.
// Mythic beasts that roam the map on their own (a dragon nobody owns…) are in MYTHIC_BEASTS below.

export type UnitFamily = "levy" | "infantry" | "ranged" | "cavalry" | "siege" | "beast" | "magic";
export type Race = "human" | "elf" | "dwarf" | "orc" | "goblin" | "halfling" | "giantkin" | "beastfolk";

export interface UnitDef {
  id: string;
  label: string;
  family: UnitFamily;
  /** Who fields it: a race, and optionally a culture group within it. */
  race: Race;
  culture?: string;
  damage: number;
  toughness: number;
  discipline: number;
  /** km per day */
  speed: number;
  /** men (or beasts) per regiment */
  size: number;
  shock?: number;
  ranged?: boolean;
  flying?: boolean;
  /** Siege progress per crew (engines, sappers, giants). */
  siege?: number;
  cost: number;
  upkeep: number;
  /** Recruitable today? Everything else waits for cultures and races. */
  active: boolean;
  blurb: string;
}

const u = (d: Omit<UnitDef, "active"> & { active?: boolean }): UnitDef => ({ active: false, ...d });

export const UNIT_CATALOG: UnitDef[] = [
  // ---- In play (generic, any human realm) ----
  u({ id: "spearmen", label: "Spearmen", family: "infantry", race: "human", damage: 10, toughness: 11, discipline: 1, speed: 20, size: 100, cost: 150, upkeep: 2.6, active: true, blurb: "Hold the line; the bane of horsemen." }),
  u({ id: "heavyInfantry", label: "Heavy Infantry", family: "infantry", race: "human", damage: 14, toughness: 12, discipline: 1.05, speed: 18, size: 100, cost: 180, upkeep: 3.2, active: true, blurb: "Armoured foot." }),
  u({ id: "archers", label: "Archers", family: "ranged", race: "human", damage: 12, toughness: 5, discipline: 1, speed: 20, size: 100, ranged: true, cost: 110, upkeep: 2, active: true, blurb: "Shoot over the line." }),
  u({ id: "lightCavalry", label: "Light Cavalry", family: "cavalry", race: "human", damage: 12, toughness: 8, discipline: 1, speed: 34, size: 100, shock: 0.5, cost: 140, upkeep: 2.6, active: true, blurb: "Fast raiders and pursuers." }),
  u({ id: "heavyCavalry", label: "Mounted Sergeants", family: "cavalry", race: "human", damage: 22, toughness: 11, discipline: 1.05, speed: 28, size: 100, shock: 1, cost: 280, upkeep: 5, active: true, blurb: "Armoured horse of common birth." }),
  u({ id: "knights", label: "Knights", family: "cavalry", race: "human", damage: 19, toughness: 10, discipline: 1.15, speed: 26, size: 50, shock: 1.5, cost: 400, upkeep: 7.5, active: true, blurb: "Noble lances." }),
  u({ id: "siegeEngines", label: "Siege Engines", family: "siege", race: "human", damage: 2, toughness: 4, discipline: 0.9, speed: 12, size: 25, siege: 0.4, cost: 220, upkeep: 3, active: true, blurb: "Trebuchets and crews." }),

  // ---- Human cultures (placeholders) ----
  u({ id: "longbowmen", label: "Longbowmen", family: "ranged", race: "human", culture: "highland", damage: 16, toughness: 6, discipline: 1.05, speed: 20, size: 100, ranged: true, cost: 160, upkeep: 2.6, blurb: "Yeomen trained from boyhood; deadly at range." }),
  u({ id: "crossbowmen", label: "Crossbowmen", family: "ranged", race: "human", culture: "mercantile", damage: 15, toughness: 8, discipline: 1, speed: 18, size: 100, ranged: true, cost: 150, upkeep: 2.4, blurb: "Pierce armour; slow to reload." }),
  u({ id: "pikemen", label: "Pike Square", family: "infantry", race: "human", culture: "mountain", damage: 11, toughness: 13, discipline: 1.1, speed: 18, size: 100, cost: 170, upkeep: 2.8, blurb: "A hedge of steel no horse will charge." }),
  u({ id: "huscarls", label: "Huscarls", family: "infantry", race: "human", culture: "northern", damage: 18, toughness: 13, discipline: 1.1, speed: 18, size: 100, cost: 230, upkeep: 4, blurb: "Axe-bearing household warriors." }),
  u({ id: "horseArchers", label: "Horse Archers", family: "cavalry", race: "human", culture: "steppe", damage: 13, toughness: 8, discipline: 1, speed: 40, size: 100, ranged: true, shock: 0.3, cost: 200, upkeep: 3.2, blurb: "Ride, shoot, wheel away." }),
  u({ id: "camelRiders", label: "Camel Riders", family: "cavalry", race: "human", culture: "desert", damage: 14, toughness: 10, discipline: 1, speed: 30, size: 100, shock: 0.6, cost: 180, upkeep: 2.8, blurb: "Horses shy from them; at home in the sands." }),
  u({ id: "jungleSkirmishers", label: "Skirmishers", family: "infantry", race: "human", culture: "tropical", damage: 11, toughness: 6, discipline: 0.95, speed: 22, size: 100, cost: 110, upkeep: 1.8, blurb: "Javelins and ambush; break heavy foot in the trees." }),
  u({ id: "marines", label: "Sea Raiders", family: "infantry", race: "human", culture: "coastal", damage: 15, toughness: 10, discipline: 1, speed: 20, size: 100, cost: 170, upkeep: 2.8, blurb: "Land from ships and strike before the levies gather." }),
  u({ id: "templars", label: "Holy Order Knights", family: "cavalry", race: "human", culture: "faith", damage: 21, toughness: 12, discipline: 1.25, speed: 25, size: 50, shock: 1.6, cost: 480, upkeep: 8, blurb: "Warrior monks sworn to the faith." }),
  u({ id: "cataphracts", label: "Cataphracts", family: "cavalry", race: "human", culture: "imperial", damage: 20, toughness: 14, discipline: 1.15, speed: 22, size: 50, shock: 1.8, cost: 520, upkeep: 9, blurb: "Man and horse in mail." }),
  u({ id: "mercenaryCompany", label: "Free Company", family: "infantry", race: "human", damage: 15, toughness: 12, discipline: 1, speed: 20, size: 100, cost: 260, upkeep: 4.5, blurb: "Sellswords: good, expensive, loyal to the purse." }),

  // ---- Elves ----
  u({ id: "elfWardens", label: "Forest Wardens", family: "ranged", race: "elf", damage: 18, toughness: 6, discipline: 1.15, speed: 24, size: 100, ranged: true, cost: 220, upkeep: 3.5, blurb: "Archers who never miss beneath the leaves." }),
  u({ id: "elfBladedancers", label: "Bladedancers", family: "infantry", race: "elf", damage: 20, toughness: 8, discipline: 1.2, speed: 24, size: 100, cost: 260, upkeep: 4, blurb: "Fast and lethal; light on armour." }),
  u({ id: "elfStagRiders", label: "Stag Riders", family: "cavalry", race: "elf", damage: 16, toughness: 9, discipline: 1.15, speed: 36, size: 50, shock: 0.8, cost: 300, upkeep: 4.5, blurb: "Riders of the great stags." }),
  u({ id: "elfSpellweavers", label: "Spellweavers", family: "magic", race: "elf", damage: 25, toughness: 4, discipline: 1.1, speed: 22, size: 20, ranged: true, cost: 400, upkeep: 6, blurb: "Mages of the old forests (needs mana)." }),

  // ---- Dwarves ----
  u({ id: "dwarfIronguard", label: "Ironguard", family: "infantry", race: "dwarf", damage: 14, toughness: 18, discipline: 1.25, speed: 14, size: 100, cost: 260, upkeep: 4, blurb: "A wall of iron; slow but unbreakable." }),
  u({ id: "dwarfThunderers", label: "Thunderers", family: "ranged", race: "dwarf", damage: 18, toughness: 10, discipline: 1.15, speed: 14, size: 100, ranged: true, cost: 260, upkeep: 4, blurb: "Black powder long before anyone else." }),
  u({ id: "dwarfSappers", label: "Sappers", family: "siege", race: "dwarf", damage: 6, toughness: 10, discipline: 1.1, speed: 14, size: 50, siege: 0.8, cost: 280, upkeep: 3.5, blurb: "Tunnel under any wall." }),
  u({ id: "dwarfBoarRiders", label: "Boar Riders", family: "cavalry", race: "dwarf", damage: 16, toughness: 14, discipline: 1.15, speed: 22, size: 50, shock: 1.2, cost: 300, upkeep: 5, blurb: "Short legs, hard tusks." }),

  // ---- Orcs and goblins ----
  u({ id: "orcWarband", label: "Orc Warband", family: "infantry", race: "orc", damage: 16, toughness: 12, discipline: 0.85, speed: 22, size: 100, cost: 120, upkeep: 2, blurb: "Brutal and many; quick to rout when losing." }),
  u({ id: "orcWolfRiders", label: "Wolf Riders", family: "cavalry", race: "orc", damage: 14, toughness: 9, discipline: 0.9, speed: 38, size: 100, shock: 0.7, cost: 170, upkeep: 2.8, blurb: "Raiders on great wolves." }),
  u({ id: "goblinSwarm", label: "Goblin Swarm", family: "levy", race: "goblin", damage: 5, toughness: 4, discipline: 0.7, speed: 22, size: 200, cost: 40, upkeep: 0.8, blurb: "Endless, cowardly, everywhere." }),
  u({ id: "goblinSlingers", label: "Goblin Slingers", family: "ranged", race: "goblin", damage: 7, toughness: 4, discipline: 0.75, speed: 22, size: 200, ranged: true, cost: 60, upkeep: 1, blurb: "Stones from every bush." }),

  // ---- Halflings, giantkin, beastfolk ----
  u({ id: "halflingSlingers", label: "Shire Slingers", family: "ranged", race: "halfling", damage: 9, toughness: 5, discipline: 1, speed: 18, size: 100, ranged: true, cost: 90, upkeep: 1.4, blurb: "Unseen until it is too late." }),
  u({ id: "ogreBrutes", label: "Ogre Brutes", family: "infantry", race: "giantkin", damage: 60, toughness: 45, discipline: 0.9, speed: 18, size: 10, shock: 2, cost: 400, upkeep: 7, blurb: "Each worth a dozen men; eats like thirty." }),
  u({ id: "hillGiants", label: "Hill Giants", family: "siege", race: "giantkin", damage: 120, toughness: 90, discipline: 0.8, speed: 16, size: 3, siege: 0.6, cost: 600, upkeep: 10, blurb: "Throw boulders at walls and men alike." }),
  u({ id: "minotaurs", label: "Minotaurs", family: "infantry", race: "beastfolk", damage: 40, toughness: 30, discipline: 0.9, speed: 22, size: 20, shock: 2.2, cost: 450, upkeep: 7, blurb: "Charging horns of the labyrinths." }),
  u({ id: "centaurs", label: "Centaur Archers", family: "cavalry", race: "beastfolk", damage: 18, toughness: 12, discipline: 1, speed: 40, size: 50, ranged: true, shock: 0.6, cost: 320, upkeep: 5, blurb: "Horse and bowman in one body." }),

  // ---- Beasts in armies, and magic ----
  u({ id: "warElephants", label: "War Elephants", family: "beast", race: "human", culture: "tropical", damage: 80, toughness: 60, discipline: 0.9, speed: 18, size: 10, shock: 2.5, cost: 600, upkeep: 10, blurb: "Terror of horses; dangerous to both sides when panicked." }),
  u({ id: "griffinRiders", label: "Griffin Riders", family: "beast", race: "human", culture: "mountain", damage: 35, toughness: 20, discipline: 1.15, speed: 80, size: 10, flying: true, shock: 1.5, cost: 900, upkeep: 14, blurb: "Fly over rivers and walls." }),
  u({ id: "wyvernRiders", label: "Wyvern Riders", family: "beast", race: "orc", damage: 45, toughness: 25, discipline: 1, speed: 90, size: 10, flying: true, shock: 2, cost: 1000, upkeep: 16, blurb: "Venom from the sky." }),
  u({ id: "battleMages", label: "Battle Mages", family: "magic", race: "human", damage: 30, toughness: 4, discipline: 1.05, speed: 20, size: 10, ranged: true, cost: 500, upkeep: 8, blurb: "Fire and storm on command (needs mana)." }),
  u({ id: "warPriests", label: "War Priests", family: "magic", race: "human", culture: "faith", damage: 6, toughness: 8, discipline: 1.2, speed: 20, size: 20, cost: 300, upkeep: 5, blurb: "Steady the line; heal the wounded (morale, needs mana)." }),
];

/** Beasts that roam the map on their own: no realm owns them. Placeholders for monster lairs and hunts. */
export interface MythicBeast {
  id: string;
  label: string;
  /** Azgaar biome ids where its lairs can be. */
  lairBiomes: number[];
  /** Roams this far from its lair (km). */
  range: number;
  /** Fighting strength as an equivalent number of levies. */
  levyEquivalent: number;
  flying?: boolean;
  sea?: boolean;
  /** What it does when it roams: raid livestock, burn holdings, sink ships, demand tribute… */
  behaviour: string;
  /** Reward for slaying it. */
  reward: string;
}

export const MYTHIC_BEASTS: MythicBeast[] = [
  { id: "dragon", label: "Elder Dragon", lairBiomes: [11, 9], range: 600, levyEquivalent: 20000, flying: true, behaviour: "Sleeps for years, then burns a county and carries off its gold.", reward: "Its hoard, and a legend for your dynasty." },
  { id: "wyvern", label: "Wyvern", lairBiomes: [1, 2, 11], range: 250, levyEquivalent: 1500, flying: true, behaviour: "Takes herds; poisons wells.", reward: "Venom for alchemists; prestige." },
  { id: "griffin", label: "Griffin", lairBiomes: [11, 6], range: 200, levyEquivalent: 800, flying: true, behaviour: "Hunts horses; nests can be tamed.", reward: "Eggs: griffin riders." },
  { id: "troll", label: "Troll Clan", lairBiomes: [9, 10, 6], range: 120, levyEquivalent: 1200, behaviour: "Raids villages after dark; turns to stone at dawn.", reward: "Safe roads, grateful peasants." },
  { id: "giant", label: "Mountain Giant", lairBiomes: [11, 10], range: 150, levyEquivalent: 2500, behaviour: "Blocks passes; throws boulders at caravans.", reward: "An open pass." },
  { id: "basilisk", label: "Basilisk", lairBiomes: [1, 12], range: 80, levyEquivalent: 600, behaviour: "Turns travellers to stone; roads empty.", reward: "Trade returns." },
  { id: "wargs", label: "Warg Pack", lairBiomes: [9, 6, 4], range: 200, levyEquivalent: 400, behaviour: "Hunts livestock and stragglers of armies.", reward: "Pelts; safe herds." },
  { id: "kraken", label: "Kraken", lairBiomes: [0], range: 800, levyEquivalent: 5000, sea: true, behaviour: "Drags ships under in deep water.", reward: "Safe sea lanes." },
  { id: "seaSerpent", label: "Sea Serpent", lairBiomes: [0], range: 500, levyEquivalent: 1500, sea: true, behaviour: "Hunts fishing fleets along the coasts.", reward: "Fishing returns." },
  { id: "wraiths", label: "Barrow Wraiths", lairBiomes: [12, 10], range: 60, levyEquivalent: 900, behaviour: "Haunt old battlefields; armies there lose morale.", reward: "Grave goods; the dead rest." },
];
