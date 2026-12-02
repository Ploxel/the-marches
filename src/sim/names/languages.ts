// Naming languages of Astrenne (v0.5; user 2026-12-02): our own sound rules per culture and race, not
// copied lists. Each language has its sounds (onsets, vowels, codas), how words end for men and women,
// the pieces of its place names (with their meanings, in English, so names can be glossed), how houses
// and clans are named, and the words its mottos are made of. Cultures are placeholders until the lore
// names them; races follow .planning/ECONOMY-RACES-PLAN.md (no gnomes, beastfolk, lizardfolk, merfolk).

export type Race = "human" | "elf" | "dwarf" | "orc" | "goblin" | "halfling" | "drow";
export type Gender = "male" | "female";

export interface Language {
  id: string;
  race: Race;
  /** Working name until the lore gives one. */
  label: string;
  blurb: string;
  /** Sounds of a syllable; a word is onset + vowel (+ coda), one to `syllables` times. */
  onsets: string[];
  vowels: string[];
  codas: string[];
  /** Syllables in a given name before its ending: [min, max]. */
  syllables: [number, number];
  /** Chance a syllable keeps its coda (inside the word). */
  codaChance: number;
  endings: Record<Gender, string[]>;
  /** Place names: a root (made of sounds, or one of these) and a suffix with a meaning. */
  placeRoots: string[];
  placeSuffixes: [string, string][]; // [suffix, meaning]
  /** House and clan names. */
  house: { style: "of" | "compound" | "clan" | "house"; first?: string[]; second?: string[] };
  /** Ruler epithets (the Bold). */
  epithets: string[];
  /** Mottos: templates with {slot} words from `words`. */
  mottos: string[];
  words: Record<string, string[]>;
  /** Letter runs this language never allows (checked after building a word). */
  avoid?: RegExp;
}

const COMMON_AVOID = /(.)\1\1|[^aeiouy]{4}|^[^aeiouy]{3}|q(?!u)|[aeiou]{3}/i;

export const LANGUAGES: Language[] = [
  {
    id: "marcher", race: "human", label: "Marcher", blurb: "The heartland folk of Sundermark: farmers, knights and market towns.",
    onsets: ["b", "br", "c", "d", "dr", "ed", "g", "gr", "h", "l", "m", "r", "s", "st", "th", "w", "wy", "al", "os", "ae"],
    vowels: ["a", "e", "i", "o", "y", "ea", "ae"],
    codas: ["", "", "n", "r", "l", "d", "m", "th", "rd", "ld"],
    syllables: [1, 2], codaChance: 0.45,
    endings: { male: ["ric", "win", "mund", "bert", "wald", "red", "ard", "en", "ald", "ston"], female: ["wyn", "a", "ith", "gyth", "ild", "ena", "ra", "flaed", "burh", "e"] },
    placeRoots: ["Ash", "Brom", "Cal", "Dun", "Eld", "Fen", "Gar", "Hol", "Kel", "Lor", "Mar", "Nor", "Oak", "Pen", "Ros", "Stan", "Thorn", "Wen", "Ald", "Bel", "Elm", "Glen", "Hart", "Lyn", "Mor", "Rav", "Sel", "Tarn", "Wyn", "Brae", "Dal", "Salt", "Kings", "Mill", "Red", "Wolf"],
    placeSuffixes: [["ford", "river crossing"], ["wick", "trading place"], ["ham", "homestead"], ["dale", "valley"], ["mere", "lake"], ["ton", "farmstead"], ["holt", "wood"], ["stead", "place"], ["bury", "fort"], ["moor", "moorland"], ["field", "open land"], ["combe", "hollow"], ["lea", "clearing"], ["haven", "harbour"], ["march", "borderland"], ["gate", "pass"], ["watch", "lookout"], ["fell", "high hill"], ["brook", "stream"], ["barrow", "burial mound"], ["thorpe", "hamlet"], ["well", "spring"], ["ridge", "ridge"], ["ness", "headland"], ["wold", "upland"]],
    house: { style: "of" },
    epithets: ["the Bold", "the Just", "the Fair", "the Elder", "the Younger", "the Lame", "the Pious", "the Stern", "the Builder", "Oakheart", "the Unready", "the Wise", "Longshanks", "the Generous", "the Black"],
    mottos: ["{Virtue} and {Virtue}", "By {thing} and {thing}", "We hold the {land}", "{Virtue} before {vice}", "Our {thing} endures", "Steadfast in {season}", "The {beast} keeps faith", "From {land} to {land}"],
    words: {
      Virtue: ["Faith", "Honour", "Duty", "Courage", "Mercy", "Justice", "Patience", "Truth", "Loyalty"],
      vice: ["pride", "gold", "fear", "comfort", "glory"],
      thing: ["plough", "sword", "oath", "hearth", "harvest", "banner", "shield", "bread"],
      land: ["march", "ford", "field", "hill", "border", "vale", "river"],
      season: ["winter", "storm", "famine", "war", "darkness"],
      beast: ["hound", "stag", "boar", "falcon", "bear", "ox"],
    },
  },
  {
    id: "northman", race: "human", label: "Northfolk", blurb: "Hard people of the cold coasts and fjords: seafarers and raiders.",
    onsets: ["b", "bj", "d", "e", "f", "g", "h", "hr", "k", "l", "r", "s", "sk", "sv", "t", "th", "u", "v", "y", "ra", "si", "ei"],
    vowels: ["a", "e", "i", "o", "u", "ei", "au", "y"],
    codas: ["", "r", "n", "l", "k", "rn", "lf", "nd", "g"],
    syllables: [1, 2], codaChance: 0.5,
    endings: { male: ["ulf", "mund", "ar", "ir", "geir", "bjorn", "stein", "vald", "ketil", "orm"], female: ["hild", "run", "dis", "a", "gerd", "frid", "veig", "ny", "thora", "ey"] },
    placeRoots: ["Skar", "Hval", "Ulf", "Kald", "Brim", "Isa", "Rav", "Stor", "Grim", "Hel", "Sval", "Tor", "Vind", "Eik", "Fjal", "Sel", "Ask", "Myr"],
    placeSuffixes: [["heim", "home"], ["vik", "bay"], ["fjord", "inlet"], ["stad", "steading"], ["by", "village"], ["nes", "headland"], ["holm", "islet"], ["dal", "valley"], ["berg", "mountain"], ["vagr", "cove"], ["haug", "mound"], ["skar", "cleft"], ["strand", "shore"]],
    house: { style: "compound", first: ["Grey", "Storm", "Ice", "Wolf", "Raven", "Salt", "Iron", "Red", "Bear", "Whale"], second: ["mane", "fang", "keel", "skull", "helm", "brand", "beard", "sail", "blood", "shield"] },
    epithets: ["Ironside", "the Red", "Fairhair", "Bloodaxe", "the Boneless", "Forkbeard", "the Tall", "Sea-King", "the Grim", "Wolfcoat", "the Unbowed"],
    mottos: ["The sea takes, the sea gives", "No {beast} dies in bed", "{Virtue} in the {season}", "We do not kneel", "Salt and {thing}", "The {beast} hunts alone", "Cold {thing}, warm hearth"],
    words: {
      Virtue: ["Strength", "Fury", "Kinship", "Endurance", "Glory"],
      thing: ["iron", "oar", "axe", "shield", "mead", "steel"],
      season: ["storm", "long night", "frost", "deep winter"],
      beast: ["wolf", "raven", "bear", "whale", "eagle"],
    },
  },
  {
    id: "southron", race: "human", label: "Southron", blurb: "Old cities of the warm south: law, letters and olive groves.",
    onsets: ["c", "d", "f", "l", "m", "n", "p", "r", "s", "t", "v", "au", "cl", "pr", "tr", "qu", "g", "b"],
    vowels: ["a", "e", "i", "o", "u", "ia", "io", "ae"],
    codas: ["", "", "", "n", "r", "s", "l"],
    syllables: [1, 2], codaChance: 0.25,
    endings: { male: ["us", "o", "ian", "ius", "ero", "ano", "aro", "elio", "ente"], female: ["a", "ia", "ina", "ella", "ora", "ana", "ice", "illa"] },
    placeRoots: ["Val", "Mar", "Sol", "Ter", "Aur", "Cal", "Lun", "Ser", "Oliv", "Port", "Mont", "Ros", "Arg", "Vit", "Cast"],
    placeSuffixes: [["ona", "town"], ["ara", "altar"], ["ium", "place"], ["esta", "market"], ["entia", "city"], ["aglia", "fields"], ["ano", "estate"], ["ossa", "fortress"], ["ina", "small town"], ["era", "shore"]],
    house: { style: "house" },
    epithets: ["the Lawgiver", "the Magnificent", "the Learned", "the Golden", "the Gentle", "the Cruel", "Silvertongue", "the Patient", "the Builder"],
    mottos: ["{Virtue} above all", "In {thing}, {Virtue}", "The city remembers", "{Virtue}, {Virtue}, {Virtue}", "Slow but sure", "By law, not by sword", "Like the olive, we endure"],
    words: {
      Virtue: ["Order", "Wisdom", "Prosperity", "Dignity", "Concord", "Constancy", "Grace"],
      thing: ["law", "letters", "stone", "trade", "council", "silver"],
    },
  },
  {
    id: "steppe", race: "human", label: "Steppe riders", blurb: "Horse clans of the open grasslands to the east.",
    onsets: ["b", "ch", "d", "e", "j", "k", "kh", "m", "n", "o", "s", "t", "ts", "u", "y", "z", "ar", "al"],
    vowels: ["a", "e", "i", "o", "u", "ai", "ei"],
    codas: ["", "n", "r", "l", "k", "t", "ng", "s"],
    syllables: [1, 2], codaChance: 0.5,
    endings: { male: ["tai", "bek", "an", "dar", "gul", "mur", "tash", "khan", "ar", "uk"], female: ["ai", "ra", "na", "gul", "sun", "ka", "lai", "aya", "ul"] },
    placeRoots: ["Kara", "Ak", "Tal", "Ulan", "Sar", "Kum", "Bur", "Ordu", "Yar", "Tem", "Khal", "Jun"],
    placeSuffixes: [["kar", "camp"], ["tun", "ford"], ["sar", "walled town"], ["tash", "stone"], ["kol", "lake"], ["dag", "mountain"], ["su", "water"], ["bulak", "spring"]],
    house: { style: "clan" },
    epithets: ["the Horselord", "Swiftbow", "the Conqueror", "the Wanderer", "Sky-Born", "the Terrible", "Many-Horses"],
    mottos: ["The sky is our roof", "Where the grass grows, we ride", "{Virtue} on horseback", "One {beast}, one people", "The wind does not settle"],
    words: { Virtue: ["Freedom", "Speed", "Honour", "Unity"], beast: ["horse", "eagle", "wolf"] },
  },
  {
    id: "elven", race: "elf", label: "Elves", blurb: "Long-lived folk of the deep forests; names that sound like water.",
    onsets: ["l", "th", "f", "s", "n", "v", "r", "m", "c", "ae", "e", "i", "al", "el", "il", "sy", "ny"],
    vowels: ["a", "e", "i", "ae", "ia", "ie", "y", "ea"],
    codas: ["", "", "l", "n", "r", "th", "s"],
    syllables: [1, 3], codaChance: 0.3,
    endings: { male: ["ion", "or", "as", "aren", "ivar", "ael", "inor", "eth", "anis"], female: ["iel", "ira", "ith", "ael", "ara", "eia", "ianne", "ys", "ela"] },
    placeRoots: ["Sil", "Ael", "Lor", "Fae", "Ith", "Vael", "Cel", "Ny", "Ser", "Thal", "Iri", "Lyss", "Myr"],
    placeSuffixes: [["thel", "grove"], ["lune", "moonlit glade"], ["vael", "tall trees"], ["siri", "river"], ["ithil", "silver hall"], ["aris", "high seat"], ["enna", "meadow"], ["ys", "spring"], ["orien", "dawn"]],
    house: { style: "house" },
    epithets: ["Starborn", "the Elder", "Leafsinger", "the Silent", "Dawnbringer", "of the Long Watch", "the Unwithering"],
    mottos: ["The {thing} remembers", "We were here before the {thing}", "Slow as roots, sure as stars", "{Virtue} beneath the leaves", "Every {season} passes"],
    words: { Virtue: ["Patience", "Grace", "Memory", "Harmony"], thing: ["forest", "stars", "moon", "river", "stone"], season: ["winter", "age", "kingdom", "sorrow"] },
  },
  {
    id: "dwarven", race: "dwarf", label: "Dwarves", blurb: "Miners, smiths and engineers under the mountains.",
    onsets: ["b", "br", "d", "dr", "g", "gr", "k", "kr", "th", "t", "m", "n", "h", "o", "u", "bal", "dur"],
    vowels: ["a", "o", "u", "i", "e", "au"],
    codas: ["", "r", "rn", "rk", "m", "d", "n", "k", "rd", "nd", "g"],
    syllables: [1, 2], codaChance: 0.65,
    endings: { male: ["in", "ar", "ok", "um", "rim", "grim", "dur", "ak", "orn", "bur"], female: ["a", "dis", "hild", "ra", "un", "ika", "da", "rid", "wyn"] },
    placeRoots: ["Kar", "Dun", "Grom", "Thur", "Bar", "Mor", "Khor", "Dar", "Ung", "Brog", "Hald", "Tor"],
    placeSuffixes: [["grund", "deep hall"], ["kar", "stronghold"], ["dum", "mine"], ["hold", "hold"], ["delve", "delving"], ["mount", "mountain"], ["forge", "forge"], ["gate", "great gate"], ["rak", "vein"], ["borg", "fortress"]],
    house: { style: "compound", first: ["Iron", "Stone", "Deep", "Anvil", "Coal", "Granite", "Copper", "Hammer", "Bright", "Under"], second: ["fist", "beard", "delve", "hammer", "shield", "helm", "forge", "vein", "brow", "arm"] },
    epithets: ["Ironfist", "the Deep", "Oathkeeper", "the Grudge-Bearer", "Goldbeard", "the Unyielding", "Forgefather", "the Engineer"],
    mottos: ["Stone remembers", "{thing} endures", "Every debt is paid", "Deeper and truer", "We build, we hold", "No {thing} unbroken, no oath unkept", "Measure twice, strike once"],
    words: { thing: ["Iron", "Stone", "Steel", "The forge", "The mountain", "The anvil"] },
  },
  {
    id: "orcish", race: "orc", label: "Orcs", blurb: "Warbands of the badlands: few towns, many mouths, living off plunder.",
    onsets: ["g", "gr", "k", "kr", "z", "sh", "b", "br", "d", "dr", "m", "n", "r", "u", "ug", "az"],
    vowels: ["a", "u", "o", "ah", "uu"],
    codas: ["", "k", "g", "sh", "z", "r", "th", "gh", "nk"],
    syllables: [1, 2], codaChance: 0.7,
    endings: { male: ["ak", "ug", "osh", "uz", "gor", "rak", "dush", "mog", "grot"], female: ["a", "asha", "uza", "ga", "ruk", "ka", "ogha", "esh"] },
    placeRoots: ["Grash", "Mok", "Zug", "Drak", "Uz", "Gor", "Skar", "Bur", "Lug", "Krag"],
    placeSuffixes: [["gash", "camp"], ["mok", "pit"], ["zug", "wall of skulls"], ["dur", "hill fort"], ["kul", "den"], ["rok", "rock"]],
    house: { style: "compound", first: ["Broken", "Red", "Black", "Bone", "Blood", "Iron", "Rot", "Split", "Burning", "Crooked"], second: ["tusk", "fang", "skull", "hand", "eye", "jaw", "spear", "maw", "claw", "hide"] },
    epithets: ["Skullsplitter", "the Hungry", "Bonecrusher", "the Loud", "One-Eye", "Head-Taker", "the Unkillable"],
    mottos: ["More!", "Blood for the {thing}", "We eat first", "The weak feed the strong", "Burn it, take it", "Many hands, one fist"],
    words: { thing: ["band", "chief", "fire", "tusk"] },
  },
  {
    id: "goblin", race: "goblin", label: "Goblins", blurb: "Small, quick and countless; they follow the orcs and steal everything else.",
    onsets: ["sn", "sk", "n", "z", "gr", "p", "g", "k", "r", "sp", "gn", "w", "b"],
    vowels: ["i", "e", "a", "o", "ee"],
    codas: ["", "k", "t", "x", "zz", "b", "p", "g"],
    syllables: [1, 2], codaChance: 0.55,
    endings: { male: ["ik", "it", "ix", "nob", "zit", "gub", "rat", "snik"], female: ["ika", "ee", "itta", "nix", "zza", "ibb", "ella"] },
    placeRoots: ["Snik", "Grot", "Zib", "Nub", "Skab", "Pik", "Rat", "Gib"],
    placeSuffixes: [["hole", "hole"], ["nest", "nest"], ["burrow", "burrow"], ["pit", "pit"], ["heap", "heap"]],
    house: { style: "compound", first: ["Sharp", "Quick", "Sneaky", "Rusty", "Mud", "Rat", "Shiny", "Long"], second: ["ear", "nose", "knife", "finger", "foot", "tooth", "grin"] },
    epithets: ["the Sneaky", "Quickfingers", "the Clever", "Ratcatcher", "the Lucky", "Big-Ears"],
    mottos: ["Mine now", "Run fast, steal faster", "Shiny is good", "Many is strong"],
    words: {},
  },
  {
    id: "halfling", race: "halfling", label: "Halflings", blurb: "Small folk of the green hills: good food, long memories, short tempers.",
    onsets: ["b", "p", "t", "m", "w", "h", "l", "f", "d", "n", "r", "c", "j", "o", "e"],
    vowels: ["a", "e", "i", "o", "u", "ee", "oo"],
    codas: ["", "", "b", "m", "n", "l", "p", "t", "ck", "ll"],
    syllables: [1, 2], codaChance: 0.45,
    endings: { male: ["o", "in", "an", "ick", "ry", "kin", "y", "ard", "wise"], female: ["a", "ie", "ella", "y", "ina", "belle", "et", "ly", "mae"] },
    placeRoots: ["Green", "Honey", "Clover", "Apple", "Little", "Under", "Mossy", "Bramble", "Mill", "Pudding", "Thistle", "Willow", "Barley"],
    placeSuffixes: [["bottom", "low ground"], ["hollow", "hollow"], ["brook", "stream"], ["wick", "village"], ["mead", "meadow"], ["hedge", "hedgerow"], ["green", "common"], ["cross", "crossroads"], ["burrow", "hillside homes"]],
    house: { style: "compound", first: ["Under", "Green", "Honey", "Hill", "Thistle", "Barley", "Apple", "Bramble", "Clover", "Mill"], second: ["barrel", "kettle", "hedge", "meadow", "brook", "button", "bottle", "pot", "sock", "field"] },
    epithets: ["the Stout", "Second-Breakfast", "the Merry", "the Thrifty", "the Wanderer", "Quickfoot", "the Hospitable"],
    mottos: ["A full table, a quiet road", "{Virtue} and a warm hearth", "Mind your own garden", "There is always room for one more", "Small hands, big hearts"],
    words: { Virtue: ["Kindness", "Good cheer", "Plenty", "Neighbourliness"] },
  },
  {
    id: "drow", race: "drow", label: "Drow", blurb: "Dark elves of the deep places: noble houses, poison and pride.",
    onsets: ["z", "v", "ky", "il", "x", "s", "ch", "n", "ph", "j", "r", "qu", "ul", "vi", "t"],
    vowels: ["a", "e", "i", "y", "ae", "ia", "ra"],
    codas: ["", "l", "n", "r", "z", "th", "ss", "x"],
    syllables: [1, 3], codaChance: 0.4,
    endings: { male: ["yss", "ar", "eth", "ryn", "vin", "ix", "ath", "ozz"], female: ["ra", "iara", "yne", "ess", "ith", "ae", "iira", "ylla"] },
    placeRoots: ["Zhar", "Vel", "Ul", "Xyn", "Ssir", "Ilth", "Cyr", "Nhal", "Qael"],
    placeSuffixes: [["thrae", "dark city"], ["ryn", "cavern"], ["ossa", "web"], ["zan", "spire"], ["ilth", "abyss"], ["dyss", "deep lake"]],
    house: { style: "house" },
    epithets: ["the Cruel", "Webweaver", "the Pale", "Poison-Tongue", "the Ascendant", "of the Hidden Blade"],
    mottos: ["The {thing} is patient", "Trust is a blade", "Power in shadow", "{Virtue} is weakness", "We rise in silence"],
    words: { thing: ["dark", "web", "spider", "deep"], Virtue: ["Mercy", "Pity", "Trust"] },
  },
];

export const languageById = (id: string): Language => LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]!;
export const languagesOf = (race: Race): Language[] => LANGUAGES.filter((l) => l.race === race);
export const AVOID_DEFAULT = COMMON_AVOID;
