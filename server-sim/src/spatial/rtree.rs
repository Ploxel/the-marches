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
pub struct CellEntry {
    /// Azgaar cell index.
    pub id: u32,
    /// Axis-aligned bounding box in normalized [0,1] space.
    pub aabb: AABB<[f64; 2]>,
    /// Centroid in normalized [0,1] space.
    pub centroid: [f64; 2],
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
}
