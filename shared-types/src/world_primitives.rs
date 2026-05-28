//! World primitive enums shared across all crates.
//!
//! BiomeType covers the 13 biome IDs used in Azgaar's biomesData (IDs 0–12).
//! TierType represents the political tier of a faction/state.
//! RiverType classifies water features.

/// Biome classification — 13 IDs from Azgaar biomesData (0–12).
///
/// Values match pack.cells[].biome in the Azgaar JSON export exactly.
/// Use TryFrom<u8> to validate values received from the import pipeline.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[repr(u8)]
pub enum BiomeType {
    Marine = 0,
    HotDesert = 1,
    ColdDesert = 2,
    Savanna = 3,
    Grassland = 4,
    TropicalSeasonal = 5,
    TemperateDeciduous = 6,
    TropicalRainforest = 7,
    TemperateRainforest = 8,
    Taiga = 9,
    Tundra = 10,
    Glacier = 11,
    Wetland = 12,
}

impl TryFrom<u8> for BiomeType {
    type Error = u8;

    /// Convert a raw u8 biome ID to BiomeType.
    ///
    /// Returns `Err(value)` for values > 12, preventing undefined enum variants
    /// from entering the simulation (T-01-04 mitigation).
    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            0 => Ok(BiomeType::Marine),
            1 => Ok(BiomeType::HotDesert),
            2 => Ok(BiomeType::ColdDesert),
            3 => Ok(BiomeType::Savanna),
            4 => Ok(BiomeType::Grassland),
            5 => Ok(BiomeType::TropicalSeasonal),
            6 => Ok(BiomeType::TemperateDeciduous),
            7 => Ok(BiomeType::TropicalRainforest),
            8 => Ok(BiomeType::TemperateRainforest),
            9 => Ok(BiomeType::Taiga),
            10 => Ok(BiomeType::Tundra),
            11 => Ok(BiomeType::Glacier),
            12 => Ok(BiomeType::Wetland),
            other => Err(other),
        }
    }
}

/// Political tier of a faction/state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[repr(u8)]
pub enum TierType {
    County = 0,
    Duchy = 1,
    Kingdom = 2,
    Empire = 3,
}

/// River/water feature classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[repr(u8)]
pub enum RiverType {
    River = 0,
    Stream = 1,
    Canal = 2,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn biome_try_from_valid() {
        assert_eq!(BiomeType::try_from(0), Ok(BiomeType::Marine));
        assert_eq!(BiomeType::try_from(12), Ok(BiomeType::Wetland));
    }

    #[test]
    fn biome_try_from_invalid() {
        assert_eq!(BiomeType::try_from(13), Err(13u8));
        assert_eq!(BiomeType::try_from(255), Err(255u8));
    }
}
