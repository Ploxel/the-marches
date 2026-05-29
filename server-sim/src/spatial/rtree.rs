//! R-Tree spatial index over Voronoi cell AABBs (rstar 0.12).
//!
//! # AABB approximation note
//!
//! AABB envelopes are conservative bounds. R-Tree queries return candidate cells;
//! callers must do a secondary polygon point-in-polygon check for precise membership.
//! See RESEARCH.md Pitfall 4.
//!
//! # Usage pattern
//!
//! - Build once at world boot via `WorldRTree::build_from_cells()` (bulk_load, not sequential).
//! - Query frequently during tick loop for camera-frustum and RegionManifest queries.

use rstar::{RTree, RTreeObject, AABB, PointDistance};

/// An entry in the R-Tree representing one Voronoi cell's bounding box.
#[derive(Debug, Clone, Copy)]
pub struct CellEntry {
    /// Azgaar cell index.
    pub id: u32,
    /// Axis-aligned bounding box in normalized [0,1] space.
    pub aabb: AABB<[f64; 2]>,
    /// Centroid in normalized [0,1] space.
    pub centroid: [f64; 2],
    /// Current owner faction (0 = unowned). Updated via update_cell_owner().
    ///
    /// NOTE: Do NOT derive PartialEq on CellEntry — see impl below (Pitfall 1).
    pub owner: u16,
}

impl RTreeObject for CellEntry {
    type Envelope = AABB<[f64; 2]>;

    fn envelope(&self) -> Self::Envelope {
        self.aabb
    }
}

impl PointDistance for CellEntry {
    fn distance_2(&self, point: &[f64; 2]) -> f64 {
        let dx = self.centroid[0] - point[0];
        let dy = self.centroid[1] - point[1];
        dx * dx + dy * dy
    }
}

// PartialEq must match on cell_id ONLY — not on owner (which changes on conquest).
// See RESEARCH.md Pitfall 1: derive would compare owner and cause remove() to return None.
impl PartialEq for CellEntry {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}

/// Minimal input struct for building the R-Tree — only what the seeder provides.
pub struct NormalizedCellSpatial {
    pub cell_index: u32,
    pub x_rel: f64,
    pub y_rel: f64,
    /// Pre-computed AABB: [min_x, min_y, max_x, max_y] in [0,1] space.
    pub aabb: [f64; 4],
}

/// R-Tree over Voronoi cell AABBs for bounding-box and nearest-cell queries.
pub struct WorldRTree {
    inner: RTree<CellEntry>,
}

impl WorldRTree {
    /// Build the R-Tree from cell spatial data using bulk_load (O(n log n) — NOT sequential).
    ///
    /// # Arguments
    ///
    /// * `cells` - Slice of cell spatial data. Each cell provides a centroid and AABB.
    pub fn build_from_cells(cells: &[NormalizedCellSpatial]) -> Self {
        let entries: Vec<CellEntry> = cells
            .iter()
            .map(|c| CellEntry {
                id: c.cell_index,
                aabb: AABB::from_corners([c.aabb[0], c.aabb[1]], [c.aabb[2], c.aabb[3]]),
                centroid: [c.x_rel, c.y_rel],
                owner: 0,
            })
            .collect();

        Self {
            inner: RTree::bulk_load(entries),
        }
    }

    /// Return cell IDs whose AABB intersects the given envelope, sorted by cell ID.
    ///
    /// Note: results are AABB candidates — secondary polygon check required for exact
    /// point-in-polygon membership (see RESEARCH.md Pitfall 4).
    pub fn locate_cells_in_envelope(&self, min: [f64; 2], max: [f64; 2]) -> Vec<u32> {
        let envelope = AABB::from_corners(min, max);
        // Use locate_in_envelope_intersecting — returns all elements whose envelope
        // intersects the query envelope (not strictly contained within it).
        let mut ids: Vec<u32> = self
            .inner
            .locate_in_envelope_intersecting(&envelope)
            .map(|e| e.id)
            .collect();
        // Sort for deterministic order (D-07).
        ids.sort_unstable();
        ids
    }

    /// Return the cell ID of the nearest centroid to `point`, or None if the tree is empty.
    pub fn nearest_cell(&self, point: [f64; 2]) -> Option<u32> {
        self.inner.nearest_neighbor(&point).map(|e| e.id)
    }

    /// Number of cells in the tree.
    pub fn len(&self) -> usize {
        self.inner.size()
    }

    /// True if the tree has no entries.
    pub fn is_empty(&self) -> bool {
        self.inner.size() == 0
    }

    /// Update the owner of a cell after Voronoi border mutation (WORLD-11).
    ///
    /// O(n) scan — only called on conquest events, not per-tick hot path.
    /// For a hot-path variant, maintain a side HashMap<u32, (AABB, centroid)>.
    ///
    /// Returns `true` if the cell was found and updated, `false` if not found.
    pub fn update_cell_owner(&mut self, cell_id: u32, new_owner: u16) -> bool {
        // O(n) scan to find the old entry — copy values out before mutably borrowing.
        let found = self
            .inner
            .iter()
            .find(|e| e.id == cell_id)
            .copied();

        if let Some(old) = found {
            let probe = CellEntry {
                id: cell_id,
                aabb: old.aabb,
                centroid: old.centroid,
                owner: old.owner,
            };
            self.inner.remove(&probe);
            self.inner.insert(CellEntry {
                id: cell_id,
                aabb: old.aabb,
                centroid: old.centroid,
                owner: new_owner,
            });
            true
        } else {
            false
        }
    }

    /// Return the current owner of a cell by ID, or None if not found.
    ///
    /// O(n) scan — for verification and testing purposes only.
    pub fn owner_of(&self, cell_id: u32) -> Option<u16> {
        self.inner.iter().find(|e| e.id == cell_id).map(|e| e.owner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_test_cells(n: u32) -> Vec<NormalizedCellSpatial> {
        (0..n)
            .map(|i| {
                let x = i as f64 / n as f64;
                let y = i as f64 / n as f64;
                NormalizedCellSpatial {
                    cell_index: i,
                    x_rel: x,
                    y_rel: y,
                    aabb: [x - 0.005, y - 0.005, x + 0.005, y + 0.005],
                }
            })
            .collect()
    }

    /// Test 1: WorldRTree built from N cells has size == N.
    #[test]
    fn test_rtree_size() {
        let cells = make_test_cells(100);
        let tree = WorldRTree::build_from_cells(&cells);
        assert_eq!(tree.len(), 100, "R-Tree size should equal input count");
    }

    /// Test 2: locate_cells_in_envelope([0,0],[1,1]) returns all cells.
    #[test]
    fn test_locate_all_cells() {
        let cells = make_test_cells(100);
        let tree = WorldRTree::build_from_cells(&cells);
        let found = tree.locate_cells_in_envelope([0.0, 0.0], [1.0, 1.0]);
        assert_eq!(
            found.len(),
            100,
            "Full-world query should return all 100 cells"
        );
    }

    /// Test 3: locate_cells_in_envelope returns count equal to brute-force count.
    #[test]
    fn test_locate_matches_brute_force() {
        let cells = make_test_cells(1000);
        let tree = WorldRTree::build_from_cells(&cells);

        let min = [0.4, 0.4];
        let max = [0.6, 0.6];

        // R-Tree query.
        let rtree_count = tree.locate_cells_in_envelope(min, max).len();

        // Brute-force: cells whose AABB [x-0.005, y-0.005, x+0.005, y+0.005] intersects [min, max].
        let brute_count = cells
            .iter()
            .filter(|c| {
                c.aabb[0] <= max[0]
                    && c.aabb[2] >= min[0]
                    && c.aabb[1] <= max[1]
                    && c.aabb[3] >= min[1]
            })
            .count();

        assert_eq!(
            rtree_count, brute_count,
            "R-Tree count {} must match brute-force count {}",
            rtree_count, brute_count
        );
    }

    /// Test 4: nearest_cell returns a valid index.
    #[test]
    fn test_nearest_cell() {
        let cells = make_test_cells(100);
        let tree = WorldRTree::build_from_cells(&cells);
        let nearest = tree.nearest_cell([0.5, 0.5]);
        assert!(nearest.is_some(), "nearest_cell should return Some");
        let id = nearest.unwrap();
        assert!(id < 100, "nearest cell ID should be in valid range");
    }

    /// Test 5: update_cell_owner on an existing cell returns true and follow-up
    /// owner_of returns the new owner (WORLD-11 differential update).
    #[test]
    fn test_differential_update_returns_new_owner() {
        let cells = make_test_cells(50);
        let mut tree = WorldRTree::build_from_cells(&cells);

        // Initially all cells have owner == 0.
        assert_eq!(tree.owner_of(10), Some(0), "Initial owner should be 0");

        // Update owner for cell 10 to faction 5.
        let updated = tree.update_cell_owner(10, 5);
        assert!(updated, "update_cell_owner should return true for existing cell");

        // Follow-up query: owner_of should return 5.
        assert_eq!(
            tree.owner_of(10),
            Some(5),
            "owner_of should return new owner 5 after update"
        );

        // Tree size must remain unchanged (no entry lost or duplicated).
        assert_eq!(tree.len(), 50, "Tree size must remain 50 after differential update");

        // locate_cells_in_envelope over the cell's position should return the cell.
        let x = 10.0_f64 / 50.0_f64;
        let found = tree.locate_cells_in_envelope(
            [x - 0.01, x - 0.01],
            [x + 0.01, x + 0.01],
        );
        assert!(
            found.contains(&10),
            "locate_cells_in_envelope should still find cell 10 after update"
        );
    }

    /// Test 6: update_cell_owner on a non-existent cell_id returns false.
    #[test]
    fn test_differential_update_nonexistent_returns_false() {
        let cells = make_test_cells(10);
        let mut tree = WorldRTree::build_from_cells(&cells);
        let result = tree.update_cell_owner(9999, 1);
        assert!(!result, "update_cell_owner should return false for non-existent cell");
    }

    /// Test 7: CellEntry PartialEq compares by cell_id only — two entries with same
    /// id but different owner are considered equal (Pitfall 1 guard).
    #[test]
    fn test_cell_entry_partial_eq_by_id_only() {
        let aabb = AABB::from_corners([0.0, 0.0], [0.1, 0.1]);
        let entry_a = CellEntry { id: 42, aabb, centroid: [0.05, 0.05], owner: 0 };
        let entry_b = CellEntry { id: 42, aabb, centroid: [0.05, 0.05], owner: 7 };
        let entry_c = CellEntry { id: 99, aabb, centroid: [0.05, 0.05], owner: 0 };

        assert_eq!(entry_a, entry_b, "Same id, different owner → must be equal");
        assert_ne!(entry_a, entry_c, "Different id → must not be equal");
    }
}
