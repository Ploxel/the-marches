//! Flat-grid AOI hash for O(1) entity position updates.
//!
//! # Design
//!
//! A uniform grid partitioning the normalized [0,1] world space into cells of size
//! `cell_size`. Mobile entities (players, NPCs, armies) register their position here.
//! On entity move, call `remove(old_pos)` + `insert(new_pos)` — both are O(1).
//!
//! # Determinism (D-07)
//!
//! Uses `BTreeMap` and `BTreeSet` exclusively — NEVER `HashMap` or `HashSet`.
//! `BTreeSet` iteration is already key-sorted, so `aoi_entities` returns results in
//! deterministic order without an extra sort step.
//!
//! # Grid cell size
//!
//! Default `cell_size = 0.01` covers approximately 130 km per grid cell in the
//! 13,000 km world (1% of normalized width/height). Adjust for density needs.

use std::collections::{BTreeMap, BTreeSet};

/// O(1) AOI hash map for mobile entities.
///
/// # Invariant
///
/// All keys in `cells` are (column, row) grid keys derived from `grid_key(x, y)`.
/// Entities in the same grid cell share a key. Queries expand to adjacent cells via
/// `radius_cells` parameter in `aoi_entities`.
pub struct FlatGrid {
    /// Grid cell size in normalized [0,1] world space.
    pub cell_size: f64,
    /// Map from (column, row) → set of entity token u64 values.
    /// BTreeMap ensures deterministic iteration over grid cells.
    /// BTreeSet ensures deterministic iteration over entities within a cell.
    cells: BTreeMap<(i32, i32), BTreeSet<u64>>,
}

impl FlatGrid {
    /// Create a new FlatGrid with the given cell size.
    ///
    /// # Arguments
    ///
    /// * `cell_size` - Grid cell size in normalized [0,1] space. Typical: 0.01.
    pub fn new(cell_size: f64) -> Self {
        Self {
            cell_size,
            cells: BTreeMap::new(),
        }
    }

    /// Compute the (column, row) grid key for a world position.
    fn grid_key(&self, x: f64, y: f64) -> (i32, i32) {
        // Allow negative positions (entities outside [0,1] during edge transitions).
        ((x / self.cell_size) as i32, (y / self.cell_size) as i32)
    }

    /// Register an entity at position (x, y).
    ///
    /// # Arguments
    ///
    /// * `entity` - Entity token (u64 packed EntityId).
    /// * `x`, `y` - Normalized world position in [0,1].
    pub fn insert(&mut self, entity: u64, x: f64, y: f64) {
        let key = self.grid_key(x, y);
        self.cells.entry(key).or_default().insert(entity);
    }

    /// Remove an entity from its previous position.
    ///
    /// # Arguments
    ///
    /// * `entity` - Entity token to remove.
    /// * `old_x`, `old_y` - The position used when `insert` was called.
    pub fn remove(&mut self, entity: u64, old_x: f64, old_y: f64) {
        let key = self.grid_key(old_x, old_y);
        if let Some(set) = self.cells.get_mut(&key) {
            set.remove(&entity);
            if set.is_empty() {
                self.cells.remove(&key);
            }
        }
    }

    /// Return all entity tokens within `radius_cells` grid cells of (cx, cy).
    ///
    /// Results are in deterministic order (BTreeSet iteration = ascending token order).
    ///
    /// # Arguments
    ///
    /// * `cx`, `cy` - Center position in normalized world space.
    /// * `radius_cells` - Radius in grid cells (0 = same cell only).
    pub fn aoi_entities(&self, cx: f64, cy: f64, radius_cells: i32) -> Vec<u64> {
        let (gc, gr) = self.grid_key(cx, cy);
        let mut result = Vec::new();

        for dc in -radius_cells..=radius_cells {
            for dr in -radius_cells..=radius_cells {
                let key = (gc + dc, gr + dr);
                if let Some(set) = self.cells.get(&key) {
                    result.extend(set.iter().copied());
                }
            }
        }

        result
    }

    /// Return the total number of entity positions registered.
    pub fn entity_count(&self) -> usize {
        self.cells.values().map(|s| s.len()).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Test 5: insert then aoi_entities(radius=0) returns the entity.
    #[test]
    fn test_insert_and_query() {
        let mut grid = FlatGrid::new(0.01);
        grid.insert(1u64, 0.3, 0.4);
        let found = grid.aoi_entities(0.3, 0.4, 0);
        assert!(found.contains(&1u64), "Inserted entity should be found at same position");
    }

    /// Test 6: remove then aoi_entities returns empty.
    #[test]
    fn test_remove() {
        let mut grid = FlatGrid::new(0.01);
        grid.insert(1u64, 0.3, 0.4);
        grid.remove(1u64, 0.3, 0.4);
        let found = grid.aoi_entities(0.3, 0.4, 0);
        assert!(found.is_empty(), "Entity should be absent after remove");
    }

    /// Test 7: Two FlatGrid instances with same insertions produce identical aoi_entities.
    #[test]
    fn test_determinism() {
        let mut g1 = FlatGrid::new(0.01);
        let mut g2 = FlatGrid::new(0.01);

        for i in 0u64..10 {
            let x = 0.3 + i as f64 * 0.001;
            let y = 0.4 + i as f64 * 0.001;
            g1.insert(i, x, y);
            g2.insert(i, x, y);
        }

        let r1 = g1.aoi_entities(0.305, 0.405, 1);
        let r2 = g2.aoi_entities(0.305, 0.405, 1);

        assert_eq!(r1, r2, "Identical grids must produce identical aoi_entities results");
    }

    /// Test: FlatGrid uses BTreeMap — verify no HashMap is present by testing sorted iteration.
    #[test]
    fn test_sorted_iteration() {
        let mut grid = FlatGrid::new(0.1); // large cell so all land in same cell
        // Insert in reverse order.
        for i in (0u64..5).rev() {
            grid.insert(i, 0.5, 0.5);
        }
        let found = grid.aoi_entities(0.5, 0.5, 0);
        // BTreeSet iteration is ascending, so should be 0,1,2,3,4.
        assert_eq!(found, vec![0u64, 1, 2, 3, 4], "Results should be sorted ascending");
    }
}
