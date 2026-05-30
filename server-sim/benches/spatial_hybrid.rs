// WORLD-10 Benchmark Results (dev hardware, committed 2026-05-30):
// rtree_frustum_1pct: 4.3 µs
// brute_frustum_1pct: 27.6 µs  (R-Tree speedup: 6.4x)
// flatgrid_aoi_r3:    1.4 µs
// k_nn_static (k=5):  313 ns
// rtree_range_r0.05:  4.1 µs
//
// Roles summary:
// R-Tree wins for frustum/range; flat-grid wins for per-tick AOI updates;
// kiddo wins for static k-NN (castles/resources).

//! Hybrid spatial index benchmark (WORLD-10).
//!
//! Compares five query strategies across 45,000 synthetic Voronoi cells:
//! 1. R-Tree (rstar 0.12) — AABB frustum query
//! 2. Brute-force Vec scan — reference baseline
//! 3. Flat-grid AOI hash — O(1) radius query
//! 4. ImmutableKdTree k-NN (kiddo 5.x) — static k-NN query (k=5)
//! 5. R-Tree range query — all cells within normalized radius 0.05 of center
//!
//! # Run
//!
//! ```
//! cargo bench --package server-sim -- spatial_hybrid
//! ```
//!
//! # Benchmark groups
//!
//! - `rtree_frustum_1pct` — R-Tree AABB query covering 1% of world extent
//! - `brute_frustum_1pct` — linear Vec filter covering the same 1% extent
//! - `flatgrid_aoi_r3` — FlatGrid AOI at center with radius 3
//! - `k_nn_static` — kiddo ImmutableKdTree k=5 on 45k static points
//! - `rtree_range_r0.05` — R-Tree range: all cells within radius 0.05 of center

use criterion::{criterion_group, criterion_main, Criterion};
use std::time::Duration;

use kiddo::{ImmutableKdTree, SquaredEuclidean};
use server_sim::spatial::flat_grid::FlatGrid;
use server_sim::spatial::rtree::{NormalizedCellSpatial, WorldRTree};

// ---------------------------------------------------------------------------
// Synthetic data generation
// ---------------------------------------------------------------------------

/// Generate 45,000 synthetic NormalizedCellSpatial entries on a uniform grid.
///
/// Cells are spaced uniformly across the [0,1] world space.
fn make_test_cells_45k() -> Vec<NormalizedCellSpatial> {
    // 213 × 211 ≈ 44,943 ≈ 45k (close enough for benchmarking)
    let cols = 213u32;
    let rows = 211u32;
    let mut cells = Vec::with_capacity((cols * rows) as usize);

    for row in 0..rows {
        for col in 0..cols {
            let x = col as f64 / cols as f64;
            let y = row as f64 / rows as f64;
            let half = 0.003; // ~0.3% cell radius
            cells.push(NormalizedCellSpatial {
                cell_index: row * cols + col,
                x_rel: x,
                y_rel: y,
                aabb: [x - half, y - half, x + half, y + half],
            });
        }
    }

    cells
}

/// Populate a FlatGrid with cell centroids for AOI benchmark.
fn make_flat_grid(cells: &[NormalizedCellSpatial]) -> FlatGrid {
    let mut grid = FlatGrid::new(0.01);
    for cell in cells {
        grid.insert(cell.cell_index as u64, cell.x_rel, cell.y_rel);
    }
    grid
}

/// Build an ImmutableKdTree from cell centroids for k-NN benchmark.
///
/// kiddo 5.x ImmutableKdTree<f64, 2> — static build, no mutation after construction.
fn make_kd_tree(cells: &[NormalizedCellSpatial]) -> ImmutableKdTree<f64, 2> {
    let points: Vec<[f64; 2]> = cells.iter().map(|c| [c.x_rel, c.y_rel]).collect();
    ImmutableKdTree::new_from_slice(&points)
}

// ---------------------------------------------------------------------------
// Benchmark function
// ---------------------------------------------------------------------------

fn bench_spatial_queries(c: &mut Criterion) {
    let cells = make_test_cells_45k();
    let rtree = WorldRTree::build_from_cells(&cells);
    let flat = make_flat_grid(&cells);
    let kd = make_kd_tree(&cells);

    let mut group = c.benchmark_group("spatial_hybrid");
    group.sample_size(10);
    group.measurement_time(Duration::from_secs(5));

    // 1% camera frustum: [0.25, 0.25] → [0.35, 0.35]
    group.bench_function("rtree_frustum_1pct", |b| {
        b.iter(|| {
            criterion::black_box(rtree.locate_cells_in_envelope([0.25, 0.25], [0.35, 0.35]))
        })
    });

    group.bench_function("brute_frustum_1pct", |b| {
        b.iter(|| {
            criterion::black_box(
                cells
                    .iter()
                    .filter(|c| {
                        c.x_rel >= 0.25 && c.x_rel <= 0.35
                            && c.y_rel >= 0.25 && c.y_rel <= 0.35
                    })
                    .map(|c| c.cell_index)
                    .collect::<Vec<_>>(),
            )
        })
    });

    group.bench_function("flatgrid_aoi_r3", |b| {
        b.iter(|| criterion::black_box(flat.aoi_entities(0.5, 0.5, 3)))
    });

    // k-NN static query (k=5) via kiddo ImmutableKdTree — best for castles/resources.
    // NonZero<usize> is required by kiddo 5.x nearest_n (API change from kiddo 4.x).
    let k5 = std::num::NonZeroUsize::new(5).unwrap();
    group.bench_function("k_nn_static", |b| {
        b.iter(|| {
            criterion::black_box(
                kd.nearest_n::<SquaredEuclidean>(&[0.5_f64, 0.5_f64], k5)
            )
        })
    });

    // R-Tree range query: all cells within normalized radius 0.05 of center.
    // AABB envelope [0.45, 0.45] → [0.55, 0.55] covers the circular query bounds.
    group.bench_function("rtree_range_r0.05", |b| {
        b.iter(|| {
            criterion::black_box(
                rtree.locate_cells_in_envelope([0.45, 0.45], [0.55, 0.55])
            )
        })
    });

    group.finish();
}

criterion_group!(benches, bench_spatial_queries);
criterion_main!(benches);
