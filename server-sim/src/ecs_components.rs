//! ECS component structs for server-sim (flecs_ecs 0.2.2).
//!
//! All D-02 entity kinds are represented here. Components are defined directly in
//! this crate (not re-derived from shared-types) so that flecs_ecs::prelude::Component
//! is derived without adding flecs_ecs as a dependency of shared-types.
//!
//! Shared primitive types (EntityId, BiomeType, TierType, RiverType) are imported
//! from shared_types and used as field types.
//!
//! # Sparse-set annotation resolved finding (plan 02)
//!
//! The flecs_ecs 0.2.2 `#[flecs(traits(Sparse))]` attribute IS available and works.
//! However, per RESEARCH.md Pitfall 3 and threat model T-02-03, boolean state toggles
//! use bool fields inside stable components — NOT add/remove of marker components — to
//! prevent per-tick archetype migration storms. The Sparse trait is documented but
//! not needed here: we use stable archetypes with bool fields for toggle state.

use fixed::types::I16F16;
use flecs_ecs::prelude::*;
use shared_types::{
    character_creation::{CongenitalTraitEntry, SKILL_COUNT},
    entity_id::EntityId,
    world_primitives::{BiomeType, RiverType, TierType},
};

// ---------------------------------------------------------------------------
// Cell components (D-02, WORLD-07, WORLD-08)
// ---------------------------------------------------------------------------

/// Azgaar cell index — primary identifier for a Voronoi cell entity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct CellId(pub u32);

/// The EntityId of the faction/state that currently owns this cell.
/// Zero-value EntityId means no owner (neutral/ocean cell).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct OwnerId(pub EntityId);

/// Azgaar biome classification (0–12). Uses the shared_types enum directly.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct CellBiome(pub BiomeType);

/// Terrain height (0–100 Azgaar units; 20 = sea level).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct CellHeight(pub u8);

/// Culture index (0–13) as stored in pack.cells[].culture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct Culture(pub u8);

/// Religion index (0–62) as stored in pack.cells[].religion.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct Religion(pub u8);

/// Whether a river flows through this cell.
/// Bool field in stable component — prevents archetype migration (T-02-03).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct HasRiver(pub bool);

/// Adjacent cell indices — neighbors in the Voronoi graph.
/// Uses Vec<u32> for variable-length neighbor lists (typically 3–8 per cell).
#[derive(Debug, Clone, PartialEq, Eq, Component)]
pub struct CellNeighbors(pub Vec<u32>);

/// Axis-aligned bounding box of the Voronoi cell polygon in normalized [0,1] space.
/// [min_x, min_y, max_x, max_y]. Used by the R-Tree spatial index; NOT hashed by
/// world_hash() — spatial metadata, not simulation state.
#[derive(Debug, Clone, Component)]
pub struct CellAabb(pub [f64; 4]);

// ---------------------------------------------------------------------------
// Burg (city/town) components (D-02, WORLD-01)
// ---------------------------------------------------------------------------

/// Azgaar burg index — primary identifier for a burg entity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct BurgId(pub u32);

/// Index of the Voronoi cell this burg is located on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct BurgCellId(pub u32);

/// Burg population count (D-05: stored as u32 component, NOT spawned entities).
/// Import pipeline computes: floor(pack.burgs[].population * settings.populationRate).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct Population(pub u32);

/// Human-readable burg name string (CHAR-09: separate from EntityId network ID).
#[derive(Debug, Clone, PartialEq, Eq, Component)]
pub struct BurgName(pub String);

/// Faction/state ownership index for this burg.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct FactionId(pub u16);

/// Whether this burg is a faction capital.
/// Bool field in stable component — prevents archetype migration (T-02-03).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct IsCapital(pub bool);

/// Azgaar burg type string (e.g., "River", "Naval", "Generic", "Lake", etc.).
#[derive(Debug, Clone, PartialEq, Eq, Component)]
pub struct BurgType(pub String);

// ---------------------------------------------------------------------------
// Faction / state components (D-02, WORLD-01)
// ---------------------------------------------------------------------------

/// Human-readable faction name (e.g., "Schwarzen Empire").
#[derive(Debug, Clone, PartialEq, Eq, Component)]
pub struct FactionName(pub String);

/// BurgId of this faction's capital city.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct CapitalBurgId(pub u32);

/// Political tier of the faction (County/Duchy/Kingdom/Empire).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct FactionTier(pub TierType);

/// Faction display color for map rendering (RGB bytes, from Azgaar hex color).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct DiplomacyColor(pub [u8; 3]);

// ---------------------------------------------------------------------------
// River components (D-02, WORLD-05)
// ---------------------------------------------------------------------------

/// Azgaar river index.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct RiverId(pub u32);

/// Ordered list of cell indices the river flows through.
#[derive(Debug, Clone, PartialEq, Eq, Component)]
pub struct RiverCells(pub Vec<u32>);

/// River discharge / flow rate (Azgaar units).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct FlowRate(pub u32);

/// River type classification (River / Stream / Canal).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct RiverKind(pub RiverType);

// ---------------------------------------------------------------------------
// Trade route components (D-02, full set per BLOCKER-4)
// ---------------------------------------------------------------------------

/// Azgaar route index.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct TradeRouteId(pub u32);

/// BurgId at the origin end of the trade route.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct FromBurgId(pub u32);

/// BurgId at the destination end of the trade route.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct ToBurgId(pub u32);

/// Ordered list of cell indices along the trade route path.
#[derive(Debug, Clone, PartialEq, Eq, Component)]
pub struct CellPath(pub Vec<u32>);

/// Road quality (0 = none, higher = better maintained).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct RoadQuality(pub u8);

/// Route group classification (0 = roads, 1 = trails, 2 = sea routes).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct RouteGroup(pub u8);

// ---------------------------------------------------------------------------
// Garrison / NPC military components (D-02, WORLD-01)
// ---------------------------------------------------------------------------

/// Garrison state index (within its owning faction).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct GarrisonStateId(pub u16);

/// Cell index where the garrison is stationed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct GarrisonCellId(pub u32);

/// Total army size (number of soldiers in this garrison group).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct ArmySize(pub u32);

// ---------------------------------------------------------------------------
// Character / stat components (D-02, CHAR-01, CHAR-02, CHAR-03)
// ---------------------------------------------------------------------------

/// D&D primary stat sheet. All values as fixed-point I16F16 for determinism (D-07).
/// I16F16 = 16 integer bits + 16 fractional bits; range approx –32768 to +32767.999.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct StatSheet {
    /// Strength
    pub str_val: I16F16,
    /// Dexterity
    pub dex_val: I16F16,
    /// Constitution
    pub con_val: I16F16,
    /// Intelligence
    pub int_val: I16F16,
    /// Wisdom
    pub wis_val: I16F16,
    /// Charisma
    pub cha_val: I16F16,
}

/// Derived stats computed from StatSheet each tick (CHAR-03).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct DerivedStats {
    /// Maximum hit points (derived from CON + level formula).
    pub hp_max: I16F16,
    /// Carry capacity in arbitrary weight units (derived from STR).
    pub carry_capacity: I16F16,
    /// Initiative order in ticks (lower = acts sooner; derived from DEX).
    pub initiative_ticks: u8,
    /// Maximum supply units this character can command (derived from INT/WIS).
    pub supply_limit: u16,
}

/// Visible character name (CHAR-09: decoupled from EntityId network ID).
#[derive(Debug, Clone, PartialEq, Eq, Component)]
pub struct CharName(pub String);

// ---------------------------------------------------------------------------
// Hot/warm/cold tier markers (D-10)
// ---------------------------------------------------------------------------

/// Hot-tier entity marker: ~50k entities with full component sets (garrison NPCs, burgs).
/// Unit struct — zero-sized tag; no data. Safe to add/remove at import time (not per tick).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct HotTier;

/// Warm-tier entity marker: ~500k entities with position and basic metadata only.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct WarmTier;

/// Cold-tier entity marker: ~millions of inert placeholder entities (EntityId only).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct ColdTier;

// ---------------------------------------------------------------------------
// Relationship tags (used as relationship targets, not data-carrying components)
// ---------------------------------------------------------------------------

/// Vassalage relationship tag: entity.add_first(VassalOf, liege_entity)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct VassalOf;

/// Cell ownership relationship tag: faction_entity.add_first(OwnsCell, cell_entity)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct OwnsCell;

// ---------------------------------------------------------------------------
// Player character components (D-01, D-02, D-03, D-04, D-05, D-07, D-08, D-09, D-10)
// ---------------------------------------------------------------------------

/// Full player character sheet (PJ entity only).
/// D-01: STR/DEX/CON/INT/WIS/CHA canonical order; D-02: 3–18 value + modifier formula.
/// D-04: age is DATA ONLY in P3.1 — age-tick/death/succession loop is DEFERRED (P6).
/// D-07: all stats as I16F16 fixed-point for determinism.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct PlayerSheet {
    /// Base attribute values (3–18 range encoded as I16F16).
    /// Reuses existing StatSheet component inline — avoids multi-component fan-out.
    pub base_stats: StatSheet,
    /// Age at creation (minimum 16 per D-10).
    pub age: u8,
    /// Culture index (0..13) — determines spawn cell and name corpus.
    pub culture_id: u8,
    /// Origin class index (0..24) — data only after creation (D-07/D-08).
    pub origin_class: u8,
    /// Faction of spawn cell at creation time (D-06).
    pub starting_faction: u16,
}

/// PJ skill set: 39 skills (indexes match SkillKind enum discriminants).
/// Value = raw XP accumulated per skill (u16 per skill — max 65535 XP, sufficient for P3.1).
/// NOT Copy — array is 78 bytes; too large to cheaply copy per tick.
#[derive(Debug, Clone, Component)]
pub struct SkillSet {
    pub xp: [u16; SKILL_COUNT],
}

impl SkillSet {
    /// Returns a zeroed SkillSet with all XP at 0.
    pub fn default() -> Self {
        Self { xp: [0u16; SKILL_COUNT] }
    }
}

/// Congenital traits for a character entity.
/// Uses Vec<CongenitalTraitEntry> to avoid per-trait archetype explosion (RESEARCH.md Pitfall 1).
/// All traits for one character live in one component — one archetype change per entity creation.
#[derive(Debug, Clone, Component)]
pub struct CongenitalTraits {
    pub traits: Vec<CongenitalTraitEntry>,
}

/// P6: behavior wired in the offline-AI phase. In P3.1 this is DATA ONLY — no system, tick-loop,
/// or query reads it. Do not add behavior here.
///
/// NPC AI personality axes — modeled after CK3's AI personality system.
/// All axes 0–100 (50 = neutral). u8 per field prevents archetype churn vs bool,
/// per existing ecs_components.rs bool-field rule.
#[derive(Debug, Clone, Component)]
pub struct NpcPersonality {
    pub greed: u8,
    pub honor: u8,
    pub boldness: u8,
    pub compassion: u8,
    pub energy: u8,
    pub rationality: u8,
    pub sociability: u8,
}

/// Marker component distinguishing a PJ entity from NPCs.
/// Zero-sized tag — set ONCE at entity creation (no per-tick archetype migration per T-02-03 rule).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Component)]
pub struct IsPlayerCharacter;

// ---------------------------------------------------------------------------
// Stat modifier function (D-02)
// ---------------------------------------------------------------------------

/// Compute the D&D stat modifier for a given attribute value.
/// Formula: (val − 10) / 2 truncated toward zero → result in −4..+4 for the 3–18 range.
/// Pure fixed-point arithmetic — no float (D-07).
pub fn stat_modifier(val: I16F16) -> i8 {
    let ten = I16F16::from_num(10i32);
    let two = I16F16::from_num(2i32);
    let diff = val - ten;
    // truncate toward zero (integer division)
    let result = (diff / two).to_num::<i32>();
    result as i8
}

// ---------------------------------------------------------------------------
// Tests for new character components (Task 1 - TDD RED phase)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod ecs_components_tests {
    use super::*;

    #[test]
    fn player_sheet_construct_and_clone() {
        let base = StatSheet {
            str_val: fixed::types::I16F16::from_num(10),
            dex_val: fixed::types::I16F16::from_num(10),
            con_val: fixed::types::I16F16::from_num(10),
            int_val: fixed::types::I16F16::from_num(10),
            wis_val: fixed::types::I16F16::from_num(10),
            cha_val: fixed::types::I16F16::from_num(10),
        };
        let sheet = PlayerSheet {
            base_stats: base,
            age: 16,
            culture_id: 0,
            origin_class: 0,
            starting_faction: 0,
        };
        let _ = sheet.clone();
    }

    #[test]
    fn skill_set_default_zeroed() {
        use shared_types::character_creation::SKILL_COUNT;
        let ss = SkillSet::default();
        assert_eq!(ss.xp.len(), SKILL_COUNT);
        for &v in &ss.xp {
            assert_eq!(v, 0);
        }
    }

    #[test]
    fn stat_modifier_values() {
        use fixed::types::I16F16;
        assert_eq!(stat_modifier(I16F16::from_num(10)), 0);
        assert_eq!(stat_modifier(I16F16::from_num(18)), 4);
        assert_eq!(stat_modifier(I16F16::from_num(3)), -4);
        assert_eq!(stat_modifier(I16F16::from_num(8)), -1);
    }

    #[test]
    fn congenital_traits_component_compiles() {
        use shared_types::character_creation::CongenitalTraitEntry;
        let ct = CongenitalTraits { traits: vec![] };
        let _ = ct.clone();
        // Verify we can store a trait entry
        let ct2 = CongenitalTraits {
            traits: vec![CongenitalTraitEntry { trait_id: 0, level: 1 }],
        };
        assert_eq!(ct2.traits.len(), 1);
    }

    #[test]
    fn npc_personality_fields_and_clone() {
        let np = NpcPersonality {
            greed: 50,
            honor: 50,
            boldness: 50,
            compassion: 50,
            energy: 50,
            rationality: 50,
            sociability: 50,
        };
        let _ = np.clone();
        assert_eq!(np.greed, 50u8);
        assert_eq!(np.sociability, 50u8);
    }

    #[test]
    fn is_player_character_zero_sized() {
        assert_eq!(std::mem::size_of::<IsPlayerCharacter>(), 0);
    }
}
