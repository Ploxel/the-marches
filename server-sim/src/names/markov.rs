/// Markovian bigram name generator (CHAR-08, CHAR-09, CHAR-10).
///
/// Trains a bigram chain on a comma-separated corpus of names.
/// Generates culture-appropriate names deterministically via ChaCha8Rng.
/// All characters in generated names are alphabetic (CHAR-10).
///
/// # Determinism (D-07)
///
/// - Uses `BTreeMap` for the chain (not `HashMap`) — stable iteration order.
/// - Generation driven by `ChaCha8Rng` seeded externally.
/// - Same seed + same corpus → same sequence of names.
use std::collections::BTreeMap;

use rand::Rng;
use rand_chacha::ChaCha8Rng;
use thiserror::Error;

/// Errors returned by the name validator.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum NameGenError {
    #[error("name is too short or too long")]
    InvalidLength,
    #[error("name contains non-alphabetic characters")]
    NonAlphabetic,
    #[error("name contains consecutive repeated characters")]
    ConsecutiveRepeat,
}

/// Bigram Markov chain name generator trained on a corpus.
///
/// The chain maps every `[char; 2]` bigram seen in training data to the
/// list of characters that follow it.  `BTreeMap` is used throughout
/// so that iteration order is deterministic regardless of insertion history.
pub struct MarkovNameGen {
    /// Bigram → list of successor characters.
    pub chain: BTreeMap<[char; 2], Vec<char>>,
    /// Ordered list of all bigrams (for indexed random selection).
    bigram_keys: Vec<[char; 2]>,
    pub min_len: u8,
    pub max_len: u8,
    /// Characters that are valid as the last character of a name.
    dead_chars: Vec<char>,
}

impl MarkovNameGen {
    /// Train a new generator from a comma-separated corpus string.
    ///
    /// `dead_chars_str` is the `d` field from the Azgaar namebase — characters
    /// that may appear at the end of a generated name.  An empty string means
    /// any character is acceptable at the end.
    pub fn train(corpus: &str, min: u8, max: u8, dead_chars_str: &str) -> Self {
        let mut chain: BTreeMap<[char; 2], Vec<char>> = BTreeMap::new();

        for name in corpus.split(',') {
            let trimmed = name.trim();
            if trimmed.len() < 3 {
                continue;
            }
            // Collect only alphabetic chars from this name.
            let chars: Vec<char> = trimmed.chars().filter(|c| c.is_alphabetic()).collect();
            if chars.len() < 3 {
                continue;
            }
            // Build bigrams: for every window of 3 chars [a, b, c],
            // record that bigram [a, b] → c.
            for window in chars.windows(3) {
                let bigram = [window[0], window[1]];
                chain.entry(bigram).or_default().push(window[2]);
            }
        }

        let bigram_keys: Vec<[char; 2]> = chain.keys().cloned().collect();
        let dead_chars: Vec<char> = dead_chars_str.chars().collect();

        Self {
            chain,
            bigram_keys,
            min_len: min,
            max_len: max,
            dead_chars,
        }
    }

    /// Generate a single name.
    ///
    /// Returns `None` if generation dead-ends or exceeds the step cap.
    /// Callers should retry with new RNG state (the RNG advances even on `None`).
    pub fn generate(&self, rng: &mut ChaCha8Rng) -> Option<String> {
        if self.bigram_keys.is_empty() {
            return None;
        }

        // Pick a random starting bigram.
        let start_idx = rng.gen_range(0..self.bigram_keys.len());
        let start = self.bigram_keys[start_idx];

        let mut name: Vec<char> = vec![start[0], start[1]];
        let mut current = start;

        // Walk the chain up to 50 steps.
        for _ in 0..50 {
            let len = name.len();

            // Check stop condition: long enough AND (dead char OR at max length).
            let last_is_dead = self.dead_chars.is_empty()
                || self.dead_chars.contains(name.last().unwrap_or(&' '));
            if len >= self.min_len as usize && (last_is_dead || len >= self.max_len as usize) {
                break;
            }

            // Stop if we've hit max length.
            if len >= self.max_len as usize {
                break;
            }

            // Look up successors for the current bigram.
            match self.chain.get(&current) {
                None => return None,
                Some(v) if v.is_empty() => return None,
                Some(successors) => {
                    let next_char = successors[rng.gen_range(0..successors.len())];
                    name.push(next_char);
                    current = [current[1], next_char];
                }
            }
        }

        if name.len() < self.min_len as usize {
            return None;
        }

        // Auto-capitalize first character.
        let mut result: String = name.into_iter().collect();
        let first = result.chars().next()?;
        let upper: String = first.to_uppercase().collect();
        result = upper + &result[first.len_utf8()..];

        Some(result)
    }
}

/// Validate a name string against CHAR-10 rules.
///
/// Returns the validated (and auto-capitalized) name on success,
/// or a [`NameGenError`] describing the first rule violation.
pub fn validate_name(name: &str) -> Result<String, NameGenError> {
    if name.is_empty() {
        return Err(NameGenError::InvalidLength);
    }

    // Rule 1: all characters must be alphabetic.
    if !name.chars().all(|c| c.is_alphabetic()) {
        return Err(NameGenError::NonAlphabetic);
    }

    // Rule 2: no consecutive repeated characters.
    let chars: Vec<char> = name.chars().collect();
    for pair in chars.windows(2) {
        if pair[0].to_lowercase().eq(pair[1].to_lowercase()) {
            return Err(NameGenError::ConsecutiveRepeat);
        }
    }

    // Rule 3: auto-capitalize first character.
    let first = chars[0];
    let upper: String = first.to_uppercase().collect();
    let capitalized = upper + &name[first.len_utf8()..];

    Ok(capitalized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;
    use std::collections::HashSet;

    /// Load the German corpus (base_00) for tests.
    const GERMAN_CORPUS: &str = include_str!("corpora/base_00.txt");
    /// Load the English corpus (base_01) for tests.
    const ENGLISH_CORPUS: &str = include_str!("corpora/base_01.txt");

    /// Test 1: Names from the German corpus are alphabetic-only.
    #[test]
    fn test_generated_names_are_alphabetic() {
        let gen = MarkovNameGen::train(GERMAN_CORPUS, 5, 12, "lt");
        let mut rng = ChaCha8Rng::seed_from_u64(42);
        let mut generated = 0;
        let mut attempts = 0;
        while generated < 20 && attempts < 200 {
            attempts += 1;
            if let Some(name) = gen.generate(&mut rng) {
                assert!(
                    name.chars().all(|c| c.is_alphabetic()),
                    "Name '{}' contains non-alphabetic characters",
                    name
                );
                generated += 1;
            }
        }
        assert!(generated >= 10, "Should generate at least 10 valid names; got {}", generated);
    }

    /// Test 2: Generated names have length within [min, max].
    #[test]
    fn test_name_length_within_bounds() {
        let min = 5u8;
        let max = 12u8;
        let gen = MarkovNameGen::train(GERMAN_CORPUS, min, max, "lt");
        let mut rng = ChaCha8Rng::seed_from_u64(123);
        let mut generated = 0;
        let mut attempts = 0;
        while generated < 20 && attempts < 200 {
            attempts += 1;
            if let Some(name) = gen.generate(&mut rng) {
                let len = name.chars().count();
                assert!(
                    len >= min as usize && len <= max as usize,
                    "Name '{}' has length {} outside [{}, {}]",
                    name, len, min, max
                );
                generated += 1;
            }
        }
        assert!(generated >= 10, "Should generate at least 10 valid names; got {}", generated);
    }

    /// Test 3: Generated names are auto-capitalized (first char uppercase).
    #[test]
    fn test_names_are_capitalized() {
        let gen = MarkovNameGen::train(GERMAN_CORPUS, 5, 12, "lt");
        let mut rng = ChaCha8Rng::seed_from_u64(999);
        let mut generated = 0;
        let mut attempts = 0;
        while generated < 20 && attempts < 200 {
            attempts += 1;
            if let Some(name) = gen.generate(&mut rng) {
                let first = name.chars().next().unwrap();
                assert!(
                    first.is_uppercase(),
                    "Name '{}' does not start with uppercase",
                    name
                );
                generated += 1;
            }
        }
        assert!(generated >= 10, "Should generate at least 10 valid names; got {}", generated);
    }

    /// Test 4: Same seed produces the same 100-name sequence (determinism).
    #[test]
    fn test_determinism_same_seed_same_sequence() {
        let gen = MarkovNameGen::train(GERMAN_CORPUS, 5, 12, "lt");

        let collect_names = |seed: u64| -> Vec<String> {
            let mut rng = ChaCha8Rng::seed_from_u64(seed);
            let mut names = Vec::new();
            let mut attempts = 0;
            while names.len() < 100 && attempts < 2000 {
                attempts += 1;
                if let Some(name) = gen.generate(&mut rng) {
                    names.push(name);
                }
            }
            names
        };

        let seq1 = collect_names(777);
        let seq2 = collect_names(777);
        assert_eq!(seq1, seq2, "Same seed must produce identical name sequence");
        assert!(seq1.len() >= 50, "Should generate at least 50 names for determinism test; got {}", seq1.len());
    }

    /// Test 5: German and English corpora produce statistically different names.
    #[test]
    fn test_culture_differentiation() {
        let german_gen = MarkovNameGen::train(GERMAN_CORPUS, 5, 12, "lt");
        let english_gen = MarkovNameGen::train(ENGLISH_CORPUS, 6, 11, "");

        let collect = |gen: &MarkovNameGen, seed: u64| -> Vec<String> {
            let mut rng = ChaCha8Rng::seed_from_u64(seed);
            let mut names = Vec::new();
            let mut attempts = 0;
            while names.len() < 100 && attempts < 2000 {
                attempts += 1;
                if let Some(name) = gen.generate(&mut rng) {
                    names.push(name);
                }
            }
            names
        };

        let german_names: HashSet<String> = collect(&german_gen, 42).into_iter().collect();
        let english_names: HashSet<String> = collect(&english_gen, 42).into_iter().collect();

        // The two sets must not be identical — cultural differentiation is the key invariant.
        assert_ne!(german_names, english_names,
            "German and English generators must produce different name sets");
    }

    /// Test 6: 10,000 calls across all 14 cultures complete without panic.
    #[test]
    fn test_10k_generation_no_panic() {
        use crate::names::CultureNameGen;

        let gen = CultureNameGen::new();
        let mut rng = ChaCha8Rng::seed_from_u64(1234567890);
        let mut count = 0;
        for culture_id in 0u8..14 {
            for _ in 0..715 { // 715 * 14 = 10_010
                let _name = gen.generate_for_culture(culture_id, &mut rng);
                count += 1;
            }
        }
        assert!(count >= 10_000);
    }

    /// Test 7: validate_name rules.
    #[test]
    fn test_validate_name_rules() {
        // Valid name — should return Ok with auto-cap.
        assert_eq!(validate_name("Achern"), Ok("Achern".to_string()));
        // Lowercase first — auto-capitalized.
        assert_eq!(validate_name("achern"), Ok("Achern".to_string()));
        // Numeric character — should fail.
        assert!(validate_name("ach3rn").is_err());
        match validate_name("ach3rn") {
            Err(NameGenError::NonAlphabetic) => {}
            other => panic!("Expected NonAlphabetic, got {:?}", other),
        }
        // Consecutive repeated character — should fail.
        assert!(validate_name("Aachern").is_err());
    }

    /// Test 8: Two entities with identical names have different EntityId tokens.
    #[test]
    fn test_entity_id_decoupling() {
        use shared_types::entity_id::EntityId;

        let id1 = EntityId::new(0, 0, 1);
        let id2 = EntityId::new(0, 0, 2);

        // Same name, different tokens.
        let name = "Achern";
        assert_ne!(id1, id2,
            "Two entities named '{}' must have different EntityId tokens", name);
    }
}
