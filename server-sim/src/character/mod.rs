//! Server-side character creation data and logic. Mirrors the names/ module pattern.
//!
//! This module contains pure const data tables (CLASS_TEMPLATES, TRAIT_POOL) and
//! the deterministic trait-rolling function (roll_traits). No I/O, no ECS queries.
//! The creation handler (plan 03) imports from these files without defining data itself.
//!
//! ⏳ Deferred-effect skills stored in CLASS_TEMPLATES as starting-skill discriminants only:
//! - Mechanics (23): world-effect deferred to P4/P7
//! - Agriculture (27): deferred to P5
//! - AnimalCare (28): deferred to P5
//! - Marching (35), Command (36), Logistics (37), SiegeTactics (38): deferred to P4+
//! These appear as starting_skill_focuses data; NO world-effect system reads them in P3.1.

pub mod templates;
pub mod traits;
// creation.rs is created in plan 03 — declaration added now so module compiles once it exists
// pub mod creation;

pub use templates::{ClassTemplate, Estrato, CLASS_TEMPLATES};
pub use traits::{CongenitalTraitDef, TRAIT_POOL, roll_traits};

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;
    use rand_chacha::ChaCha8Rng;
    use shared_types::character_creation::SKILL_COUNT;

    #[test]
    fn test_class_templates_count() {
        assert_eq!(CLASS_TEMPLATES.len(), 25);
    }

    #[test]
    fn test_all_classes_stat_bonuses_in_range() {
        for t in &CLASS_TEMPLATES {
            for &b in &t.stat_bonuses {
                assert!(
                    b >= -3 && b <= 3,
                    "class {} '{}' stat bonus {} out of [-3,+3] range",
                    t.id, t.name, b
                );
            }
        }
    }

    #[test]
    fn test_all_classes_have_skill_focuses() {
        for t in &CLASS_TEMPLATES {
            assert!(
                !t.starting_skill_focuses.is_empty(),
                "class {} '{}' has no starting skill focuses",
                t.id, t.name
            );
        }
    }

    #[test]
    fn test_all_skill_focus_indices_in_bounds() {
        for t in &CLASS_TEMPLATES {
            for &idx in t.starting_skill_focuses {
                assert!(
                    (idx as usize) < SKILL_COUNT,
                    "class {} '{}' skill focus index {} >= SKILL_COUNT {}",
                    t.id, t.name, idx, SKILL_COUNT
                );
            }
        }
    }

    #[test]
    fn test_trait_pool_count() {
        assert_eq!(TRAIT_POOL.len(), 14);
    }

    #[test]
    fn test_trait_roll_determinism() {
        let r1 = roll_traits(3, &mut ChaCha8Rng::seed_from_u64(42));
        let r2 = roll_traits(3, &mut ChaCha8Rng::seed_from_u64(42));
        assert_eq!(r1, r2, "roll_traits must be deterministic for same seed");
    }

    #[test]
    fn test_no_contradictory_traits() {
        // Sweep 100 seeds with culture_id=0 — never get duplicate trait_ids
        for seed in 0u64..100 {
            let traits = roll_traits(0, &mut ChaCha8Rng::seed_from_u64(seed));
            let mut seen_ids = std::collections::BTreeSet::new();
            for t in &traits {
                assert!(
                    seen_ids.insert(t.trait_id),
                    "seed {} produced duplicate trait_id {} (contradictory traits)",
                    seed, t.trait_id
                );
            }
        }
    }

    #[test]
    fn test_trait_roll_max_three() {
        for seed in 0u64..100 {
            let traits = roll_traits(0, &mut ChaCha8Rng::seed_from_u64(seed));
            assert!(
                traits.len() <= 3,
                "seed {} produced {} traits (max 3 per D-10)",
                seed, traits.len()
            );
        }
    }
}
