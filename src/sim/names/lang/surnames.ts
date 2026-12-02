// Family names: each culture mixes several ways of naming a family, by weight.
// - of: "of Ashford"            - topo: a place-like name (Hartley, Blackwood)
// - trade: an occupation (Fletcher, Cooper)   - patro: son of (Edricson, Haldorsdottir, Ivanovich)
// - compound: two words (Ironfist)            - clan / house: "Clan X", "House X"
// - particle: "di Valera", "ter Hoven"         - built: a word of the language's sounds with family endings
// - nick: a byname that stuck (Strong, Young, Redbeard)

export type SurnameKind = "of" | "topo" | "trade" | "patro" | "compound" | "clan" | "house" | "particle" | "built" | "nick";
export interface SurnameRule { kind: SurnameKind; w: number; data?: string[] }

const EN_TOPO = ["ley", "ton", "wood", "field", "ford", "worth", "wick", "more", "ham", "by", "ridge", "hurst", "well", "brook", "dale", "combe", "shaw", "holt", "thorpe", "stead", "bury", "den", "lock", "ward", "cliffe", "gate", "low", "mere", "hill", "croft"];
const EN_TRADE = ["Smith", "Fletcher", "Cooper", "Mason", "Thatcher", "Tanner", "Baker", "Miller", "Webber", "Walker", "Turner", "Carter", "Chandler", "Dyer", "Fowler", "Hayward", "Reeve", "Sawyer", "Shepherd", "Taylor", "Wright", "Butler", "Chapman", "Cook", "Draper", "Falconer", "Fisher", "Forester", "Glover", "Hunter", "Knight", "Lister", "Marshall", "Mercer", "Parker", "Porter", "Salter", "Slater", "Spencer", "Steward", "Tyler", "Warren", "Archer", "Bowyer", "Brewer", "Barker", "Collier", "Cutler", "Fuller", "Kemp", "Lorimer", "Pargeter", "Plowman", "Saddler", "Skinner", "Stringer", "Woodward", "Ward", "Page", "Bell"];
const EN_NICK = ["Strong", "Young", "Long", "Short", "Brown", "White", "Black", "Grey", "Reed", "Little", "Good", "Wise", "Bold", "Sharp", "Swift", "Moody", "Gentle", "Proud", "Fairfax", "Redbeard", "Armstrong", "Goodfellow", "Lightfoot", "Longbottom", "Merryweather", "Truelove", "Whitehead", "Blackmore", "Crookshank", "Drinkwater", "Foulkes", "Golightly", "Hardcastle", "Shakeshaft", "Strongbow", "Wildbore", "Makepeace", "Fairweather", "Godsave", "Toogood"];

export const SURNAMES: Record<string, SurnameRule[]> = {
  marcher: [
    { kind: "of", w: 3 }, { kind: "topo", w: 3, data: EN_TOPO }, { kind: "trade", w: 2, data: EN_TRADE },
    { kind: "patro", w: 1.5, data: ["son", "s", "kins", "ing"] }, { kind: "nick", w: 1, data: EN_NICK },
  ],
  northfolk: [
    { kind: "patro", w: 5, data: ["sson", "sdottir"] }, { kind: "compound", w: 2 }, { kind: "topo", w: 1, data: ["heim", "vik", "dal", "berg", "nes", "lund", "gard", "strand", "holm", "fjord"] },
    { kind: "nick", w: 1, data: ["Ironside", "Fairhair", "Bloodaxe", "Forkbeard", "the Tall", "Wolfcoat", "Flatnose", "Ale-Lover", "Snake-Eye", "Half-Troll", "Skullsplitter", "Silkbeard", "Barefoot", "Longship", "Seal-Head", "Ketil-Son", "Whitecloak"] },
  ],
  southron: [
    { kind: "particle", w: 3, data: ["di", "da", "del", "della", "de'"] }, { kind: "built", w: 3, data: ["ini", "elli", "ucci", "etti", "oni", "ardi", "esi", "ani", "aro", "ese", "ieri", "otto", "acci", "ino", "uzzi"] },
    { kind: "trade", w: 1, data: ["Ferraro", "Molinari", "Pescatore", "Sarto", "Fornaro", "Muratore", "Vinaio", "Calzolaio", "Speziale", "Notaro", "Marinaro", "Bottaio", "Cavaliere", "Pastore", "Mercante"] },
    { kind: "nick", w: 1, data: ["Rossi", "Bianchi", "Neri", "Grassi", "Piccolo", "Bello", "Forte", "Ricci", "Russo", "Longo", "Gentile", "Benedetti", "Santangelo", "Malatesta", "Buonocore", "Bevilacqua", "Diotallevi", "Esposito", "Fortunato", "Vecchio"] },
  ],
  steppe: [{ kind: "clan", w: 4 }, { kind: "patro", w: 2, data: ["uly", "kyzy", "oglu", "bek"] }, { kind: "nick", w: 1, data: ["Swiftbow", "Many-Horses", "Grey Wolf", "Red Banner", "Nine Tails", "Black Felt", "White Mare", "Iron Stirrup"] }],
  highland: [
    { kind: "clan", w: 3 }, { kind: "patro", w: 3, data: ["mac ", "nic ", "ap ", "ferch "] }, { kind: "topo", w: 1, data: ["more", "beg", "ross", "lin", "garry", "allan", "wyn", "dubh"] },
    { kind: "nick", w: 1, data: ["Ruadh", "Dubh", "Ban", "Og", "Mor", "Glas", "Beag", "Cam", "Fionn", "Liath"] },
  ],
  fenfolk: [
    { kind: "particle", w: 3, data: ["ter", "van", "de", "op", "uit", "ten"] }, { kind: "patro", w: 3, data: ["sen", "sma", "stra", "ga", "inga", "ens"] },
    { kind: "trade", w: 1, data: ["Visser", "Bakker", "Smid", "Molenaar", "Kuiper", "Brouwer", "Timmer", "Schipper", "Kramer", "Snijder", "Dekker", "Mulder", "Koopman", "Boer", "Herder"] },
    { kind: "nick", w: 1, data: ["de Groot", "de Lange", "de Wit", "de Jong", "Zwart", "Klein", "Rood", "de Vries", "Goedhart", "Stoutjes"] },
  ],
  rusk: [
    { kind: "built", w: 4, data: ["ov", "in", "ski", "ich", "ek", "enko", "ovich", "sky", "ets", "uk", "yak", "ovsky", "evich"] }, { kind: "patro", w: 2, data: ["ovich", "evich", "ovna", "evna"] },
    { kind: "trade", w: 1, data: ["Kuznets", "Melnik", "Rybak", "Kozhevnik", "Pekar", "Gonchar", "Plotnik", "Kravets", "Bondar", "Kolesnik", "Shvets", "Tkach", "Pasechnik"] },
  ],
  imperial: [
    { kind: "built", w: 4, data: ["enos", "ates", "ikos", "eas", "ites", "ides", "akis", "anos", "inos", "ogenes", "opoulos", "ouris"] }, { kind: "nick", w: 1, data: ["Porphyrogennetos", "Chrysomallos", "Argyropelos", "Mavrokephalos", "Kalothetos", "Megalopsychos", "Chrysocheir", "Leukopodes", "Makrembolites", "Kalokyros", "Philanthropenos", "Monomachos"] },
    { kind: "of", w: 1 },
  ],
  sandborn: [{ kind: "house", w: 3 }, { kind: "patro", w: 3, data: ["-zade", "-pur", "-i", "-an"] }, { kind: "of", w: 2 }, { kind: "nick", w: 1, data: ["the Astronomer", "the Perfumer", "the Physician", "the Scribe", "the Poet", "the Lion", "the Falconer", "the Navigator"] }],
  saltborn: [{ kind: "built", w: 3, data: ["ec", "ou", "an", "ennec", "ow", "el", "ic", "ven", "der"] }, { kind: "particle", w: 2, data: ["Le", "Ker", "Tre", "Pen"] }, { kind: "trade", w: 1, data: ["Le Goff", "Le Pesker", "Le Fevre", "Le Moal", "Le Bras", "Le Gall", "Le Bihan", "Le Du", "Le Roux", "Le Coz"] }],
  woodfolk: [{ kind: "built", w: 4, data: ["nen", "la", "aitis", "ila", "onen", "is", "ainen", "uk", "ynas", "lainen"] }, { kind: "topo", w: 2, data: ["maa", "joki", "salo", "niemi", "ranta", "lahti", "koski", "vaara"] }],
  crag: [{ kind: "particle", w: 2, data: ["de", "d'"] }, { kind: "topo", w: 3, data: ["eta", "aga", "ondo", "berri", "zar", "gain", "zabal", "alde", "buru", "gorri", "zuri", "mendi", "txea", "rena"] }],
  elven: [{ kind: "house", w: 3 }, { kind: "compound", w: 2 }, { kind: "topo", w: 2, data: ["thel", "lune", "vael", "siri", "aris", "enna", "orien", "andor", "mir", "anar", "ilien"] }],
  sylvan: [{ kind: "compound", w: 5 }, { kind: "of", w: 1 }],
  seaelf: [{ kind: "house", w: 2 }, { kind: "compound", w: 2 }, { kind: "topo", w: 2, data: ["haven", "mere", "lond", "ear", "strand"] }],
  drow: [{ kind: "house", w: 5 }, { kind: "built", w: 2, data: ["rae", "yl", "zyn", "ith", "ryn", "aun", "vex", "kyr"] }],
  dwarven: [{ kind: "compound", w: 4 }, { kind: "patro", w: 2, data: ["son", "dottir"] }, { kind: "clan", w: 1 }],
  hilldwarf: [{ kind: "compound", w: 4 }, { kind: "patro", w: 1, data: ["son", "daughter"] }],
  orcish: [{ kind: "compound", w: 5 }, { kind: "clan", w: 1 }],
  ashorc: [{ kind: "clan", w: 3 }, { kind: "compound", w: 1 }],
  goblin: [{ kind: "compound", w: 5 }, { kind: "nick", w: 1, data: ["the Sneaky", "Three-Toes", "No-Nose", "Sticky", "Biter", "Ratbag", "Half-Ear", "Scraps"] }],
  halfling: [{ kind: "compound", w: 5 }, { kind: "topo", w: 2, data: ["bottom", "hollow", "brook", "wick", "mead", "hedge", "field", "bank", "worth", "by"] }, { kind: "trade", w: 1, data: ["Baker", "Brewer", "Gardner", "Miller", "Potter", "Cobbler", "Weaver", "Butcher"] }],
  riverling: [{ kind: "compound", w: 4 }, { kind: "trade", w: 1, data: ["Ferryman", "Fisher", "Netter", "Boatwright", "Eeler", "Reeder"] }],
};
