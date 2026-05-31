//! Congenital trait pool and deterministic trait-rolling function.
//!
//! TRAIT_POOL: 14 trait definitions with stat deltas per level.
//! roll_traits(): deterministic given same (culture_id, RNG seed).
//!
//! Determinism: Uses ChaCha8Rng (seeded). BTreeMap for intermediate lookups.
//! Never HashMap — required by CLAUDE.md determinism rules.

use rand::Rng;
use rand_chacha::ChaCha8Rng;
use shared_types::character_creation::CongenitalTraitEntry;

/// Static definition of a congenital trait.
#[derive(Debug, Clone, Copy)]
pub struct CongenitalTraitDef {
    /// Index into TRAIT_POOL
    pub id: u8,
    /// Trait name (includes both forms for bipolar traits, e.g. "Strong/Feeble")
    pub name: &'static str,
    /// Max tier level (positive = good tier max, negative = bad tier only).
    /// 0 = flat trait (just present/absent, no positive/negative tier).
    pub levels: i8,
    /// Culture bitmask over 14 cultures (bit N = culture N). 0xFFFF = any culture.
    pub culture_weight_mask: u16,
    /// Base probability weight (0–100). Higher = more common.
    pub base_weight: u8,
    /// Stat delta per level step [STR, DEX, CON, INT, WIS, CHA] — D-01 canonical order.
    pub stat_delta_per_level: [i8; 6],
}

/// Pool of 14 congenital traits (CK3-style).
/// culture_weight_mask = 0xFFFF for all traits in P3.1 (uniform culture weighting).
/// Per-culture weighting is a P5+ refinement.
pub const TRAIT_POOL: &[CongenitalTraitDef] = &[
    // 0: Strong/Feeble — STR ±2 per level
    CongenitalTraitDef {
        id: 0,
        name: "Strong/Feeble",
        levels: 2,
        culture_weight_mask: 0xFFFF,
        base_weight: 30,
        stat_delta_per_level: [2, 0, 0, 0, 0, 0],
    },
    // 1: Genius/Simpleton — INT ±2 per level
    CongenitalTraitDef {
        id: 1,
        name: "Genius/Simpleton",
        levels: 2,
        culture_weight_mask: 0xFFFF,
        base_weight: 20,
        stat_delta_per_level: [0, 0, 0, 2, 0, 0],
    },
    // 2: Robust — CON+2 (good only, +1 level)
    CongenitalTraitDef {
        id: 2,
        name: "Robust",
        levels: 1,
        culture_weight_mask: 0xFFFF,
        base_weight: 25,
        stat_delta_per_level: [0, 0, 2, 0, 0, 0],
    },
    // 3: Frail — CON-2 (bad only, -1 level)
    CongenitalTraitDef {
        id: 3,
        name: "Frail",
        levels: -1,
        culture_weight_mask: 0xFFFF,
        base_weight: 25,
        stat_delta_per_level: [0, 0, -2, 0, 0, 0],
    },
    // 4: Beautiful/Ugly — CHA ±2 per level
    CongenitalTraitDef {
        id: 4,
        name: "Beautiful/Ugly",
        levels: 1,
        culture_weight_mask: 0xFFFF,
        base_weight: 35,
        stat_delta_per_level: [0, 0, 0, 0, 0, 2],
    },
    // 5: Quick/Slow — DEX ±2 per level
    CongenitalTraitDef {
        id: 5,
        name: "Quick/Slow",
        levels: 1,
        culture_weight_mask: 0xFFFF,
        base_weight: 30,
        stat_delta_per_level: [0, 2, 0, 0, 0, 0],
    },
    // 6: Giant — STR+2, DEX-1 (good only, +1 level)
    CongenitalTraitDef {
        id: 6,
        name: "Giant",
        levels: 1,
        culture_weight_mask: 0xFFFF,
        base_weight: 10,
        stat_delta_per_level: [2, -1, 0, 0, 0, 0],
    },
    // 7: Dwarf — STR-2, DEX+1 (bad only, -1 level)
    CongenitalTraitDef {
        id: 7,
        name: "Dwarf",
        levels: -1,
        culture_weight_mask: 0xFFFF,
        base_weight: 10,
        stat_delta_per_level: [-2, 1, 0, 0, 0, 0],
    },
    // 8: Herculean — STR+2, CON+1 per level (good only, max +2 levels)
    CongenitalTraitDef {
        id: 8,
        name: "Herculean",
        levels: 2,
        culture_weight_mask: 0xFFFF,
        base_weight: 5,
        stat_delta_per_level: [2, 0, 1, 0, 0, 0],
    },
    // 9: Shrewd — WIS+2 (good only, +1 level)
    CongenitalTraitDef {
        id: 9,
        name: "Shrewd",
        levels: 1,
        culture_weight_mask: 0xFFFF,
        base_weight: 20,
        stat_delta_per_level: [0, 0, 0, 0, 2, 0],
    },
    // 10: Dull — WIS-2 (bad only, -1 level)
    CongenitalTraitDef {
        id: 10,
        name: "Dull",
        levels: -1,
        culture_weight_mask: 0xFFFF,
        base_weight: 20,
        stat_delta_per_level: [0, 0, 0, 0, -2, 0],
    },
    // 11: Inbred — all stats penalized (bad only, max -2 levels)
    CongenitalTraitDef {
        id: 11,
        name: "Inbred",
        levels: -2,
        culture_weight_mask: 0xFFFF,
        base_weight: 5,
        stat_delta_per_level: [-1, -1, -1, -1, -1, -2],
    },
    // 12: Albino — CHA-1 (flat trait, level=0)
    CongenitalTraitDef {
        id: 12,
        name: "Albino",
        levels: 0,
        culture_weight_mask: 0xFFFF,
        base_weight: 8,
        stat_delta_per_level: [0, 0, 0, 0, 0, -1],
    },
    // 13: Night Owl — DEX+1 (flat trait, level=0)
    CongenitalTraitDef {
        id: 13,
        name: "Night Owl",
        levels: 0,
        culture_weight_mask: 0xFFFF,
        base_weight: 15,
        stat_delta_per_level: [0, 1, 0, 0, 0, 0],
    },
];

/// Deterministically roll congenital traits for a character.
///
/// Algorithm (D-10 constrained random, RESEARCH.md §Congenital Trait Pool):
/// 1. Determine trait count: draw u8 in 0..100; <40→0 traits; <80→1 trait; <98→2 traits; else→3.
/// 2. For each slot: weighted-random select from TRAIT_POOL filtered by culture_weight_mask.
/// 3. Determine level: levels>0 → draw 1..=levels; levels<0 → fixed at levels value; levels==0 → 0.
/// 4. Reject duplicates by trait_id (same trait_id = contradictory/duplicate, never add twice).
///
/// Uses BTreeMap for intermediate lookups (never HashMap — determinism rule).
///
/// # Returns
/// Vec<CongenitalTraitEntry> — may be empty (40% probability for 0 traits).
pub fn roll_traits(
    culture_id: u8,
    rng: &mut ChaCha8Rng,
) -> Vec<CongenitalTraitEntry> {
    // Step 1: determine how many traits to roll
    let count_roll: u8 = rng.gen_range(0u8..100);
    let trait_count = if count_roll < 40 {
        0usize
    } else if count_roll < 80 {
        1usize
    } else if count_roll < 98 {
        2usize
    } else {
        3usize
    };

    if trait_count == 0 {
        return Vec::new();
    }

    // Build eligible pool filtered by culture_weight_mask
    // Use BTreeMap keyed by trait id for stable ordering (determinism)
    let eligible: std::collections::BTreeMap<u8, &CongenitalTraitDef> = TRAIT_POOL
        .iter()
        .filter(|t| {
            t.culture_weight_mask == 0xFFFF
                || ((t.culture_weight_mask >> culture_id) & 1) != 0
        })
        .map(|t| (t.id, t))
        .collect();

    let total_weight: u32 = eligible.values().map(|t| t.base_weight as u32).sum();
    if total_weight == 0 {
        return Vec::new();
    }

    let mut result: Vec<CongenitalTraitEntry> = Vec::with_capacity(trait_count);
    let mut used_ids: std::collections::BTreeSet<u8> = std::collections::BTreeSet::new();

    for _ in 0..trait_count {
        // Calculate remaining weight excluding already-used trait ids
        let available: std::collections::BTreeMap<u8, &CongenitalTraitDef> = eligible
            .iter()
            .filter(|(id, _)| !used_ids.contains(*id))
            .map(|(&id, &def)| (id, def))
            .collect();

        let avail_weight: u32 = available.values().map(|t| t.base_weight as u32).sum();
        if avail_weight == 0 {
            break;
        }

        // Step 2: weighted random selection
        let pick = rng.gen_range(0u32..avail_weight);
        let mut accum: u32 = 0;
        let mut selected: Option<&CongenitalTraitDef> = None;

        for def in available.values() {
            accum += def.base_weight as u32;
            if pick < accum {
                selected = Some(def);
                break;
            }
        }

        let def = match selected {
            Some(d) => d,
            None => break,
        };

        // Step 3: determine level
        let level: i8 = if def.levels > 0 {
            rng.gen_range(1i8..=def.levels)
        } else if def.levels < 0 {
            def.levels // fixed bad tier
        } else {
            0 // flat trait
        };

        // Step 4: deduplicate by trait_id (already ensured by used_ids filter above)
        used_ids.insert(def.id);
        result.push(CongenitalTraitEntry {
            trait_id: def.id,
            level,
        });
    }

    result
}
