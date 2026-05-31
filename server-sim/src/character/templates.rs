//! Class template const data for character creation.
//!
//! ⏳ DEFERRED-EFFECT MARKER: Strategy-category skills (Marching=35, Command=36,
//! Logistics=37, SiegeTactics=38) and Farming/Agricultural skills (Agriculture=27,
//! AnimalCare=28, Mechanics=23) are FOUNDATION-ONLY in P3.1 — the SkillKind
//! discriminant + XP leveling exist, but their world-EFFECTS need P4/P5/P7 systems
//! that do not exist yet. These appear as starting_skill_focuses data ONLY.
//! Do NOT wire any combat/economy/siege effect.

/// Social stratum (estrato) of a character class.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Estrato {
    Rural,
    Urbano,
    Enlistado,
    Instruido,
    Marginal,
}

/// Static data template for a character origin class.
#[derive(Debug, Clone, Copy)]
pub struct ClassTemplate {
    /// 0-based class index (0..24)
    pub id: u8,
    /// Display name
    pub name: &'static str,
    /// Social stratum
    pub estrato: Estrato,
    /// Attribute bonuses [STR, DEX, CON, INT, WIS, CHA] — D-01 canonical order.
    /// Vigor→STR=0, Control→DEX=1, Entereza→CON=2, Erudición→INT=3, Astucia→WIS=4, Carisma→CHA=5.
    pub stat_bonuses: [i8; 6],
    /// Skill discriminant values (SkillKind as u8) for starting skill focuses.
    pub starting_skill_focuses: &'static [u8],
    /// Starting equipment item identifiers (kebab-case; P5 inventory system parses these).
    pub starting_equipment: &'static [&'static str],
}

// Compile-time assertion: exactly 25 class templates
const _: () = assert!(CLASS_TEMPLATES.len() == 25);

/// All 25 origin class templates.
///
/// Attribute bonus order: [STR(Vigor), DEX(Control), CON(Entereza), INT(Erudición), WIS(Astucia), CHA(Carisma)]
/// Skill mapping from CLASSES-CATALOG.md:
///   Archery→Aiming(13), Trapping→Trapping(34), Foraging→Foraging(32), Axe→Axe(6),
///   Carpentry→Carpentry(16), Strength→Strength(1), Knapping→Knapping(21), Masonry→Masonry(22),
///   Blacksmithing→Blacksmithing(15), Tailoring→Tailoring(25), First Aid→FirstAid(30),
///   Spear→Spear(12), Long Blade→LongBlade(7), Short Blade→ShortBlade(10), Short Blunt→ShortBlunt(11),
///   Long Blunt→LongBlunt(8), Crossbow→Aiming(13), Reloading→Reloading(14),
///   Lightfooted→Lightfooted(2), Nimble→Nimble(3), Sneaking→Sneaking(5),
///   Animal Care→AnimalCare(28), Fitness→Fitness(0), Maintenance→Maintenance(9),
///   Welding→Welding(26), Lore→Command(36), Running→Running(4), Tracking→Tracking(33),
///   Glassmaking→Glassmaking(20), Cooking→Cooking(18), Butchering→Butchering(29),
///   Fishing→Fishing(31)
pub const CLASS_TEMPLATES: [ClassTemplate; 25] = [
    // --- Estrato I: Rural (0–4) ---
    ClassTemplate {
        id: 0,
        name: "Cazador Furtivo",
        estrato: Estrato::Rural,
        // Control+2, Astucia+1 → DEX+2, WIS+1
        stat_bonuses: [0, 2, 0, 0, 1, 0],
        starting_skill_focuses: &[13, 34, 32], // Aiming, Trapping, Foraging
        starting_equipment: &["hunting_bow", "quiver", "field_knife", "camo_clothes"],
    },
    ClassTemplate {
        id: 1,
        name: "Leñador",
        estrato: Estrato::Rural,
        // Vigor+2, Entereza+1 → STR+2, CON+1
        stat_bonuses: [2, 0, 1, 0, 0, 0],
        starting_skill_focuses: &[6, 16, 1], // Axe, Carpentry, Strength
        starting_equipment: &["felling_axe", "leather_workwear", "boots"],
    },
    ClassTemplate {
        id: 2,
        name: "Minero",
        estrato: Estrato::Rural,
        // Entereza+2, Vigor+1 → CON+2, STR+1
        stat_bonuses: [1, 0, 2, 0, 0, 0],
        starting_skill_focuses: &[21, 1, 9], // Knapping, Strength, Maintenance
        starting_equipment: &["pickaxe", "lantern", "reinforced_workwear", "rations"],
    },
    ClassTemplate {
        id: 3,
        name: "Pastor de Cabras",
        estrato: Estrato::Rural,
        // Astucia+2, Carisma+1 → WIS+2, CHA+1
        stat_bonuses: [0, 0, 0, 0, 2, 1],
        starting_skill_focuses: &[12, 28, 32], // Spear, AnimalCare, Foraging
        starting_equipment: &["wooden_spear", "herder_pouch", "hide_coat"],
    },
    ClassTemplate {
        id: 4,
        name: "Colono de Frontera",
        estrato: Estrato::Rural,
        // Entereza+2, Vigor+1 → CON+2, STR+1
        stat_bonuses: [1, 0, 2, 0, 0, 0],
        starting_skill_focuses: &[22, 16, 32], // Masonry, Carpentry, Foraging
        starting_equipment: &["farm_tools", "seed_sack", "leather_jerkin"],
    },
    // --- Estrato II: Urbano (5–9) ---
    ClassTemplate {
        id: 5,
        name: "Aprendiz de Herrero",
        estrato: Estrato::Urbano,
        // Vigor+2, Entereza+1 → STR+2, CON+1
        stat_bonuses: [2, 0, 1, 0, 0, 0],
        starting_skill_focuses: &[15, 11, 26], // Blacksmithing, ShortBlunt, Welding
        starting_equipment: &["forge_hammer", "tongs", "leather_apron"],
    },
    ClassTemplate {
        id: 6,
        name: "Sastre de Gremio",
        estrato: Estrato::Urbano,
        // Control+2, Carisma+1 → DEX+2, CHA+1
        stat_bonuses: [0, 2, 0, 0, 0, 1],
        starting_skill_focuses: &[25, 2, 3], // Tailoring, Lightfooted, Nimble
        starting_equipment: &["sewing_tools", "cloth", "linen_garb"],
    },
    ClassTemplate {
        id: 7,
        name: "Picapedrero",
        estrato: Estrato::Urbano,
        // Entereza+2, Vigor+1 → CON+2, STR+1
        stat_bonuses: [1, 0, 2, 0, 0, 0],
        starting_skill_focuses: &[22, 8, 21], // Masonry, LongBlunt, Knapping
        starting_equipment: &["mason_tools", "chisel", "apron", "goggles"],
    },
    ClassTemplate {
        id: 8,
        name: "Carpintero",
        estrato: Estrato::Urbano,
        // Entereza+2, Control+1 → CON+2, DEX+1
        stat_bonuses: [0, 1, 2, 0, 0, 0],
        starting_skill_focuses: &[16, 1, 9], // Carpentry, Strength, Maintenance
        starting_equipment: &["carpentry_tools", "planks", "robust_workwear"],
    },
    ClassTemplate {
        id: 9,
        name: "Escribiente de Almacén",
        estrato: Estrato::Urbano,
        // Erudición+2, Carisma+1 → INT+2, CHA+1
        stat_bonuses: [0, 0, 0, 2, 0, 1],
        starting_skill_focuses: &[36, 18, 3], // Command(Lore), Cooking, Nimble
        starting_equipment: &["writing_tools", "ledger", "defense_dagger", "linen_civilian"],
    },
    // --- Estrato III: Enlistado (10–14) ---
    ClassTemplate {
        id: 10,
        name: "Escudero de Campaña",
        estrato: Estrato::Enlistado,
        // Vigor+2, Entereza+1 → STR+2, CON+1
        stat_bonuses: [2, 0, 1, 0, 0, 0],
        starting_skill_focuses: &[7, 28, 0], // LongBlade, AnimalCare, Fitness
        starting_equipment: &["short_iron_sword", "wood_shield", "gambeson", "travel_rations"],
    },
    ClassTemplate {
        id: 11,
        name: "Guardia de Puerta",
        estrato: Estrato::Enlistado,
        // Entereza+2, Control+1 → CON+2, DEX+1
        stat_bonuses: [0, 1, 2, 0, 0, 0],
        starting_skill_focuses: &[12, 30, 11], // Spear, FirstAid, ShortBlunt
        starting_equipment: &["military_spear", "iron_helm", "guard_tabard", "club"],
    },
    ClassTemplate {
        id: 12,
        name: "Ballestero Mercenario",
        estrato: Estrato::Enlistado,
        // Control+2, Entereza+1 → DEX+2, CON+1
        stat_bonuses: [0, 2, 1, 0, 0, 0],
        starting_skill_focuses: &[13, 14, 9], // Aiming(Crossbow), Reloading, Maintenance
        starting_equipment: &["light_crossbow", "bolts", "mail_coif", "worn_gambeson"],
    },
    ClassTemplate {
        id: 13,
        name: "Buscavidas del Foso",
        estrato: Estrato::Enlistado,
        // Vigor+2, Entereza+1 → STR+2, CON+1
        stat_bonuses: [2, 0, 1, 0, 0, 0],
        starting_skill_focuses: &[1, 0, 11], // Strength, Fitness, ShortBlunt
        starting_equipment: &["leather_hand_guards", "leather_pauldron", "worn_linen", "combat_wraps"],
    },
    ClassTemplate {
        id: 14,
        name: "Explorador de Vanguardia",
        estrato: Estrato::Enlistado,
        // Astucia+2, Control+1 → WIS+2, DEX+1
        stat_bonuses: [0, 1, 0, 0, 2, 0],
        starting_skill_focuses: &[33, 28, 5], // Tracking, AnimalCare, Sneaking
        starting_equipment: &["light_spear", "short_bow", "travel_mount", "light_leather_armor"],
    },
    // --- Estrato IV: Instruido (15–19) ---
    ClassTemplate {
        id: 15,
        name: "Sanador de Campaña",
        estrato: Estrato::Instruido,
        // Erudición+2, Carisma+1 → INT+2, CHA+1
        stat_bonuses: [0, 0, 0, 2, 0, 1],
        starting_skill_focuses: &[30, 36, 29], // FirstAid, Command(Lore), Butchering
        starting_equipment: &["medical_kit", "bandages", "salves", "field_clothes"],
    },
    ClassTemplate {
        id: 16,
        name: "Apotecario Alquimista",
        estrato: Estrato::Instruido,
        // Erudición+2, Astucia+1 → INT+2, WIS+1
        stat_bonuses: [0, 0, 0, 2, 1, 0],
        starting_skill_focuses: &[20, 32, 30], // Glassmaking, Foraging, FirstAid
        starting_equipment: &["glass_vials", "alchemy_kit", "flammable_reagents", "study_robe"],
    },
    ClassTemplate {
        id: 17,
        name: "Monje Copista",
        estrato: Estrato::Instruido,
        // Erudición+2, Carisma+1 → INT+2, CHA+1
        stat_bonuses: [0, 0, 0, 2, 0, 1],
        starting_skill_focuses: &[36, 18, 2], // Command(Lore), Cooking, Lightfooted
        starting_equipment: &["writing_tools", "blank_parchment", "staff", "sandals"],
    },
    ClassTemplate {
        id: 18,
        name: "Cobrador de Diezmos",
        estrato: Estrato::Instruido,
        // Carisma+2, Erudición+1 → CHA+2, INT+1
        stat_bonuses: [0, 0, 0, 1, 0, 2],
        starting_skill_focuses: &[36, 0, 3], // Command(Lore), Fitness, Nimble
        starting_equipment: &["coin_scale", "silver_pouch", "measuring_rod", "linen_tunic"],
    },
    ClassTemplate {
        id: 19,
        name: "Heraldo de la Corte",
        estrato: Estrato::Instruido,
        // Carisma+2, Control+1 → CHA+2, DEX+1
        stat_bonuses: [0, 1, 0, 0, 0, 2],
        starting_skill_focuses: &[3, 36, 4], // Nimble, Command(Lore), Running
        starting_equipment: &["bronze_horn", "heraldic_tabard", "safe_conduct", "riding_boots"],
    },
    // --- Estrato V: Marginal (20–24) ---
    ClassTemplate {
        id: 20,
        name: "Cazador de Ratas",
        estrato: Estrato::Marginal,
        // Astucia+2, Control+1 → WIS+2, DEX+1
        stat_bonuses: [0, 1, 0, 0, 2, 0],
        starting_skill_focuses: &[34, 2, 10], // Trapping, Lightfooted, ShortBlade
        starting_equipment: &["leather_sling", "hooked_staff", "oil_lantern", "burlap_sack"],
    },
    ClassTemplate {
        id: 21,
        name: "Ladrón de Tumbas",
        estrato: Estrato::Marginal,
        // Astucia+2, Vigor+1 → WIS+2, STR+1
        stat_bonuses: [1, 0, 0, 0, 2, 0],
        starting_skill_focuses: &[21, 1, 2], // Knapping, Strength, Lightfooted
        starting_equipment: &["shovel", "hooked_rope", "tallow_lantern", "dark_hooded_clothes"],
    },
    ClassTemplate {
        id: 22,
        name: "Contrabandista de Ribera",
        estrato: Estrato::Marginal,
        // Control+2, Astucia+1 → DEX+2, WIS+1
        stat_bonuses: [0, 2, 0, 0, 1, 0],
        starting_skill_focuses: &[2, 5, 31], // Lightfooted, Sneaking, Fishing
        starting_equipment: &["defense_dagger", "hooded_lantern", "contraband_goods", "waterproof_leather"],
    },
    ClassTemplate {
        id: 23,
        name: "Corta-bolsas",
        estrato: Estrato::Marginal,
        // Control+2, Astucia+1 → DEX+2, WIS+1
        stat_bonuses: [0, 2, 0, 0, 1, 0],
        starting_skill_focuses: &[2, 5, 10], // Lightfooted, Sneaking, ShortBlade
        starting_equipment: &["hidden_knife", "iron_lockpicks", "light_dark_clothes", "hidden_pocket_pouch"],
    },
    ClassTemplate {
        id: 24,
        name: "Proscrito del Bosque",
        estrato: Estrato::Marginal,
        // Vigor+2, Astucia+1 → STR+2, WIS+1
        stat_bonuses: [2, 0, 0, 0, 1, 0],
        starting_skill_focuses: &[6, 34, 5], // Axe, Trapping, Sneaking
        starting_equipment: &["wooden_club", "hand_axe", "fur_cloak", "survival_rations"],
    },
];
