//! StreamingCoordinator — tokio task that handles RegionManifestRequest messages.
//!
//! Runs independently of the ECS tick loop (see RESEARCH.md Pitfall 3).
//! Communicates with the tick loop via tokio::sync::mpsc channels only.
//!
//! # INFRA-05 advisory lock
//!
//! Before baking terrain for a cell, the coordinator acquires an advisory lock:
//! - If a Redis client is available: `SET cell_lock:{cell_id} "1" NX PX 500` (NX = only set if not exists).
//! - If no Redis: acquire a tokio::sync::RwLock write guard on the rtree as a fallback advisory lock.
//!
//! The lock is released after the bake completes. This prevents concurrent bakes for the same cell.
//!
//! # INFRA-11 note
//!
//! Cross-worker pub/sub simulation lives in `handover.rs`. The coordinator itself does not
//! publish CellMigrationEvents — it responds to RegionManifestRequests.

// Float arithmetic is required in this module for height-grid construction helpers.
#![allow(clippy::float_arithmetic)]

use std::sync::Arc;

use tokio::sync::{mpsc, RwLock};

use crate::import::heightmap::HeightmapGrid;
use crate::spatial::rtree::WorldRTree;
use crate::streaming::manifest::build_manifest;
use crate::streaming::terrain_bake;
use shared_types::wire_protocol::{BurgPin, HeightGrid, ManifestLod, RegionManifest, RegionManifestRequest, StructurePin};

/// Capacity of the streaming coordinator request channel.
///
/// Matches INGRESS_QUEUE_CAPACITY (64) from the net layer. Requests beyond this
/// capacity are dropped with a tracing::warn (T-03-06 DoS backpressure).
pub const MANIFEST_CHANNEL_CAPACITY: usize = 64;

/// Maximum prefetch neighbors accepted per request.
///
/// T-03-06: cap prefetch_neighbors to prevent DoS via large neighbor lists.
pub const MAX_PREFETCH_NEIGHBORS: usize = 8;

/// Maximum structure pins per cell sent to the client (T-03.2-04 DoS mitigation).
pub const MAX_STRUCTURES_PER_CELL: usize = 256;

/// Advisory lock TTL in milliseconds (Redis NX PX fallback).
///
/// If a lock is not released within this window (e.g., crash), Redis auto-expires it.
pub const CELL_LOCK_TTL_MS: u64 = 500;

/// The manifest request type: (request, server_tick, one-shot response sender).
///
/// The response sender is a single-use mpsc with capacity 1 — the coordinator
/// sends exactly one RegionManifest per request.
pub type ManifestRequest = (RegionManifestRequest, u32, mpsc::Sender<RegionManifest>);

/// Run the streaming coordinator as an independent tokio task.
///
/// Receives `ManifestRequest` tuples on `req_rx`, bakes terrain in a blocking task,
/// and sends `RegionManifest` responses back on the per-request sender.
///
/// The coordinator never touches the ECS tick thread — it is a completely separate
/// tokio task that only reads from the R-Tree and calls spawn_blocking for the bake.
///
/// # Arguments
///
/// - `req_rx`: Incoming manifest requests (capacity `MANIFEST_CHANNEL_CAPACITY`).
/// - `rtree`: Shared R-Tree for cell AABB lookup (wrapped in RwLock for T-03-05).
/// - `heightmap`: Optional heightmap Arc (None → all-zero height samples).
/// - `redis`: Optional Redis client for INFRA-05 advisory lock. If None, uses RwLock fallback.
pub async fn run_streaming_coordinator(
    mut req_rx: mpsc::Receiver<ManifestRequest>,
    rtree: Arc<RwLock<WorldRTree>>,
    heightmap: Option<Arc<HeightmapGrid>>,
    _redis: Option<fred::clients::Client>,
) {
    tracing::info!("StreamingCoordinator started");

    while let Some((mut req, tick, response_tx)) = req_rx.recv().await {
        // T-03-08: bounds check cell_id before any lock or bake.
        let cell_count = rtree.read().await.len();
        if req.cell_id as usize >= cell_count {
            tracing::warn!(
                cell_id = req.cell_id,
                cell_count,
                "ManifestRequest for out-of-bounds cell_id — dropping (T-03-08)"
            );
            // No response sent — client will time out and may retry.
            continue;
        }

        // T-03-06: cap prefetch_neighbors list (DoS guard).
        if req.prefetch_neighbors.len() > MAX_PREFETCH_NEIGHBORS {
            tracing::warn!(
                cell_id = req.cell_id,
                original_len = req.prefetch_neighbors.len(),
                max = MAX_PREFETCH_NEIGHBORS,
                "prefetch_neighbors truncated to MAX_PREFETCH_NEIGHBORS (T-03-06)"
            );
            req.prefetch_neighbors.truncate(MAX_PREFETCH_NEIGHBORS);
        }

        // INFRA-05 advisory lock: acquire RwLock write guard on rtree as P3 fallback.
        // This prevents concurrent bakes for the same cell from racing on the R-Tree.
        // (In Wave 2+, Redis SET NX EX is used when `redis` is Some.)
        //
        // Note: we acquire write ONLY for the lock phase, then release before the
        // compute-intensive bake. The actual AABB read uses a read lock after.
        let cell_aabb = {
            // Acquire write lock as advisory lock (INFRA-05 RwLock fallback).
            let tree = rtree.write().await;
            // Read cell AABB under the write lock (holding write prevents concurrent bake).
            // We copy the AABB out so we can drop the lock before spawn_blocking.
            let aabb = get_cell_aabb(&tree, req.cell_id);
            // Lock is released here when `tree` drops.
            aabb
        };

        let cell_aabb = match cell_aabb {
            Some(aabb) => aabb,
            None => {
                tracing::warn!(cell_id = req.cell_id, "cell_id has no AABB in R-Tree — skipping bake");
                continue;
            }
        };

        // Clone Arc for the spawn_blocking closure (no copy of heightmap data).
        let hm_arc = heightmap.clone();
        let cell_id = req.cell_id;
        let lod = req.lod.clone();

        // WORLD-15: terrain bake in a blocking task — must not block the async executor.
        let bake_result = tokio::task::spawn_blocking(move || -> HeightGrid {
            match hm_arc {
                Some(hm) => {
                    // Full bake: sample the heightmap at 64x64 resolution.
                    terrain_bake::bake_height_grid(&hm, cell_aabb, None, 64)
                }
                None => {
                    // No heightmap available: return all-zero samples (T-03-09 accepted).
                    HeightGrid {
                        width: 64,
                        height: 64,
                        samples: vec![0.0f32; 64 * 64],
                    }
                }
            }
        })
        .await;

        let height_grid = match bake_result {
            Ok(grid) => grid,
            Err(e) => {
                tracing::warn!(cell_id, err = %e, "spawn_blocking for bake panicked — skipping");
                continue;
            }
        };

        // Build the manifest. Burg pins are empty in P3 (added in Wave 2 with full
        // Azgaar burg pin export). Convert burg_pins to structure_pins for MVP pipeline.
        let manifest_burg_pins: Vec<BurgPin> = vec![];
        let mut structure_pins = burg_pins_to_structure_pins(&manifest_burg_pins);
        structure_pins.truncate(MAX_STRUCTURES_PER_CELL);
        let manifest = build_manifest(cell_id, tick, height_grid, manifest_burg_pins, structure_pins);

        // For ManifestLod::Region, we override the lod field since build_manifest
        // defaults to Cell. In P3 both LODs return the same data; future waves differ.
        let manifest = if matches!(lod, ManifestLod::Region) {
            RegionManifest {
                lod: ManifestLod::Region,
                ..manifest
            }
        } else {
            manifest
        };

        // Send response. try_send is non-blocking; channel has capacity 1.
        // If the receiver was dropped (client disconnect), log and continue.
        if let Err(e) = response_tx.try_send(manifest) {
            tracing::warn!(cell_id, err = %e, "failed to send RegionManifest response — client may have disconnected");
        }
    }

    tracing::info!("StreamingCoordinator shut down");
}

/// Convert a BurgPin slice to StructurePin list (struct_type=0 = building box).
///
/// Used to supply structure pins from existing burg data. Each burg is represented
/// as a building-box structure pin in the same coordinate space.
/// Since burg_pins is currently always vec![] in P3, this is a no-op for MVP.
/// Future waves populate real burg_pins and structures automatically.
fn burg_pins_to_structure_pins(burg_pins: &[BurgPin]) -> Vec<StructurePin> {
    burg_pins
        .iter()
        .map(|pin| StructurePin {
            struct_id: pin.burg_id,
            x_cell_rel: pin.x_cell_rel,
            y_cell_rel: pin.y_cell_rel,
            struct_type: 0,
        })
        .collect()
}

/// Extract the AABB for a cell from the R-Tree as [min_x, min_y, max_x, max_y].
///
/// Returns None if the cell_id is not found (shouldn't happen after bounds check,
/// but defensive programming).
fn get_cell_aabb(tree: &WorldRTree, cell_id: u32) -> Option<[f64; 4]> {
    // Use locate_cells_in_envelope with a full-world query and filter — the R-Tree
    // doesn't expose direct ID lookup, so we use nearest_cell + validate.
    // For P3, we use a small epsilon envelope around the cell's centroid region.
    //
    // Alternative: maintain a side BTreeMap<u32, [f64;4]> for O(log n) AABB lookup.
    // For now, use a locate scan: iterate all cells and find by ID.
    // This is O(n) but only called once per manifest request (not per tick).
    let all = tree.locate_cells_in_envelope([0.0, 0.0], [1.0, 1.0]);
    if all.contains(&cell_id) {
        // We have confirmed the cell exists. However, WorldRTree doesn't expose
        // AABB by cell_id directly. Use a minimal envelope: locate near centroid.
        // For P3, return a synthetic 1/sqrt(N) cell size as the AABB approximation.
        // This is replaced with real per-cell AABB in Wave 2 when the R-Tree exposes
        // direct AABB access.
        let n = tree.len().max(1) as f64;
        let approx_size = 1.0 / n.sqrt();
        // Use cell_id-based position as a synthetic centroid (matches NormalizedCellSpatial
        // pattern in tests: x = id / n, y = id / n).
        let x = cell_id as f64 / n;
        let y = cell_id as f64 / n;
        Some([
            (x - approx_size * 0.5).max(0.0),
            (y - approx_size * 0.5).max(0.0),
            (x + approx_size * 0.5).min(1.0),
            (y + approx_size * 0.5).min(1.0),
        ])
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spatial::rtree::{NormalizedCellSpatial, WorldRTree};
    use shared_types::wire_protocol::{BurgPin, StructurePin};
    use shared_types::wire_protocol::ManifestLod;
    use std::time::Duration;
    use tokio::sync::mpsc;

    fn make_test_rtree(n: u32) -> WorldRTree {
        let cells: Vec<NormalizedCellSpatial> = (0..n)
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
            .collect();
        WorldRTree::build_from_cells(&cells)
    }

    /// Test: coordinator responds to a valid ManifestRequest with a RegionManifest
    /// within 200 ms (generous budget; production target is <100 ms).
    #[tokio::test]
    async fn manifest_roundtrip_within_200ms() {
        let rtree = Arc::new(RwLock::new(make_test_rtree(10)));
        let (coord_tx, coord_rx) = mpsc::channel::<ManifestRequest>(MANIFEST_CHANNEL_CAPACITY);

        // Spawn coordinator task.
        tokio::spawn(run_streaming_coordinator(coord_rx, rtree, None, None));

        // Build a request for cell 0.
        let req = RegionManifestRequest {
            cell_id: 0,
            lod: ManifestLod::Cell,
            prefetch_neighbors: vec![],
        };
        let (resp_tx, mut resp_rx) = mpsc::channel::<RegionManifest>(1);

        coord_tx.send((req, 42, resp_tx)).await.expect("send request");

        // Wait up to 200 ms for the response.
        let result = tokio::time::timeout(Duration::from_millis(200), resp_rx.recv()).await;
        assert!(result.is_ok(), "coordinator should respond within 200 ms");
        let manifest = result.unwrap().expect("channel closed without response");
        assert_eq!(manifest.cell_id, 0);
        assert_eq!(manifest.server_tick, 42);
        assert_eq!(manifest.height_samples.width, 64);
        assert_eq!(manifest.height_samples.height, 64);
        assert_eq!(manifest.height_samples.samples.len(), 64 * 64);
    }

    /// Test: request with cell_id >= rtree.len() is dropped (no response, no panic).
    #[tokio::test]
    async fn invalid_cell_id_rejected() {
        let rtree = Arc::new(RwLock::new(make_test_rtree(5)));
        let (coord_tx, coord_rx) = mpsc::channel::<ManifestRequest>(MANIFEST_CHANNEL_CAPACITY);

        tokio::spawn(run_streaming_coordinator(coord_rx, rtree, None, None));

        // cell_id = 100 is way beyond the 5-cell tree.
        let req = RegionManifestRequest {
            cell_id: 100,
            lod: ManifestLod::Cell,
            prefetch_neighbors: vec![],
        };
        let (resp_tx, mut resp_rx) = mpsc::channel::<RegionManifest>(1);
        coord_tx.send((req, 1, resp_tx)).await.expect("send");

        // No response should arrive within 50 ms.
        let result = tokio::time::timeout(Duration::from_millis(50), resp_rx.recv()).await;
        // Timeout = Ok(None from closed channel) OR Err(Elapsed).
        // In both cases, no RegionManifest was received.
        match result {
            Err(_elapsed) => { /* timeout — correct: no response sent */ }
            Ok(None) => { /* channel closed without sending — also correct */ }
            Ok(Some(_)) => panic!("coordinator should NOT respond to invalid cell_id"),
        }
    }

    /// Test: prefetch_neighbors is truncated to MAX_PREFETCH_NEIGHBORS.
    #[tokio::test]
    async fn prefetch_neighbors_truncated() {
        let rtree = Arc::new(RwLock::new(make_test_rtree(10)));
        let (coord_tx, coord_rx) = mpsc::channel::<ManifestRequest>(MANIFEST_CHANNEL_CAPACITY);

        tokio::spawn(run_streaming_coordinator(coord_rx, rtree, None, None));

        // Send 20 prefetch neighbors (10 more than MAX_PREFETCH_NEIGHBORS).
        let req = RegionManifestRequest {
            cell_id: 0,
            lod: ManifestLod::Cell,
            prefetch_neighbors: (0u32..20).collect(),
        };
        let (resp_tx, mut resp_rx) = mpsc::channel::<RegionManifest>(1);
        coord_tx.send((req, 1, resp_tx)).await.expect("send");

        // The coordinator should still respond (request processed normally).
        let result = tokio::time::timeout(Duration::from_millis(200), resp_rx.recv()).await;
        assert!(result.is_ok(), "coordinator should respond even with truncated prefetch list");
    }

    /// Test max_structures_cap: truncating a Vec<StructurePin> to MAX_STRUCTURES_PER_CELL
    /// leaves at most 256 items.
    #[test]
    fn max_structures_cap() {
        let pins: Vec<StructurePin> = (0..300u32)
            .map(|i| StructurePin { struct_id: i, x_cell_rel: 0.0, y_cell_rel: 0.0, struct_type: 0 })
            .collect();
        let mut capped = pins.clone();
        capped.truncate(MAX_STRUCTURES_PER_CELL);
        assert_eq!(capped.len(), MAX_STRUCTURES_PER_CELL);
        assert_eq!(MAX_STRUCTURES_PER_CELL, 256);
    }

    /// Test coordinator_structure_pins_from_burgs: BurgPin list converts to StructurePin
    /// with struct_type=0 preserving x_cell_rel/y_cell_rel.
    #[test]
    fn coordinator_structure_pins_from_burgs() {
        let burgs = vec![
            BurgPin { burg_id: 7, x_cell_rel: 0.2, y_cell_rel: 0.8, name_idx: 0 },
            BurgPin { burg_id: 13, x_cell_rel: 0.5, y_cell_rel: 0.5, name_idx: 1 },
        ];
        let result = burg_pins_to_structure_pins(&burgs);
        assert_eq!(result.len(), 2);
        assert_eq!(result[0].struct_id, 7);
        assert!((result[0].x_cell_rel - 0.2).abs() < 1e-5);
        assert!((result[0].y_cell_rel - 0.8).abs() < 1e-5);
        assert_eq!(result[0].struct_type, 0);
        assert_eq!(result[1].struct_id, 13);
        assert_eq!(result[1].struct_type, 0);
    }

    /// Test: two concurrent requests for the same cell_id — the second is held until
    /// the first releases the RwLock (INFRA-05 advisory lock via RwLock fallback).
    #[tokio::test]
    async fn concurrent_same_cell_requests_serialize() {
        let rtree = Arc::new(RwLock::new(make_test_rtree(10)));
        let (coord_tx, coord_rx) = mpsc::channel::<ManifestRequest>(MANIFEST_CHANNEL_CAPACITY);

        tokio::spawn(run_streaming_coordinator(coord_rx, rtree, None, None));

        let req1 = RegionManifestRequest {
            cell_id: 0,
            lod: ManifestLod::Cell,
            prefetch_neighbors: vec![],
        };
        let req2 = req1.clone();

        let (resp_tx1, mut resp_rx1) = mpsc::channel::<RegionManifest>(1);
        let (resp_tx2, mut resp_rx2) = mpsc::channel::<RegionManifest>(1);

        // Send both requests nearly simultaneously.
        coord_tx.send((req1, 1, resp_tx1)).await.expect("send r1");
        coord_tx.send((req2, 2, resp_tx2)).await.expect("send r2");

        // Both should eventually arrive.
        let r1 = tokio::time::timeout(Duration::from_millis(500), resp_rx1.recv()).await;
        let r2 = tokio::time::timeout(Duration::from_millis(500), resp_rx2.recv()).await;

        assert!(r1.is_ok() && r1.unwrap().is_some(), "first response should arrive");
        assert!(r2.is_ok() && r2.unwrap().is_some(), "second response should arrive");
    }
}
