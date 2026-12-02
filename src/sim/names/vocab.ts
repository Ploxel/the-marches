// Shared English words for compound names: taverns, ships, orders, guilds, weapons, seas, battles,
// festivals and mottos. Written for The Marches; plain medieval-fantasy vocabulary.

export const VOCAB: Record<string, string[]> = {
  Adj: [
    "Old", "Grey", "Silent", "Golden", "Broken", "Hollow", "Bright", "Dark", "Wild", "High", "Low", "Deep", "Long", "Lost", "Hidden",
    "Iron", "Stone", "Red", "Black", "White", "Green", "Pale", "Sleeping", "Weeping", "Whispering", "Burning", "Frozen", "Drowned",
    "Ancient", "Forgotten", "Crooked", "Twisted", "Shining", "Bitter", "Sweet", "Restless", "Quiet", "Thundering", "Endless", "Lonely",
    "Crowned", "Thorned", "Sunken", "Shattered", "Wandering", "Howling", "Gilded", "Rusted", "Merry", "Grim", "Proud", "Humble", "Fallen",
    "Rising", "Last", "First", "Hungry", "Laughing", "Blind", "Wise", "Mad", "Lucky", "Cursed", "Blessed", "Wounded", "Faithful", "Drunken",
    "Velvet", "Copper", "Silver", "Amber", "Emerald", "Scarlet", "Ashen", "Misty", "Windswept", "Sunlit", "Moonlit", "Starlit", "Storm-tossed",
    "Bleak", "Fair", "Gentle", "Savage", "Sacred", "Hallowed", "Haunted", "Barren", "Fertile", "Salt", "Northern", "Southern", "Eastern", "Western",
  ],
  /** Adjectives that suit land and water (geography). */
  LandAdj: ["Old", "Grey", "Silent", "Golden", "Broken", "Hollow", "Bright", "Dark", "Wild", "High", "Deep", "Long", "Lost", "Hidden", "Black", "White", "Green", "Pale", "Sleeping", "Weeping", "Whispering", "Frozen", "Drowned", "Sunken", "Shattered", "Howling", "Bitter", "Restless", "Quiet", "Endless", "Lonely", "Twisted", "Misty", "Windswept", "Sunlit", "Moonlit", "Bleak", "Fair", "Savage", "Haunted", "Barren", "Salt", "Red", "Ashen", "Cold", "Stony", "Thundering", "Ancient", "Forgotten", "Shining"],
  Colour: ["Red", "Black", "White", "Grey", "Green", "Blue", "Gold", "Silver", "Scarlet", "Azure", "Amber", "Crimson", "Violet", "Russet", "Ochre", "Sable", "Ivory", "Copper", "Rust", "Ash", "Jade", "Pearl", "Umber", "Indigo"],
  Beast: [
    "Stag", "Boar", "Wolf", "Bear", "Hound", "Fox", "Hare", "Badger", "Otter", "Ox", "Bull", "Ram", "Goat", "Horse", "Mare", "Stallion", "Hart",
    "Falcon", "Hawk", "Eagle", "Raven", "Crow", "Owl", "Swan", "Heron", "Crane", "Goose", "Cockerel", "Magpie", "Wren", "Lark", "Nightingale",
    "Pike", "Salmon", "Eel", "Trout", "Whale", "Seal", "Crab", "Lion", "Lynx", "Wildcat", "Elk", "Bison", "Serpent", "Adder", "Toad", "Spider",
    "Beetle", "Moth", "Bee", "Wasp", "Lamb", "Pig", "Mule", "Donkey", "Rat", "Mole", "Weasel", "Stoat", "Hedgehog", "Squirrel",
  ],
  Myth: ["Dragon", "Wyrm", "Griffin", "Wyvern", "Basilisk", "Unicorn", "Phoenix", "Manticore", "Kraken", "Hydra", "Giant", "Troll", "Ogre", "Harpy", "Chimera", "Sea-Serpent", "Drake", "Cockatrice", "Roc", "Leviathan", "Ghost", "Wraith", "Banshee", "Witch", "Fae", "Golem"],
  Tree: ["Oak", "Ash", "Elm", "Yew", "Birch", "Pine", "Willow", "Alder", "Rowan", "Hazel", "Holly", "Beech", "Linden", "Cedar", "Larch", "Thorn", "Hawthorn", "Blackthorn", "Apple", "Pear", "Cherry", "Olive", "Fig", "Cypress", "Poplar", "Maple", "Spruce", "Juniper", "Elder", "Laurel"],
  Plant: ["Rose", "Thistle", "Heather", "Bracken", "Fern", "Clover", "Nettle", "Briar", "Ivy", "Moss", "Reed", "Rush", "Barley", "Wheat", "Rye", "Oat", "Flax", "Hemp", "Lily", "Violet", "Poppy", "Daisy", "Marigold", "Sage", "Thyme", "Mint", "Fennel", "Hop", "Mallow", "Foxglove", "Hemlock", "Nightshade", "Mandrake", "Wormwood", "Lavender"],
  Thing: [
    "Anvil", "Hammer", "Sword", "Shield", "Spear", "Axe", "Bow", "Arrow", "Helm", "Crown", "Ring", "Chalice", "Cup", "Horn", "Bell", "Lantern",
    "Candle", "Key", "Lock", "Chain", "Wheel", "Plough", "Sickle", "Scythe", "Barrel", "Keg", "Flagon", "Tankard", "Kettle", "Pot", "Ladle",
    "Spindle", "Loom", "Needle", "Thimble", "Boot", "Cloak", "Hat", "Glove", "Banner", "Drum", "Harp", "Lute", "Fiddle", "Pipe", "Book",
    "Quill", "Scroll", "Seal", "Coin", "Purse", "Scales", "Compass", "Anchor", "Oar", "Sail", "Net", "Hook", "Saddle", "Spur", "Bridle",
    "Mill", "Well", "Bridge", "Gate", "Tower", "Hearth", "Forge", "Altar", "Grail", "Mirror", "Dice", "Skull", "Bone", "Feather", "Acorn",
  ],
  Sky: ["Sun", "Moon", "Star", "Stars", "Dawn", "Dusk", "Twilight", "Night", "Comet", "Eclipse", "Morning Star", "Evening Star", "Northern Star", "Sky", "Heavens", "Firmament", "Aurora", "Zenith"],
  Weather: ["Storm", "Thunder", "Lightning", "Rain", "Snow", "Frost", "Hail", "Mist", "Fog", "Wind", "Gale", "Tempest", "Blizzard", "Drought", "Flood", "Ice"],
  Virtue: ["Faith", "Honour", "Duty", "Courage", "Mercy", "Justice", "Patience", "Truth", "Loyalty", "Valour", "Charity", "Temperance", "Prudence", "Hope", "Constancy", "Grace", "Humility", "Diligence", "Fortitude", "Wisdom", "Piety", "Kinship", "Vigilance", "Sacrifice"],
  Vice: ["Pride", "Greed", "Wrath", "Envy", "Sloth", "Fear", "Doubt", "Treachery", "Cruelty", "Vanity", "Despair"],
  Trade: [
    "Smith", "Baker", "Brewer", "Butcher", "Tanner", "Weaver", "Dyer", "Fuller", "Mason", "Carpenter", "Cooper", "Wheelwright", "Chandler",
    "Cordwainer", "Saddler", "Fletcher", "Bowyer", "Armourer", "Goldsmith", "Silversmith", "Glazier", "Potter", "Miller", "Vintner",
    "Fishmonger", "Mercer", "Draper", "Haberdasher", "Apothecary", "Barber", "Scrivener", "Bookbinder", "Shipwright", "Roper", "Tailor",
    "Hatter", "Girdler", "Cutler", "Pewterer", "Thatcher", "Tiler", "Plasterer", "Locksmith", "Clockmaker", "Furrier", "Skinner", "Salter",
    "Spicer", "Tallow-chandler", "Wax-chandler", "Innkeeper", "Carter", "Drover", "Shepherd", "Falconer", "Minstrel", "Herald",
  ],
  Body: ["Hand", "Heart", "Eye", "Fist", "Blade", "Tooth", "Fang", "Claw", "Horn", "Wing", "Tongue", "Crown", "Bone", "Blood", "Breath", "Shadow", "Soul", "Brow", "Spine", "Skull"],
  Hero: ["Maiden", "Knight", "King", "Queen", "Prince", "Princess", "Bishop", "Abbot", "Friar", "Monk", "Nun", "Pilgrim", "Hermit", "Ferryman", "Huntsman", "Woodsman", "Fisherman", "Miller", "Shepherd", "Jester", "Fool", "Beggar", "Widow", "Orphan", "Stranger", "Traveller", "Soldier", "Sailor", "Smith", "Bard", "Witch", "Sage", "Giant", "Archer"],
  Number: ["One", "Two", "Three", "Four", "Five", "Seven", "Nine", "Twelve", "Hundred", "Thousand"],
  Abstract: ["Hope", "Sorrow", "Fortune", "Folly", "Glory", "Silence", "Memory", "Promise", "Vengeance", "Mercy", "Dream", "Song", "Oath", "Secret", "Wonder", "Ruin", "Triumph", "Defiance", "Return", "Farewell", "Welcome", "Delight", "Rest", "Peace", "Plenty", "Dread"],
};

/** Weapon names: a {Thing}-bane compound, or a title. */
export const WEAPON_SUFFIX = ["bane", "fang", "bite", "song", "reaver", "cleaver", "breaker", "render", "brand", "edge", "thorn", "light", "fall", "storm", "wrath", "call", "keeper", "ward", "sting", "kiss"];
export const WEAPON_KIND = ["Sword", "Blade", "Axe", "Spear", "Hammer", "Bow", "Lance", "Dagger", "Mace", "Glaive", "Greatsword", "Warhammer", "Halberd", "Sabre", "Falchion", "Flail", "Staff"];

export const TAVERN = [
  "The {Adj} {Beast}", "The {Beast} and {Thing}", "The {Colour} {Beast}", "The {Adj} {Thing}", "The {Beast} and {Beast}", "The {Hero}'s {Thing}",
  "The {Number} {Beast}s", "The {Colour} {Thing}", "The {Adj} {Hero}", "{Name}'s Rest", "The {Hero}'s Rest", "The {Tree} and {Thing}",
  "The {Myth}'s Head", "The {Beast}'s Head", "The {Thing} and {Thing}", "The {Adj} {Tree}", "The {Sky} Inn", "The {Hero} and {Beast}",
  "The {Weather} House", "The {Abstract} Inn", "The {Number} {Thing}s", "The {Plant} and {Thing}", "{Name}'s {Thing}", "The Sign of the {Beast}",
];
export const SHIP = [
  "{Adj} {Beast}", "{Virtue}", "{Abstract}", "{Sky}", "Lady {Female}", "{Female}", "{Male}'s {Abstract}", "{Colour} {Myth}", "{Weather}",
  "{Adj} {Abstract}", "{Beast} of {Root}", "Pride of {Root}", "{Sky} Runner", "{Weather}chaser", "{Adj} {Sky}", "Queen {Female}", "{Myth}",
  "{Colour} {Thing}", "Spirit of {Root}", "{Abstract} of the {Sky}",
];
export const ORDER = [
  "Order of the {Adj} {Thing}", "Knights of the {Colour} {Beast}", "Brotherhood of the {Sky}", "Order of the {Myth}", "Knights of {Root}",
  "Sisters of the {Adj} {Sky}", "The {Colour} Company", "Order of Saint {Male}", "Order of Saint {Female}", "Wardens of the {GeoWord}",
  "Knights of the {Thing}", "The {Adj} Hand", "Companions of the {Beast}", "The {Number} {Thing}s", "Order of the {Plant}", "Watchers of the {Sky}",
  "The {Colour} Lances", "Shields of {Root}", "The {Weather} Riders", "Fellowship of the {Thing}",
];
export const MERCS = [
  "The {Colour} Company", "The {Adj} Company", "The {Beast}s of {Root}", "{Name}'s {Beast}s", "The {Number} {Thing}s", "The {Myth} Banner",
  "The {Weather} Brigade", "The {Adj} {Beast}s", "The Free Lances of {Root}", "The {Colour} {Thing}s", "The {Hero}'s Men", "The Sons of {Name}",
];
export const GUILD = [
  "Guild of {Trade}s", "Worshipful Company of {Trade}s", "{Trade}s' Guild of {Root}", "Honourable Fellowship of {Trade}s", "Brotherhood of {Trade}s",
  "The {Adj} {Thing} ({Trade}s)", "{Root} {Trade}s' Hall", "Free {Trade}s of {Root}",
];
export const BATTLE = ["Battle of {Place}", "Siege of {Place}", "Field of {Place}", "The {Adj} Field", "Rout of {Place}", "The Burning of {Place}", "Massacre at {Place}", "Stand at {Place}", "The {Colour} Ford", "Battle of the {Beast}s", "The {Weather} Battle", "Sack of {Place}"];
export const FESTIVAL = ["Feast of {Saint}", "{Sky}tide", "{Plant} Fair", "The {Colour} Market", "{Beast} Day", "Night of {Sky}", "The Burning of the {Thing}", "{Root} Fair", "Festival of {Abstract}", "Harvest Home", "The {Weather} Wake", "{Tree} Day", "The Blessing of the {Thing}s", "The {Number} Days"];
export const FAITH = ["The {Adj} Faith", "Church of the {Sky}", "The Way of {God}", "Followers of {God}", "The {Colour} Covenant", "The Old Ways", "The {Number} Gods", "Temple of the {Sky}", "Cult of the {Myth}", "The {Adj} Path", "Children of {God}", "The {Sky}-Bound"];
export const DOMAINS = ["war", "harvest", "the sea", "death", "the forge", "the hunt", "love", "wisdom", "the hearth", "storms", "the sun", "the moon", "trade", "thieves", "healing", "fate", "the dead", "wine", "the wild", "justice", "secrets", "travellers", "mountains", "rivers", "dreams", "plague", "fire", "winter", "spring", "beasts", "craft", "song"];
export const DIVINE_TITLES = ["the Allfather", "the Mother", "the Smith", "the Hunter", "the Watcher", "the Weaver", "the Wanderer", "the Judge", "the Reaper", "the Sower", "the Lightbringer", "the Unseen", "the Drowned", "the Laughing", "the Silent", "the Eternal", "the Burning", "the Winged", "the Horned", "the Veiled", "the Twin", "the Crowned", "the Patient", "the Merciful"];
export const SAINT_DEEDS = ["the Martyr", "the Confessor", "the Builder", "of the Wells", "the Healer", "the Pilgrim", "of the Bridge", "the Hermit", "the Almsgiver", "of the Ravens", "the Unburned", "the Ferryman"];

/** Region and sea names that are not tied to a language. */
export const REGION = ["The {Adj} Marches", "The {Adj} Reach", "The {Colour} Hills", "The {Adj} Wilds", "The {Tree} Vale", "The {Adj} Coast", "The {Beast} Downs", "The {Weather} Lands", "The {Adj} Moors", "The {Number} Valleys", "{Root}land", "{Root}shire", "The {Adj} Kingdoms", "The {Myth}'s Teeth", "The {Plant} Fields"];
export const SEA = ["The {Adj} Sea", "The {Colour} Sea", "The Sea of {Weather}s", "The {Myth}'s Deep", "The {Sky} Sea", "The {Adj} Waters", "The {Abstract} Sea", "The {Beast} Gulf", "The {Adj} Straits", "The {Number} Currents"];

/** Things for heraldic blazons. */
export const TINCTURES = { metals: ["Or", "Argent"], colours: ["Gules", "Azure", "Vert", "Sable", "Purpure"], furs: ["Ermine", "Vair"] };
export const DIVISIONS = ["", "", "", "per pale", "per fess", "per bend", "per saltire", "quarterly", "per chevron", "barry", "paly", "bendy", "chequy"];
export const ORDINARIES = ["a fess", "a pale", "a bend", "a chevron", "a cross", "a saltire", "a chief", "a bordure", "a pall", "a pile"];
export const CHARGES = ["a lion rampant", "a lion passant", "an eagle displayed", "a stag trippant", "a boar passant", "a wolf salient", "a bear rampant", "a dragon rampant", "a griffin segreant", "a tower", "a castle", "a crown", "a sword", "two swords in saltire", "three mullets", "a crescent", "a sun in splendour", "three roses", "a fleur-de-lis", "an oak tree", "three escallops", "a horse courant", "a raven", "a swan", "a hammer", "an anvil", "three crowns", "a key", "two keys in saltire", "a harp", "a ship", "an axe", "a bull's head", "a ram's head", "a hand", "a heart", "a wheel", "three fish", "a serpent", "a mountain", "a star of eight points", "a portcullis", "a bell", "a horn", "a cockerel", "a hound courant", "an owl", "three acorns", "a mill wheel", "a thistle"];

/** Words for mottos, each list fitting its slot's sense. */
export const MOTTO_WORDS: Record<string, string[]> = {
  NobleBeast: ["lion", "wolf", "stag", "eagle", "bear", "falcon", "hawk", "boar", "hound", "raven", "bull", "ram", "griffin", "dragon", "hart", "owl", "swan", "lynx", "stallion", "heron"],
  NobleThing: ["sword", "shield", "crown", "oath", "banner", "spear", "helm", "anvil", "hammer", "lance", "bow", "hearth", "plough", "tower", "wall", "keep", "seal", "ring", "blade", "standard"],
  /** For "X does not …", "never …". */
  Defy: ["yield", "kneel", "bow", "break", "forget", "flee", "falter", "waver", "sleep", "bend", "surrender", "tire", "fear", "fall"],
  /** For "We …", "I will …", "Ready to …". */
  Act: ["endure", "remember", "rise", "hold", "watch", "stand", "prevail", "guard", "serve", "strike", "build", "defend", "keep faith", "persevere", "overcome", "protect", "abide", "ride", "dare", "hope", "strive", "fight on", "hold fast", "stand firm"],
  /** For "The … endures". */
  Acts: ["endures", "remembers", "rises", "holds", "watches", "stands", "abides", "prevails", "guards", "shines", "keeps faith", "never sleeps", "outlasts all", "sees all", "bears all", "returns", "waits"],
  /** For "What we …, we keep". */
  Take: ["build", "sow", "take", "win", "claim", "plant", "forge", "raise", "swear", "hold"],
  When: ["in the dark", "in the storm", "in the long night", "through fire", "through winter", "beneath the mountain", "upon the wall", "at the ford", "under the stars", "against the tide", "unto death", "without fear", "in silence", "at dawn", "to the last", "in all weathers", "come what may"],
  Hardship: ["storm", "winter", "fire", "famine", "war", "night", "flood", "frost", "sorrow", "ruin"],
  Good: ["glory", "peace", "plenty", "honour", "hope", "victory", "light", "spring", "harvest", "dawn"],
  Element: ["Iron", "Steel", "Stone", "Gold", "Blood", "Fire", "Salt", "Oak", "Silver", "Bronze"],
};

/** Shared motto templates (see MOTTO_WORDS and VOCAB.Virtue / Vice / Sky). */
export const MOTTO = [
  "{Virtue} and {Virtue}", "{Virtue}, {Virtue}, {Virtue}", "{Virtue} above all", "{Virtue} before {Vice}", "{Virtue} conquers all", "{Virtue} {Acts}",
  "By {Virtue} alone", "Ever {Virtue}", "Without {Virtue}, nothing", "In {Virtue} we {Act}", "{Virtue} is our {NobleThing}", "{Virtue} {When}",
  "The {NobleBeast} {Acts}", "Like the {NobleBeast}, we {Act}", "The {NobleBeast} does not {Defy}", "The {NobleBeast} will not {Defy}", "Where the {NobleBeast} goes, we follow",
  "As the oak, we {Act}", "The {Sky} {Acts}", "We {Act} {When}", "I will {Act}", "Ready to {Act}", "Dare to {Act}", "We shall not {Defy}", "Never {Defy}",
  "After {Hardship}, {Good}", "Through {Hardship} to {Good}", "Out of {Hardship}, {Good}", "{Hardship} cannot break us", "Let the {Hardship} come", "Neither {Vice} nor {Hardship}",
  "Not for {Vice}, but for {Virtue}", "No {Good} without {Virtue}", "Our {NobleThing} {Acts}", "The {NobleThing} {Acts}", "By {NobleThing} and {NobleThing}", "{NobleThing} and {Virtue}",
  "{Element} and {Virtue}", "{Element} and {Element}", "{Element} {Acts}", "Hard as {Element}", "Sharper than the {NobleThing}", "Swift as the {NobleBeast}",
  "Stronger than {Hardship}", "Brighter than the {Sky}", "Under the {Sky}, {Virtue}", "For {Good} and {Virtue}", "To {Act} is to live", "What we {Take}, we keep",
  "One {NobleThing}, one people", "Many hands, one {NobleThing}", "{Vice} is the enemy", "{Good} to the faithful", "The {Sky} guides us", "Hold fast", "Fear nothing",
  "Never yield", "Always faithful", "Truth prevails", "Fortune favours the bold", "First to ride, last to yield", "Watch and ward", "Steadfast and true",
  "Who dares, wins", "Sooner death than shame", "Our word is our bond", "We remember", "Light in darkness", "Strength in unity", "Slow to anger, swift to strike",
  "The {Myth} sleeps, we watch", "Wake the {Myth}", "Blood remembers", "From {Hardship}, {Element}",
];
