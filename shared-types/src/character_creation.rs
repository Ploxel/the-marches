//! Wire types and shared constants for character creation.
//!
//! This module defines the cross-crate contracts used by server-sim (plan 02,
//! plan 03) and client-gdext (plan 04) for the character creation system.
//!
//! # Design Constraints
//!
//! - D-01: STR/DEX/CON/INT/WIS/CHA canonical order throughout
//! - D-05: Project-Zomboid-style skill-by-use; 39 canonical skills
//! - D-09: CongenitalTraitEntry shared across server (trait rolling) and client (display)
//! - D-10: Minimum age 16 at creation; max 3 congenital traits

/// Number of canonical skills in SkillKind enum (index-stable across phases).
/// MUST NOT change after P3.1 ships — SkillSet XP arrays are indexed by this.
pub const SKILL_COUNT: usize = 39;

/// One congenital trait on a character entity.
/// trait_id indexes into server-sim's TRAIT_POOL const slice.
/// level: negative = bad tier, positive = good tier (e.g. −2..+2), 0 = flat trait.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct CongenitalTraitEntry {
    /// Index into TRAIT_POOL
    pub trait_id: u8,
    /// Tier level: negative = bad, positive = good, 0 = flat
    pub level: i8,
}

/// Canonical skill identifiers with stable explicit discriminants.
/// Indexes MUST remain stable across phases — do not reorder after P3.1 ships.
/// New skills must be appended (increasing SKILL_COUNT + adding at end only).
///
/// ⏳ deferred-effect skills: Mechanics(23), Agriculture(27), AnimalCare(28),
/// Marching(35), Command(36), Logistics(37), SiegeTactics(38) — skill entry +
/// XP leveling exist in P3.1; world-effects require P4/P5/P7 systems.
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
pub enum SkillKind {
    // Category I: Passive (governing: STR/CON)
    Fitness     = 0,
    Strength    = 1,
    // Category II: Agility (governing: DEX/WIS)
    Lightfooted = 2,
    Nimble      = 3,
    Running     = 4,
    Sneaking    = 5,
    // Category III: Combat (governing: STR/DEX)
    Axe         = 6,
    LongBlade   = 7,
    LongBlunt   = 8,
    Maintenance = 9,
    ShortBlade  = 10,
    ShortBlunt  = 11,
    Spear       = 12,
    // Category IV: Firearm (governing: DEX)
    Aiming      = 13,
    Reloading   = 14,
    // Category V: Crafting (governing: CON/INT)
    Blacksmithing = 15,
    Carpentry     = 16,
    Carving       = 17,
    Cooking       = 18,
    Electrical    = 19,
    Glassmaking   = 20,
    Knapping      = 21,
    Masonry       = 22,
    Mechanics     = 23,  // ⏳ P4/P7
    Pottery       = 24,
    Tailoring     = 25,
    Welding       = 26,
    // Category VI: Farming (governing: INT/CHA)
    Agriculture   = 27,  // ⏳ P5
    AnimalCare    = 28,  // ⏳ P5
    Butchering    = 29,
    // Category VII: Survivalist (governing: WIS/CON)
    FirstAid      = 30,
    Fishing       = 31,
    Foraging      = 32,
    Tracking      = 33,
    Trapping      = 34,
    // Category VIII: Strategy (governing: WIS/CHA) — all ⏳ P4+
    Marching      = 35,  // ⏳ P4
    Command       = 36,  // ⏳ P4
    Logistics     = 37,  // ⏳ P4
    SiegeTactics  = 38,  // ⏳ P4/P7
}

impl SkillKind {
    /// All skill variants in discriminant order, for iteration.
    pub const ALL: [SkillKind; SKILL_COUNT] = [
        SkillKind::Fitness,
        SkillKind::Strength,
        SkillKind::Lightfooted,
        SkillKind::Nimble,
        SkillKind::Running,
        SkillKind::Sneaking,
        SkillKind::Axe,
        SkillKind::LongBlade,
        SkillKind::LongBlunt,
        SkillKind::Maintenance,
        SkillKind::ShortBlade,
        SkillKind::ShortBlunt,
        SkillKind::Spear,
        SkillKind::Aiming,
        SkillKind::Reloading,
        SkillKind::Blacksmithing,
        SkillKind::Carpentry,
        SkillKind::Carving,
        SkillKind::Cooking,
        SkillKind::Electrical,
        SkillKind::Glassmaking,
        SkillKind::Knapping,
        SkillKind::Masonry,
        SkillKind::Mechanics,
        SkillKind::Pottery,
        SkillKind::Tailoring,
        SkillKind::Welding,
        SkillKind::Agriculture,
        SkillKind::AnimalCare,
        SkillKind::Butchering,
        SkillKind::FirstAid,
        SkillKind::Fishing,
        SkillKind::Foraging,
        SkillKind::Tracking,
        SkillKind::Trapping,
        SkillKind::Marching,
        SkillKind::Command,
        SkillKind::Logistics,
        SkillKind::SiegeTactics,
    ];
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skill_count_matches_const() {
        assert_eq!(SkillKind::ALL.len(), SKILL_COUNT);
    }

    #[test]
    fn skill_discriminants_are_stable() {
        assert_eq!(SkillKind::Fitness as u8, 0);
        assert_eq!(SkillKind::SiegeTactics as u8, 38);
        assert_eq!(SkillKind::Aiming as u8, 13);
        assert_eq!(SkillKind::Command as u8, 36);
    }

    #[test]
    fn congenital_trait_entry_roundtrip() {
        let entry = CongenitalTraitEntry { trait_id: 3, level: -1 };
        let bytes = postcard::to_allocvec(&entry).expect("serialize CongenitalTraitEntry");
        let decoded: CongenitalTraitEntry = postcard::from_bytes(&bytes)
            .expect("deserialize CongenitalTraitEntry");
        assert_eq!(decoded.trait_id, 3);
        assert_eq!(decoded.level, -1);
    }
}
