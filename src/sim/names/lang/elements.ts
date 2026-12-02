// Two-element names (dithematic): how Germanic, Slavic, Greek and Celtic names were really built —
// a first element and a second (Aethel+red, Vladi+mir). Our own element lists per language: a first
// element, then a male or female second element. Joined with the same seam rules as built words.

export interface Elements {
  first: string[];
  male: string[];
  female: string[];
}

export const ELEMENTS: Record<string, Elements> = {
  marcher: {
    first: ["Ael", "Ead", "Os", "Wulf", "Sige", "Cyne", "Beorn", "God", "Leof", "Aethel", "Wig", "Here", "Ealh", "Torht", "Briht", "Cuth", "Dun", "Eald", "Heah", "Hild", "Mild", "Wil", "Wine", "Ord", "Rad", "Swith", "Tid", "Wyn", "Ceol", "Cwen", "Elf", "Ecg", "Frith", "Gar", "Helm", "Hun", "Mer", "Sae", "Stan", "Wal", "Wer", "Ber", "Ald", "Ash", "Bran", "Col", "Dar", "Gold", "Hart", "Rod", "Thorn", "Al", "Ed", "Wit", "Win", "Ham", "Lin", "Mor", "Sel", "Wy"],
    male: ["red", "mund", "wine", "wulf", "bert", "ric", "stan", "weard", "here", "helm", "gar", "frith", "wald", "sige", "noth", "heard", "mod", "ulf", "bald", "win", "ward", "mer", "las", "grim", "hun", "ard", "ran", "ling", "wig", "ferth", "hard", "hold", "rich", "thorn", "wick", "ley", "ton", "brand", "sten", "gil"],
    female: ["gyth", "flaed", "burh", "thryth", "swith", "wyn", "hild", "run", "leof", "giefu", "wynn", "ild", "ith", "a", "ena", "rid", "lind", "mae", "wen", "ora", "ys", "elle", "tha", "na", "heah", "is", "aine", "eth"],
  },
  northfolk: {
    first: ["Thor", "As", "Sig", "Ulf", "Hall", "Arn", "Bjorn", "Eir", "Gud", "Grim", "Hrafn", "Ing", "Kol", "Rag", "Sten", "Svein", "Tor", "Vig", "Hel", "Ey", "Frey", "Gunn", "Hjal", "Orm", "Ket", "Odd", "Rolf", "Sol", "Stein", "Thord", "Val", "Vest", "Yng", "Alf", "Berg", "Dag", "Finn", "Geir", "Hak", "Jor", "Kar", "Leif", "Mag", "Njal", "Rand", "Sval", "Tjod", "Ulv", "Vald"],
    male: ["mund", "ulf", "geir", "bjorn", "stein", "vald", "ketil", "orm", "ar", "ir", "brand", "grim", "leif", "rik", "fast", "gaut", "alf", "mar", "vard", "olf", "on", "ald", "nar", "ulv", "ger", "dan", "vid", "kel", "fred", "laf"],
    female: ["hild", "run", "dis", "gerd", "frid", "veig", "ny", "thora", "laug", "borg", "ja", "vor", "unn", "rid", "dra", "lin", "a", "fridr", "bjorg", "ey", "gunn", "katla", "ny", "elv", "lind", "sif", "ra", "vild", "trud"],
  },
  southron: {
    first: ["Aur", "Cass", "Marc", "Sev", "Tull", "Val", "Luc", "Ott", "Fabr", "Corv", "Lor", "Silv", "Mass", "Dec", "Quint", "Plac", "Rugg", "Teod", "Lav", "Flav", "Clem", "Prosp", "Fel", "Ser", "Gen", "Bened", "Vit", "Aug", "Cel", "Dom", "Fort", "Ign", "Jul", "Laur", "Max", "Nov", "Oct", "Pomp", "Rom", "Sab", "Ter", "Urb", "Vin", "Ales", "Bal", "Cor", "Emil", "Giul", "Ilar", "Leon"],
    male: ["ius", "ian", "o", "ino", "elio", "ardo", "enzo", "ato", "ilio", "esto", "ario", "ello", "andro", "imo", "us", "ano", "ero", "anzo", "iano", "ente", "uccio", "etto", "ondo", "erto", "iro"],
    female: ["ia", "ina", "ella", "a", "ana", "iana", "ilda", "etta", "anna", "ena", "essa", "aria", "iola", "ara", "unda", "ice", "ilia", "ora", "ena", "ita", "ella", "ina", "uccia", "ola", "iana"],
  },
  steppe: {
    first: ["Ar", "Bat", "Tem", "Tog", "Ul", "Kai", "Bor", "Al", "Kut", "Sar", "Bay", "Ota", "Mun", "Er", "Jal", "Kok", "Kara", "Ak", "Tash", "Bars", "Ilt", "Kul", "Sub", "Tol", "Yes", "Oz", "Chag", "Bek", "Dor", "Gan", "Khul", "Nog", "Sart", "Tul", "Ulj", "Zan", "Ay", "Bul", "Gul", "Kun"],
    male: ["tai", "bek", "dar", "mur", "tash", "khan", "ar", "uk", "tog", "bayar", "ten", "dei", "batur", "ulan", "tur", "chin", "temur", "slan", "rul", "jin", "gir", "kan", "sun", "bol"],
    female: ["ai", "ra", "na", "gul", "sun", "ka", "lai", "aya", "ul", "ilma", "jin", "erel", "ana", "sar", "uun", "tani", "zhan", "nar", "ira", "chi", "oyun", "tuya"],
  },
  highland: {
    first: ["Aed", "Bran", "Cath", "Con", "Dom", "Dun", "Eog", "Fer", "Fin", "Gorm", "Mor", "Niall", "Rua", "Tal", "Cad", "Gwyn", "Rhod", "Mael", "Ceann", "Dubh", "Fial", "Glas", "Lach", "Ard", "Mur", "Ail", "Brig", "Cair", "Eil", "Fion", "Iol", "Lio", "Mair", "Sorch", "Tay", "Owe", "Gil", "Cor", "Dar", "Ross"],
    male: ["an", "ach", "oc", "ain", "gal", "us", "egan", "ar", "ug", "ras", "ydd", "ion", "nall", "oran", "chad", "dan", "ri", "mor", "lan", "gus", "ard", "en"],
    female: ["ag", "wen", "ith", "a", "ena", "ona", "id", "eth", "ara", "ynn", "ail", "iona", "edd", "inne", "riad", "ghan", "sa", "rin", "elle", "an", "ead", "is"],
  },
  fenfolk: {
    first: ["Ger", "Hid", "Jel", "Folk", "Wy", "Douw", "Aert", "Sjo", "Wout", "Joost", "Pie", "Maar", "Ee", "Tjal", "Bon", "Sib", "Rem", "Ub", "Lam", "Hen", "Oed", "Rink", "Tie", "Wil", "Gerb", "Haik", "Ids", "Jap", "Kor", "Okk", "Sjoe", "Tet"],
    male: ["ert", "bout", "brand", "win", "mar", "ard", "o", "en", "rik", "olt", "and", "elm", "ger", "jan", "bren", "ke", "le", "mer", "es", "dert", "bald"],
    female: ["ke", "tje", "a", "ina", "je", "ske", "lien", "trud", "mie", "da", "wyn", "elke", "rina", "ske", "tsje", "dina", "etje", "wiep", "rich"],
  },
  rusk: {
    first: ["Vladi", "Yaro", "Svyato", "Mstis", "Rati", "Bogu", "Dobro", "Lyudo", "Mili", "Rado", "Slavo", "Stani", "Vse", "Zve", "Bori", "Branko", "Casi", "Dragi", "Gori", "Ivo", "Kazi", "Lyubo", "Mira", "Nede", "Ostro", "Pere", "Rosti", "Sobe", "Tveri", "Vyshe", "Zlato", "Bela", "Chesti", "Dali", "Gosto", "Volo"],
    male: ["mir", "slav", "dan", "gost", "bor", "rad", "polk", "vit", "mil", "voy", "mysl", "dar", "neg", "bog", "goy", "kol", "sil", "zar", "lyub", "ko"],
    female: ["mira", "slava", "dana", "ava", "ena", "ka", "na", "ya", "ila", "isha", "ruta", "ota", "unya", "ina", "goya", "lyuba", "vera", "rada", "zhana", "mila", "neda"],
  },
  imperial: {
    first: ["Basil", "Konstant", "Theod", "Niceph", "Alex", "Andron", "Leont", "Steph", "Demetr", "Theoph", "Eudok", "Chrys", "Kall", "Megal", "Phil", "Agath", "Anast", "Eus", "Herakl", "Isid", "Kosm", "Lysim", "Menel", "Nik", "Pant", "Sym", "Tim", "Xen", "Zen", "Arch", "Doro", "Eir", "Hel", "Kyr", "Myr", "Theo"],
    male: ["os", "ios", "as", "on", "ikos", "ides", "aios", "enos", "eus", "ates", "ias", "ikon", "oros", "akios", "ogenes", "ophilos", "odotos", "archos", "ikles"],
    female: ["a", "ia", "e", "issa", "ina", "ene", "ika", "ousa", "ea", "ais", "eia", "ira", "one", "ophano", "odora", "oklea", "andra", "inna"],
  },
  sandborn: {
    first: ["Tar", "Zah", "Rash", "Khal", "Idr", "Sam", "Dar", "Nav", "Far", "Jah", "Kas", "Mus", "Lay", "Sor", "Nad", "Yas", "Shir", "Am", "Rosh", "Dal", "Par", "Ash", "Bah", "Hus", "Jam", "Mah", "Qad", "Raz", "Sab", "Waf", "Zar", "Arsh", "Beh", "Gol", "Hab", "Kam", "Man", "Nas", "Rah", "Sal"],
    male: ["iq", "ir", "an", "im", "is", "een", "ad", "ukh", "ar", "id", "un", "ash", "uf", "ek", "ib", "az", "ur", "akh", "ul", "oud", "ush", "iyar", "dad"],
    female: ["a", "ira", "ah", "een", "ina", "ia", "iya", "ara", "una", "esh", "ana", "ila", "ya", "ide", "ifa", "ana", "assa", "oon", "ani", "isa"],
  },
  saltborn: {
    first: ["Gwen", "Kao", "Mor", "Yann", "Er", "Tris", "Jag", "Pet", "Lo", "Ron", "Ken", "Mae", "Gor", "Bri", "Kad", "Riw", "Tud", "Hoel", "Jud", "Konan", "Alan", "Daou", "Even", "Glaz", "Kerv", "Lan", "Nol", "Per", "Tanguy", "Ywa"],
    male: ["ole", "ec", "oc", "ann", "el", "ou", "ik", "ern", "ow", "ian", "en", "aric", "uz", "wal", "an", "rog", "vel", "zen"],
    female: ["enn", "a", "ig", "ez", "ella", "wenn", "ina", "ane", "ys", "orn", "ora", "elle", "enna", "aela", "anna", "ira"],
  },
  woodfolk: {
    first: ["Vai", "Ilma", "Kale", "Lem", "Ante", "Tap", "Jaak", "Rai", "Auk", "Dau", "Gedi", "Ai", "Kyl", "Mar", "Lou", "Ilo", "Laima", "Ves", "Aus", "Egl", "Kuu", "Tuu", "Paiv", "Sui", "Jar", "Met", "Kiv", "Revo", "Karh", "Kotk", "Ul", "Ar", "Hil", "Iiv", "Lyy", "Oti"],
    male: ["no", "ri", "vi", "ko", "to", "as", "is", "ari", "ovi", "ius", "anto", "uk", "o", "mo", "ppa", "kki", "las", "tas", "inas"],
    female: ["ka", "na", "ja", "ia", "le", "kki", "elle", "a", "ute", "ina", "lia", "ri", "nen", "sa", "ita", "ma", "ne", "e"],
  },
  crag: {
    first: ["Ait", "Ik", "Un", "Gork", "Ene", "Txom", "Ben", "Zuh", "Oi", "Mik", "As", "Ama", "Ainh", "Edur", "Iza", "Mai", "Ner", "Itz", "Gar", "Lei", "Ux", "Harr", "Ibar", "Mend", "Zub", "Elorr", "Ur", "Bel", "Gaz", "Erl"],
    male: ["or", "er", "ai", "ka", "ko", "in", "at", "aitz", "tz", "an", "ats", "ur", "eko", "on", "ixa", "ain", "uri", "ert", "be"],
    female: ["aia", "ia", "ne", "ro", "te", "ea", "iar", "azi", "ire", "ue", "a", "ane", "itz", "ara", "ene", "itxa", "uri"],
  },
  elven: {
    first: ["Ael", "Cael", "Thal", "Il", "Sae", "Fae", "Mir", "Val", "Is", "Cor", "Syl", "Ith", "Nae", "Cel", "Ely", "Ys", "Ar", "Gal", "Lor", "Elen", "Aur", "Vaer", "Thae", "Ilv", "Quel", "Tir", "Nim", "Sol", "Ean", "Lin", "Myr", "Orl", "Rhi", "Sere", "Tael", "Yl", "Alan", "Ever", "Fin", "Hal"],
    male: ["ion", "or", "as", "aren", "ivar", "ael", "inor", "eth", "anis", "ador", "andil", "orien", "elas", "imar", "ondir", "aith", "eros", "ilan", "endil", "aron", "thas", "valor", "andor", "ithil"],
    female: ["iel", "ira", "ith", "ael", "ara", "eia", "ianne", "ys", "ela", "riel", "wyn", "aleth", "isse", "andra", "ielle", "ewen", "aria", "ithra", "eline", "aris", "ena", "ynne", "iwen", "aine"],
  },
  sylvan: {
    first: ["Fen", "Syl", "Riv", "Thar", "Kes", "Yar", "Bram", "Wren", "Sor", "Bri", "Row", "Lin", "Tan", "Ash", "Hol", "Fern", "Moss", "Haz", "Wil", "Thorn", "Oak", "Elm", "Bir", "Lark"],
    male: ["an", "as", "en", "ar", "in", "wick", "rel", "ow", "ith", "or", "ek", "ash"],
    female: ["a", "na", "ra", "ys", "el", "ia", "lyn", "issa", "ena", "rin", "wen", "ae"],
  },
  seaelf: {
    first: ["Mar", "Ner", "Thalass", "Ulm", "Cor", "Sal", "Lir", "Ear", "Gwa", "Aqu", "Wav", "Tid", "Pearl", "Fo", "Mae"],
    male: ["elon", "ion", "or", "anor", "uin", "eth", "ar", "ennor", "ul", "aris"],
    female: ["issa", "is", "alie", "wen", "ine", "ea", "iel", "essa", "orra", "elle"],
  },
  drow: {
    first: ["Vel", "Zav", "Ilth", "Ryz", "Xor", "Jhae", "Kel", "Zhes", "Ilv", "Qyr", "Shyn", "Chal", "Myr", "Vex", "Ulz", "Nhal", "Ssir", "Gren", "Aul", "Dhaun", "Eryl", "Fae", "Kys", "Lir", "Mal", "Nym", "Phyr", "Rhy", "Szor", "Tla", "Vae", "Xal", "Yaz", "Zir"],
    male: ["kyn", "rith", "thar", "zan", "uth", "ryl", "vozz", "yss", "ar", "eth", "ryn", "vin", "ix", "ath", "ozz", "aun", "orl", "ozt", "ider", "ymar"],
    female: ["yra", "aeth", "ra", "dra", "vys", "ithra", "ira", "ae", "iara", "yne", "ess", "ith", "ylla", "zra", "inae", "iss", "ystra", "eira", "vrae"],
  },
  dwarven: {
    first: ["Bran", "Dur", "Hald", "Korv", "Morg", "Thor", "Ulm", "Grund", "Baz", "Tharv", "Rok", "Dag", "Hild", "Brun", "Grim", "Kol", "Marg", "Ruth", "Ing", "Sig", "Bal", "Fal", "Gor", "Har", "Kaz", "Lok", "Nor", "Orn", "Thrar", "Ulf", "Vor", "Frer", "Nal", "Tork", "Brom", "Gund"],
    male: ["nok", "grim", "rek", "vund", "rum", "adin", "mok", "ar", "rik", "vek", "kan", "mund", "in", "ok", "um", "rim", "dur", "ak", "orn", "bur", "dain", "ri", "gar", "nar", "dok", "brand"],
    female: ["ra", "na", "dis", "a", "la", "ga", "hild", "vild", "dra", "un", "ika", "da", "rid", "gerd", "ia", "eth", "ila", "rinn", "bera", "ona", "thra"],
  },
  hilldwarf: {
    first: ["Bod", "Gab", "Hob", "Mun", "Rud", "Tob", "Wol", "Bram", "Dob", "Fad", "Grob", "Lom", "Nob", "Ord", "Pud", "Tum"],
    male: ["i", "o", "ur", "in", "ard", "bo", "ul", "ock", "dur", "ble"],
    female: ["a", "i", "ella", "da", "ruth", "ina", "eth", "bel", "ra"],
  },
  orcish: {
    first: ["Gruk", "Mor", "Thr", "Ush", "Zag", "Brak", "Dor", "Ruz", "Kru", "Rag", "Gho", "Shar", "Bol", "Urz", "Mog", "Yaz", "Krag", "Dur", "Gor", "Lug", "Nar", "Skar", "Ug", "Zog", "Azg", "Bur", "Gash", "Hruk", "Mal", "Rot"],
    male: ["ak", "ug", "osh", "uz", "gor", "rak", "dush", "mog", "grot", "nak", "bag", "zug", "lok", "ash", "ruk", "thak", "gash", "nok", "duk"],
    female: ["a", "asha", "uza", "ga", "ruk", "ka", "ogha", "esh", "ura", "gha", "ola", "rza", "ra", "ba"],
  },
  ashorc: {
    first: ["Kha", "Tor", "Ash", "Mor", "Sath", "Neb", "Drum", "Uma", "Rah", "Ton", "Gro", "Hes"],
    male: ["ka", "rum", "tan", "oth", "uun", "akh", "ash", "om", "rak"],
    female: ["ka", "ana", "esh", "ra", "uma", "ith", "aya", "na"],
  },
  goblin: {
    first: ["Snik", "Grub", "Zit", "Pok", "Nib", "Skrag", "Wiz", "Fleck", "Nix", "Snag", "Pib", "Griz", "Wik", "Gob", "Rat", "Sneak", "Twitch", "Mug", "Blip", "Zap"],
    male: ["kit", "nob", "zit", "bler", "le", "ik", "it", "ix", "gub", "snik", "wick", "nik", "bit"],
    female: ["ie", "ga", "la", "za", "zle", "ka", "ika", "ee", "itta", "nix", "ibb", "ella", "ida"],
  },
  halfling: {
    first: ["Tob", "Hob", "Barn", "Os", "Ruf", "Bart", "Dod", "Wil", "Ros", "Mari", "Dais", "Prim", "Tans", "Pop", "Lav", "Myrt", "Haz", "Pe", "Clo", "Blue", "Mer", "Fen", "Gil", "Lot", "Ned", "Pip", "Sam", "Tam", "Ad", "Bel", "Cor", "Em", "Ful", "Lil", "Mil", "Nel", "Odo", "Pol", "Rob", "Wen"],
    male: ["in", "art", "aby", "born", "us", "leby", "dy", "mot", "o", "kin", "ry", "ard", "wise", "bert", "lo", "mund", "rin", "ton", "dock", "ble"],
    female: ["ie", "gold", "y", "rose", "sy", "py", "inia", "le", "el", "ony", "ver", "bell", "a", "ella", "ina", "belle", "et", "ly", "mae", "lina"],
  },
  riverling: {
    first: ["Reed", "Eel", "Ott", "Wil", "Mud", "Duck", "Fer", "Lil", "Rush", "Weir", "Bob", "Pad", "Sal", "Tad"],
    male: ["o", "ey", "in", "son", "ard", "y", "ock"],
    female: ["a", "ie", "y", "ina", "elle", "ey", "ette"],
  },
};

/** More elements per language (merged into ELEMENTS below). */
const MORE: Record<string, Partial<Elements>> = {
  marcher: {
    first: ["Aelf", "Beald", "Burg", "Cen", "Cyn", "Dryht", "Eorm", "Fris", "Gisl", "Heath", "Hroth", "Lind", "Neth", "Peoht", "Raed", "Sceaft", "Theod", "Thur", "Ulf", "Weald", "Weoh", "Wiht", "Wulfa", "Ash", "Bram", "Brock", "Cran", "Ell", "Fen", "Gal", "Hawk", "Kel", "Lark", "Mart", "Oak", "Pell", "Quin", "Reg", "Rush", "Tam", "Wat", "Yar"],
    male: ["ing", "mer", "ham", "dred", "wy", "bern", "rad", "weald", "wold", "ock", "et", "in", "ald", "ric", "ell", "ham", "ard", "ley", "on"],
    female: ["wara", "eda", "ina", "etta", "anne", "rose", "maud", "ys", "is", "ette", "ilda", "wyth", "dith", "elda"],
  },
  northfolk: {
    first: ["Aud", "Bard", "Bo", "Ein", "Fast", "Gjaf", "Hall", "Hild", "Hroald", "Isle", "Jarn", "Kjar", "Lod", "Mog", "Nor", "Rann", "Sae", "Skjal", "Snor", "Thjod", "Tyr", "Ulf", "Vemund", "Yr", "Bjal", "Grun", "Hjor", "Kaal", "Olv", "Raf"],
    male: ["bard", "bjarn", "finn", "frid", "gar", "hall", "hjalm", "kar", "mod", "nott", "rek", "skeggi", "steinn", "torf", "ulfr", "var", "vid", "ar"],
    female: ["alfa", "bera", "dis", "eydis", "fridr", "gunnr", "hild", "ingr", "ljot", "ny", "rafa", "signy", "sol", "tora", "unna", "vigdis"],
  },
  southron: {
    first: ["Adr", "Alb", "Ambr", "Ans", "Arn", "Bart", "Bern", "Cesar", "Ciri", "Cosm", "Dant", "Ezio", "Ferd", "Filip", "Gasp", "Gid", "Ipp", "Lamb", "Lean", "Manf", "Matt", "Nicc", "Orazi", "Pier", "Raff", "Ricc", "Sandr", "Simon", "Tom", "Umbert", "Vasc", "Zen"],
    male: ["aldo", "ardo", "ilio", "ofrio", "olo", "uzzo", "eo", "elmo", "ido", "aso", "ante", "ore", "ezio"],
    female: ["alda", "elina", "etta", "ilia", "ulia", "ona", "ita", "uzza", "essa", "ida", "ina", "anna", "ea"],
  },
  steppe: {
    first: ["Altan", "Arig", "Belgu", "Buyan", "Chil", "Dayan", "Erd", "Gerel", "Jebe", "Khas", "Mongke", "Narin", "Oyu", "Sech", "Tolu", "Tumen", "Yisu", "Zur", "Aisu", "Buqa", "Daga", "Khuyag", "Orkh", "Suren"],
    male: ["bator", "gei", "mergen", "qan", "tei", "tegin", "jir", "sar", "dai", "nog"],
    female: ["gerel", "maa", "tsetseg", "hun", "nai", "jin", "dari", "ulun", "boro", "zaya"],
  },
  highland: {
    first: ["Ail", "Art", "Beath", "Cail", "Cinn", "Dar", "Eamh", "Fearch", "Garbh", "Iain", "Mal", "Neach", "Rath", "Sean", "Teag", "Tor", "Uist", "Cyn", "Dyf", "Gwal", "Hyw", "Ior", "Llew", "Madog", "Pryd", "Tegw"],
    male: ["ail", "ann", "bhar", "dach", "lan", "nach", "ric", "wal", "fydd", "dwr", "fan", "gar"],
    female: ["each", "ait", "inne", "ghal", "wen", "ydd", "fa", "lys", "rid", "nait", "mair"],
  },
  fenfolk: { first: ["Ab", "Bert", "Claes", "Dirk", "Evert", "Frans", "Gijs", "Hen", "Igg", "Jur", "Krijn", "Ludo", "Marten", "Nol", "Otte", "Reind", "Siem", "Taeke", "Wim", "Yde"], male: ["dert", "mer", "ke", "le", "e", "ard", "bert"], female: ["tje", "ke", "na", "lien", "je", "dina", "tske"] },
  rusk: { first: ["Bogda", "Budi", "Cheslav", "Desi", "Gleb", "Igor", "Kosta", "Leo", "Mstivo", "Nesto", "Okt", "Pribi", "Rogvo", "Svet", "Tiho", "Velimi", "Vyache", "Yasno", "Zhiro", "Dobri"], male: ["slav", "mir", "dan", "bor", "tekh", "voy", "gor", "gnev", "lav", "mil"], female: ["slava", "mira", "na", "ka", "rada", "zora", "nka", "lya", "sha"] },
  imperial: { first: ["Akak", "Anth", "Bard", "Chari", "Diog", "Euphem", "Gregor", "Hyp", "Ioann", "Kalliop", "Manoue", "Neoph", "Olymp", "Pelag", "Romu", "Sophr", "Tharr", "Zoe", "Ignat", "Lukas"], male: ["ios", "ianos", "ophoros", "eios", "ikios", "atios", "ulos"], female: ["ia", "ane", "ousa", "e", "ina", "ope", "ika", "ana"] },
  sandborn: { first: ["Ahm", "Bas", "Dav", "Fir", "Ghaz", "Hak", "Isk", "Jaf", "Kav", "Lut", "Mir", "Nur", "Omar", "Qas", "Rust", "Shah", "Tah", "Vah", "Yus", "Zein"], male: ["ad", "ar", "ood", "an", "iz", "am", "ush", "deh"], female: ["eh", "ira", "aneh", "ine", "ana", "ide", "ara", "ush"] },
  saltborn: { first: ["Arz", "Bleiz", "Dew", "Erw", "Gael", "Iwen", "Jos", "Kaou", "Lukaz", "Malo", "Nedel", "Paol", "Riok", "Salaun", "Tual", "Yezek"], male: ["ann", "ic", "ec", "an", "ol", "uz"], female: ["ez", "enn", "ig", "a", "elle", "ane"] },
  woodfolk: { first: ["Eino", "Hann", "Inkeri", "Joni", "Kaar", "Lauri", "Mikk", "Niil", "Ossi", "Pek", "Riik", "Sant", "Teem", "Urh", "Vill", "Algir", "Ram", "Vyt", "Zyg", "Tom"], male: ["o", "i", "as", "us", "ko", "vi", "mo"], female: ["a", "i", "e", "ne", "ja", "le", "te"] },
  seaelf: { first: ["Brine", "Cael", "Coral", "Dun", "Eir", "Fael", "Gul", "Hael", "Isl", "Kelp", "Lun", "Mael", "Naut", "Oce", "Pel", "Ril", "Sea", "Shal", "Spray", "Ther", "Ul", "Ves", "Wae", "Ysl"], male: ["andor", "aris", "ennon", "ilar", "orrin", "uan", "ellen", "arion"], female: ["ara", "enna", "ilis", "orra", "ywen", "aelle", "issa", "inae"] },
  ashorc: { first: ["Brak", "Char", "Dhar", "Emb", "Gur", "Hakh", "Kor", "Lokh", "Murr", "Nakh", "Ogh", "Rukh", "Skal", "Thul", "Ukh", "Vor", "Yag", "Zhar", "Ash", "Cind", "Smok", "Drak"], male: ["gar", "dum", "akh", "ur", "mak", "tor", "nul", "ash"], female: ["ari", "uma", "esha", "ka", "ra", "na", "itha", "aya"] },
  riverling: { first: ["Brook", "Cress", "Dab", "Ebb", "Fin", "Gud", "Hob", "Jib", "Kip", "Lob", "Minn", "Ned", "Ott", "Perch", "Quill", "Rud", "Sedge", "Tench", "Wad", "Wren"], male: ["kin", "wick", "ley", "o", "by", "ard", "ton", "y"], female: ["a", "ie", "elle", "ina", "ly", "wyn", "ette", "y"] },
  crag: { first: ["Andoni", "Bitor", "Danel", "Eder", "Ganix", "Haritz", "Imanol", "Jon", "Kepa", "Luken", "Manex", "Oinatz", "Peio", "Xabi", "Zigor"], male: ["tz", "ko", "an", "en", "ix", "ol"], female: ["ne", "a", "itz", "e", "ia", "ari"] },
  elven: { first: ["Aerin", "Bel", "Ciar", "Dael", "Ere", "Feyr", "Gwae", "Ilar", "Lae", "Maeg", "Nael", "Oril", "Phae", "Rael", "Sael", "Tirn", "Uval", "Vael", "Wyl", "Xil", "Yae", "Zeph"], male: ["andir", "ennor", "orin", "ithar", "aelor", "ivan", "amir", "unor"], female: ["anna", "ewyn", "ilith", "oriel", "ysse", "aenna", "imae", "ilaith"] },
  drow: { first: ["Aun", "Belv", "Chess", "Dril", "Elv", "Ghel", "Haer", "Iymr", "Jhul", "Krae", "Lael", "Mazr", "Nhil", "Olor", "Pell", "Quil", "Rauv", "Sabr", "Tzar", "Ulv", "Vhal", "Xun", "Yaz", "Zesh"], male: ["oz", "ryn", "dar", "aun", "ozz", "ym", "rath"], female: ["ae", "yne", "ra", "eth", "ira", "inra", "dra"] },
  dwarven: { first: ["Adr", "Belg", "Dorn", "Eber", "Fargr", "Hroth", "Ibun", "Jarn", "Kildr", "Malg", "Norr", "Orm", "Rurik", "Skor", "Tak", "Ung", "Vond", "Yorn", "Zulg", "Aud", "Brim", "Drak", "Gruf"], male: ["grim", "dek", "ur", "mok", "brak", "drin", "gar", "lin", "rok"], female: ["dis", "run", "hild", "vild", "a", "na", "ka", "ga"] },
  orcish: { first: ["Agh", "Bash", "Crag", "Dag", "Fang", "Gnash", "Hak", "Jar", "Kill", "Lurk", "Mash", "Nug", "Obl", "Prak", "Rip", "Snag", "Tusk", "Uth", "Vrak", "Wurg", "Yag", "Zub"], male: ["gul", "bur", "nash", "grub", "dak", "rog", "zag", "kul"], female: ["ka", "gha", "sha", "ru", "za", "ga"] },
  halfling: { first: ["Bilt", "Dudo", "Erl", "Fosco", "Hug", "Isen", "Jem", "Kip", "Largo", "Mosc", "Nob", "Otho", "Pud", "Ror", "Seth", "Tod", "Ulf", "Wilc", "Bree", "Cam", "Dahl", "Fay", "Ivy", "Junip", "Kit", "Lob", "Mim", "Nim", "Pansy", "Quill", "Rue", "Saff", "Tilly", "Wyn"], male: ["o", "ick", "ard", "bert", "y", "kin", "son"], female: ["ie", "a", "y", "et", "ina", "bell", "mae", "ly"] },
};
/** A third helping for the peoples whose names were thinnest. */
const EXTRA: Record<string, Partial<Elements>> = {
  dwarven: {
    first: ["Agn", "Bard", "Bodr", "Dalg", "Dorg", "Eitr", "Fjal", "Gald", "Gorm", "Hagr", "Hjorg", "Isarn", "Joth", "Kagr", "Karl", "Kvas", "Magn", "Mund", "Nidr", "Oddg", "Ragn", "Rolf", "Sindr", "Skald", "Snorr", "Stur", "Tyrd", "Ulb", "Vagn", "Vigr", "Yngr", "Bjarg", "Drom", "Fross", "Galm", "Hrod", "Jorm", "Kald", "Lodr", "Muld", "Ruld", "Strom", "Thrym", "Ugr", "Varg", "Bram", "Dorr", "Grom"],
    male: ["ak", "bald", "bek", "bor", "dal", "din", "drik", "fast", "garn", "helm", "kil", "mar", "nir", "orm", "rak", "ram", "stein", "thor", "ulf", "vin", "vor", "wald", "unn", "ek"],
    female: ["borg", "dra", "fra", "gerd", "gunn", "heid", "laug", "rinda", "runa", "thild", "ve", "veig", "vor", "unn", "a", "ja", "ny", "ra", "sa", "ta"],
  },
  orcish: {
    first: ["Ark", "Brug", "Durz", "Ghaz", "Hork", "Kurg", "Murz", "Narg", "Orb", "Rukh", "Shag", "Snag", "Thrug", "Ulg", "Vrug", "Yarg", "Zurg", "Dush", "Gaz", "Gol", "Kar", "Mug", "Nub", "Ozg", "Rag", "Sha", "Ugl", "Zak"],
    male: ["arg", "dak", "ghul", "gul", "kash", "mak", "nar", "ok", "rash", "rok", "shak", "tar", "uk", "urz", "zak", "zug"],
    female: ["agha", "ash", "atha", "ga", "ka", "gra", "osha", "rusha", "uga", "urka", "za", "zha"],
  },
  halfling: {
    first: ["Ambr", "Ard", "Bard", "Benn", "Bram", "Cal", "Cob", "Dain", "Dell", "Edd", "Ferd", "Garr", "Hal", "Harl", "Iv", "Jas", "Ket", "Lark", "Lyd", "Mabb", "Morr", "Nett", "Olly", "Perr", "Quin", "Ralf", "Sim", "Tibb", "Tom", "Tull", "Vinn", "Wat", "Will", "Aster", "Bess", "Bry", "Cis", "Dor", "Els", "Flor", "Gert", "Het", "Jin", "Kit", "Let", "Mag", "Nan", "Op", "Pru", "Ros", "Suk", "Tess", "Win"],
    male: ["ric", "wick", "by", "ham", "ley", "well", "kins", "nell", "worth", "mond", "ias", "ry", "ford", "ock", "ton", "win"],
    female: ["ie", "ina", "etta", "ella", "anne", "lyn", "rose", "mae", "bell", "dina", "ly", "isa", "a", "et"],
  },
  northfolk: {
    first: ["Aesk", "Bolv", "Brynj", "Egil", "Eyst", "Finnb", "Gizur", "Grjot", "Hafl", "Hoskuld", "Hrut", "Illug", "Jokul", "Kalf", "Lyting", "Mord", "Ospak", "Ref", "Saem", "Skapt", "Starkad", "Thorg", "Ulfh", "Vemund", "Ari", "Bersi", "Gest", "Hord", "Ketil", "Ljot", "Ozur", "Sigt", "Tind", "Vagn"],
    male: ["mund", "olf", "ar", "geir", "rek", "ketil", "bjorn", "grim", "steinn", "vard", "ulf", "kell", "thor", "valdi", "brandr", "frodi"],
    female: ["hildr", "rid", "dis", "bjorg", "gunn", "ny", "veig", "laug", "unn", "elf", "katla", "frida", "ey", "thora", "gerd", "sif"],
  },
};
for (const [id, more] of Object.entries(EXTRA)) {
  const e = ELEMENTS[id];
  if (!e) continue;
  for (const k of ["first", "male", "female"] as const) for (const x of more[k] ?? []) if (!e[k].includes(x)) e[k].push(x);
}
for (const [id, more] of Object.entries(MORE)) {
  const e = ELEMENTS[id];
  if (!e) continue;
  const add = (a: string[], b?: string[]) => { for (const x of b ?? []) if (!a.includes(x)) a.push(x); };
  add(e.first, more.first);
  add(e.male, more.male);
  add(e.female, more.female);
}
