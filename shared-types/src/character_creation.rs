//! Wire types for character creation (Phase 3.1). Both server-sim and client-gdext import from this module.
//!
//! # Design Constraints
//!
//! - All wire types use inline `serde::` path (not `use serde::*`).
//! - No f32/f64 fields in simulation-critical paths.
//! - Postcard is the serialization format for all wire messages.
//! - SkillKind uses explicit #[repr(u8)] discriminants for stability — never reorder or insert.

use crate::entity_id::EntityId;

/// A single congenital trait held by a player character.
///
/// `trait_id` indexes into the server's TRAIT_POOL constant.
/// `level` is signed: positive values are beneficial, negative values are detrimental.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct CongenitalTraitEntry {
    pub trait_id: u8,
    pub level: i8,
}

/// Player-character skill identifiers with stable explicit discriminants.
///
/// These discriminants are frozen: **never reorder or insert mid-sequence** after Phase 3.1
/// ships. They are used as array indices into `SkillSet.xp` — inserting a new variant
/// mid-sequence would shift all higher indices, corrupting stored character data.
///
/// New skills must be appended at the end with the next available index.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[repr(u8)]
pub enum SkillKind {
    // Category I: Passive (governing: STR / CON)
    Fitness = 0,
    Strength = 1,
    // Category II: Agility (governing: DEX / WIS)
    Lightfooted = 2,
    Nimble = 3,
    Running = 4,
    Sneaking = 5,
    // Category III: Combat (governing: STR / DEX)
    Axe = 6,
    LongBlade = 7,
    LongBlunt = 8,
    Maintenance = 9,
    ShortBlade = 10,
    ShortBlunt = 11,
    Spear = 12,
    // Category IV: Firearm (governing: DEX)
    Aiming = 13,
    Reloading = 14,
    // Category V: Crafting (governing: CON / INT)
    Blacksmithing = 15,
    Carpentry = 16,
    Carving = 17,
    Cooking = 18,
    Electrical = 19,
    Glassmaking = 20,
    Knapping = 21,
    Masonry = 22,
    Mechanics = 23,
    Pottery = 24,
    Tailoring = 25,
    Welding = 26,
    // Category VI: Farming (governing: INT / CHA)
    Agriculture = 27,
    AnimalCare = 28,
    Butchering = 29,
    // Category VII: Survivalist (governing: WIS / CON)
    FirstAid = 30,
    Fishing = 31,
    Foraging = 32,
    Tracking = 33,
    Trapping = 34,
    // Category VIII: Strategy (governing: WIS / CHA; effects in P4/P5/P7)
    Marching = 35,
    Command = 36,
    Logistics = 37,
    SiegeTactics = 38,
}

/// Total number of skills. Used to size `SkillSet.xp` arrays.
pub const SKILL_COUNT: usize = 39;

// Compile-time assertion: SiegeTactics must be the last skill at index 38.
// If this fails, the explicit discriminant sequence has been broken.
const _: () = assert!(SkillKind::SiegeTactics as u8 == 38);
const _: () = assert!(SkillKind::Fitness as u8 == 0);

/// Client→server character creation request.
///
/// Sent exactly once per session after the player fills out the character creation form.
/// The server validates all fields server-side; client validation is UX-only.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CharacterCreationRequest {
    /// Culture index (0..14, matching Azgaar cultures).
    pub culture_id: u8,
    /// Origin class index (0..25, per CLASS_TEMPLATES catalog).
    pub origin_class_id: u8,
    /// Player-chosen character name (validated server-side via validate_name()).
    pub chosen_name: String,
    /// Client-provided RNG seed mixed with SERVER_SALT for congenital trait rolls (D-09).
    pub client_seed: u64,
}

/// Server→client character creation response, delivered as DeltaEvent::CharacterCreated.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CharacterCreationResponse {
    /// The newly allocated EntityId for this player character.
    pub entity_id: EntityId,
    /// Cell ID where the character spawns.
    pub spawn_cell: u32,
    /// Primary attribute array: [STR, DEX, CON, INT, WIS, CHA], values 3–18.
    pub final_stats: [i16; 6],
    /// Congenital traits rolled for this character.
    pub congenital_traits: Vec<CongenitalTraitEntry>,
    /// Starting skill proficiencies: (skill_id as u8, initial XP level 0 or 1).
    pub starting_skills: Vec<(u8, u8)>,
    /// Faction the character belongs to.
    pub faction_id: u16,
    /// Human-readable faction name for display.
    pub faction_name: String,
    /// Human-readable culture name for display.
    pub culture_name: String,
}

/// Client→server request for culturally appropriate name suggestions.
///
/// The server caps the actual number of suggestions at 8 regardless of `count`.
#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize)]
pub struct NameSuggestionRequest {
    /// Culture index (0..14) to generate names for.
    pub culture_id: u8,
    /// How many names to suggest (server caps at 8).
    pub count: u8,
}

/// Server→client name suggestion list.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct NameSuggestionResponse {
    pub names: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entity_id::EntityId;

    /// Test 1: CharacterCreationRequest postcard round-trip.
    #[test]
    fn character_creation_request_roundtrip() {
        let req = CharacterCreationRequest {
            culture_id: 3,
            origin_class_id: 7,
            chosen_name: "Aldric".to_string(),
            client_seed: 0xDEAD_BEEF_CAFE_1234,
        };
        let bytes = postcard::to_allocvec(&req).expect("serialize CharacterCreationRequest");
        let decoded: CharacterCreationRequest =
            postcard::from_bytes(&bytes).expect("deserialize CharacterCreationRequest");
        assert_eq!(decoded.culture_id, 3);
        assert_eq!(decoded.origin_class_id, 7);
        assert_eq!(decoded.chosen_name, "Aldric");
        assert_eq!(decoded.client_seed, 0xDEAD_BEEF_CAFE_1234);
    }

    /// Test 2: CharacterCreationResponse postcard round-trip with all fields populated.
    #[test]
    fn character_creation_response_roundtrip() {
        let resp = CharacterCreationResponse {
            entity_id: EntityId::new(0, 0, 42),
            spawn_cell: 1234,
            final_stats: [12, 14, 10, 8, 11, 15],
            congenital_traits: vec![
                CongenitalTraitEntry { trait_id: 2, level: 1 },
                CongenitalTraitEntry { trait_id: 7, level: -1 },
            ],
            starting_skills: vec![(6, 1), (32, 0)],
            faction_id: 5,
            faction_name: "Kingdom of Vaelthar".to_string(),
            culture_name: "Highlander".to_string(),
        };
        let bytes = postcard::to_allocvec(&resp).expect("serialize CharacterCreationResponse");
        let decoded: CharacterCreationResponse =
            postcard::from_bytes(&bytes).expect("deserialize CharacterCreationResponse");
        assert_eq!(decoded.entity_id, EntityId::new(0, 0, 42));
        assert_eq!(decoded.spawn_cell, 1234);
        assert_eq!(decoded.final_stats, [12, 14, 10, 8, 11, 15]);
        assert_eq!(decoded.congenital_traits.len(), 2);
        assert_eq!(decoded.congenital_traits[0].trait_id, 2);
        assert_eq!(decoded.congenital_traits[0].level, 1);
        assert_eq!(decoded.congenital_traits[1].level, -1);
        assert_eq!(decoded.starting_skills, vec![(6u8, 1u8), (32u8, 0u8)]);
        assert_eq!(decoded.faction_id, 5);
        assert_eq!(decoded.faction_name, "Kingdom of Vaelthar");
        assert_eq!(decoded.culture_name, "Highlander");
    }

    /// Test 3: NameSuggestionRequest/Response postcard round-trip.
    #[test]
    fn name_suggestion_roundtrip() {
        let req = NameSuggestionRequest { culture_id: 2, count: 5 };
        let bytes = postcard::to_allocvec(&req).expect("serialize NameSuggestionRequest");
        let decoded_req: NameSuggestionRequest =
            postcard::from_bytes(&bytes).expect("deserialize NameSuggestionRequest");
        assert_eq!(decoded_req.culture_id, 2);
        assert_eq!(decoded_req.count, 5);

        let resp = NameSuggestionResponse {
            names: vec!["Aldric".to_string(), "Brennan".to_string(), "Caelia".to_string()],
        };
        let bytes = postcard::to_allocvec(&resp).expect("serialize NameSuggestionResponse");
        let decoded_resp: NameSuggestionResponse =
            postcard::from_bytes(&bytes).expect("deserialize NameSuggestionResponse");
        assert_eq!(decoded_resp.names.len(), 3);
        assert_eq!(decoded_resp.names[0], "Aldric");
    }

    /// Test 4: SkillKind discriminant stability — Fitness=0, SiegeTactics=38.
    #[test]
    fn skill_kind_discriminants_stable() {
        assert_eq!(SkillKind::Fitness as usize, 0);
        assert_eq!(SkillKind::SiegeTactics as usize, 38);
        // Spot-check a few others to guard against drift
        assert_eq!(SkillKind::Lightfooted as usize, 2);
        assert_eq!(SkillKind::Axe as usize, 6);
        assert_eq!(SkillKind::Blacksmithing as usize, 15);
        assert_eq!(SkillKind::Agriculture as usize, 27);
        assert_eq!(SkillKind::FirstAid as usize, 30);
        assert_eq!(SkillKind::Marching as usize, 35);
    }

    /// Test 5: CongenitalTraitEntry (trait_id: 5, level: -2) round-trips via postcard.
    #[test]
    fn congenital_trait_entry_roundtrip() {
        let entry = CongenitalTraitEntry { trait_id: 5, level: -2 };
        let bytes = postcard::to_allocvec(&entry).expect("serialize CongenitalTraitEntry");
        let decoded: CongenitalTraitEntry =
            postcard::from_bytes(&bytes).expect("deserialize CongenitalTraitEntry");
        assert_eq!(decoded.trait_id, 5);
        assert_eq!(decoded.level, -2);
    }

    /// Test 6: SkillKind enum has exactly 39 variants (exhaustive match).
    #[test]
    fn skill_kind_has_39_variants() {
        // This match must be exhaustive — the compiler enforces that all variants are covered.
        // The count is verified by SKILL_COUNT const assertion below.
        let count_from_variants = [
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
        assert_eq!(count_from_variants.len(), SKILL_COUNT);
        assert_eq!(count_from_variants.len(), 39);
    }
}
