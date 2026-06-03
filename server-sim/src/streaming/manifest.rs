//! Server-side RegionManifest construction helpers.
//!
//! Wire types (RegionManifestRequest / RegionManifest / HeightGrid / BurgPin / ManifestLod)
//! live in shared-types::wire_protocol — this module has the server-side builder.
//!
//! This is intentionally thin — just a named constructor to avoid inline struct construction
//! scattered through coordinator.rs.

// Float fields in RegionManifest/HeightGrid are render-path types — float OK per RESEARCH.md.
#![allow(clippy::float_arithmetic)]

use shared_types::wire_protocol::{BurgPin, HeightGrid, ManifestLod, RegionManifest, StructurePin};

/// Construct a RegionManifest from server-side bake results.
///
/// This is a named constructor to keep coordinator.rs clean. The lod is fixed to
/// ManifestLod::Cell for P3 (full micro terrain). In a future wave, ManifestLod::Region
/// would return metadata only (no height samples).
pub fn build_manifest(
    cell_id: u32,
    server_tick: u32,
    height_grid: HeightGrid,
    burg_pins: Vec<BurgPin>,
    structures: Vec<StructurePin>,
) -> RegionManifest {
    RegionManifest {
        cell_id,
        lod: ManifestLod::Cell,
        height_samples: height_grid,
        burg_pins,
        server_tick,
        structures,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use shared_types::wire_protocol::{HeightGrid, StructurePin};

    #[test]
    fn build_manifest_constructs_correct_fields() {
        let grid = HeightGrid {
            width: 4,
            height: 4,
            samples: vec![0.0f32; 16],
        };
        let manifest = build_manifest(42, 99, grid, vec![], vec![]);
        assert_eq!(manifest.cell_id, 42);
        assert_eq!(manifest.server_tick, 99);
        assert_eq!(manifest.height_samples.width, 4);
        assert_eq!(manifest.height_samples.height, 4);
        assert_eq!(manifest.height_samples.samples.len(), 16);
        assert!(manifest.burg_pins.is_empty());
        assert!(manifest.structures.is_empty());
        matches!(manifest.lod, ManifestLod::Cell);
    }

    #[test]
    fn build_manifest_round_trips_via_postcard() {
        let samples: Vec<f32> = (0..16).map(|i| i as f32).collect();
        let grid = HeightGrid {
            width: 4,
            height: 4,
            samples: samples.clone(),
        };
        let manifest = build_manifest(7, 123, grid, vec![], vec![]);
        let bytes = postcard::to_allocvec(&manifest).expect("serialize manifest");
        let decoded: RegionManifest =
            postcard::from_bytes(&bytes).expect("deserialize manifest");
        assert_eq!(decoded.cell_id, 7);
        assert_eq!(decoded.server_tick, 123);
        assert_eq!(decoded.height_samples.samples.len(), 16);
    }

    /// Test build_manifest_with_structures: one StructurePin survives into the manifest.
    #[test]
    fn build_manifest_with_structures() {
        let grid = HeightGrid { width: 2, height: 2, samples: vec![0.0f32; 4] };
        let pin = StructurePin { struct_id: 42, x_cell_rel: 0.5, y_cell_rel: 0.25, struct_type: 1 };
        let manifest = build_manifest(10, 5, grid, vec![], vec![pin]);
        assert_eq!(manifest.structures.len(), 1);
        assert_eq!(manifest.structures[0].struct_id, 42);
        assert!((manifest.structures[0].x_cell_rel - 0.5).abs() < 1e-5);
        assert_eq!(manifest.structures[0].struct_type, 1);
    }

    /// Test build_manifest_empty_structures: empty structures list produces manifest with
    /// structures.is_empty().
    #[test]
    fn build_manifest_empty_structures() {
        let grid = HeightGrid { width: 2, height: 2, samples: vec![0.0f32; 4] };
        let manifest = build_manifest(0, 0, grid, vec![], vec![]);
        assert!(manifest.structures.is_empty());
    }
}
