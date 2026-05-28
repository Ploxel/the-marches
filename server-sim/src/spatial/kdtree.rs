//! ImmutableKdTree for static burg/castle k-NN queries (kiddo 5.x).
//!
//! # Usage
//!
//! ```ignore
//! let tree = BurgKdTree::build_from_burgs(&positions, &indices);
//! let nearest = tree.nearest_burg([0.5, 0.5]);
//! ```
//!
//! # Why ImmutableKdTree
//!
//! Burg/castle positions never change in P1. ImmutableKdTree is 2-5x faster than
//! mutable alternatives for construction and k-NN queries on static data.

use kiddo::{ImmutableKdTree, SquaredEuclidean};

// In kiddo 5.x, ImmutableKdTree<A, const K: usize> — only 2 type params.
// The bucket size is determined automatically.

/// Nearest burg result from a k-NN query.
#[derive(Debug, Clone, Copy)]
pub struct NearestBurg {
    /// Azgaar burg index.
    pub burg_index: u32,
    /// Squared Euclidean distance in normalized [0,1] space.
    pub squared_distance: f64,
}

/// ImmutableKdTree over static burg positions in normalized [0,1] space.
///
/// Never mutated after world boot.
pub struct BurgKdTree {
    inner: ImmutableKdTree<f64, 2>,
    /// Burg indices in the same positional order as the input to build_from_burgs.
    /// Used to map from tree item index back to burg_index.
    burg_indices: Vec<u32>,
}

impl BurgKdTree {
    /// Build the ImmutableKdTree from burg positions and their corresponding indices.
    ///
    /// # Arguments
    ///
    /// * `burg_positions` - Slice of [x_rel, y_rel] positions in normalized [0,1] space.
    /// * `burg_indices` - Corresponding Azgaar burg indices (same length as burg_positions).
    pub fn build_from_burgs(burg_positions: &[[f64; 2]], burg_indices: &[u32]) -> Self {
        assert_eq!(
            burg_positions.len(),
            burg_indices.len(),
            "burg_positions and burg_indices must have the same length"
        );

        let inner: ImmutableKdTree<f64, 2> = ImmutableKdTree::new_from_slice(burg_positions);

        Self {
            inner,
            burg_indices: burg_indices.to_vec(),
        }
    }

    /// Return the nearest burg to `point`, or None if the tree is empty.
    ///
    /// # Arguments
    ///
    /// * `point` - Query point in normalized [0,1] space: [x_rel, y_rel].
    pub fn nearest_burg(&self, point: [f64; 2]) -> Option<NearestBurg> {
        if self.burg_indices.is_empty() {
            return None;
        }

        let result = self.inner.nearest_one::<SquaredEuclidean>(&point);
        let burg_index = self
            .burg_indices
            .get(result.item as usize)
            .copied()
            .unwrap_or(0);

        Some(NearestBurg {
            burg_index,
            squared_distance: result.distance,
        })
    }

    /// Number of burgs in the tree.
    pub fn len(&self) -> usize {
        self.burg_indices.len()
    }

    /// True if the tree has no entries.
    pub fn is_empty(&self) -> bool {
        self.burg_indices.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_test_burgs(n: u32) -> (Vec<[f64; 2]>, Vec<u32>) {
        let positions: Vec<[f64; 2]> = (0..n)
            .map(|i| {
                let t = i as f64 / n as f64;
                [t, t]
            })
            .collect();
        let indices: Vec<u32> = (1..=n).collect(); // burg indices start at 1
        (positions, indices)
    }

    /// Test 4: BurgKdTree built from 669 positions has a valid nearest result.
    #[test]
    fn test_nearest_burg_valid() {
        let (positions, indices) = make_test_burgs(669);
        let tree = BurgKdTree::build_from_burgs(&positions, &indices);
        let nearest = tree.nearest_burg([0.5, 0.5]);
        assert!(nearest.is_some(), "nearest_burg should return Some for non-empty tree");
        let nb = nearest.unwrap();
        assert!(nb.burg_index >= 1, "burg_index should be in valid range (>= 1)");
        assert!(nb.burg_index <= 669, "burg_index should be in valid range (<= 669)");
    }

    /// Test: BurgKdTree::len() matches input count.
    #[test]
    fn test_kdtree_size() {
        let (positions, indices) = make_test_burgs(100);
        let tree = BurgKdTree::build_from_burgs(&positions, &indices);
        assert_eq!(tree.len(), 100, "KdTree size should equal input count");
    }

    /// Test: nearest_burg for empty tree returns None.
    #[test]
    fn test_empty_tree() {
        let tree = BurgKdTree::build_from_burgs(&[], &[]);
        assert!(tree.nearest_burg([0.5, 0.5]).is_none(), "Empty tree should return None");
    }
}
