// SPATIAL STACK ROLES (D-08):
// - WorldRTree (rstar): bounding-box queries, camera-frustum queries, RegionManifest queries. NOT for O(1) point updates.
// - FlatGrid: O(1) AOI update for mobile entities (players, NPCs, armies). Grid cell_size ≈ 0.01 (normalized) covers ~130 km.
// - BurgKdTree (kiddo ImmutableKdTree): static burg/castle k-NN. Never mutated after world boot.

//! Hybrid spatial indexing stack for the Eryndor simulation world.
//!
//! Three complementary spatial structures serve different query patterns:
//!
//! - [`rtree::WorldRTree`]: R-Tree over Voronoi cell AABBs for bounding-box / camera-frustum
//!   queries. Best for "which cells are in this screen region?".
//! - [`flat_grid::FlatGrid`]: O(1) AOI update hash for mobile entities (players, NPCs, armies).
//!   Best for "which entities are near this position?".
//! - [`kdtree::BurgKdTree`]: ImmutableKdTree for static infrastructure k-NN. Best for
//!   "which burg is nearest to this coordinate?".

pub mod flat_grid;
pub mod kdtree;
pub mod rtree;
