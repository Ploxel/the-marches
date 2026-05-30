//! CameraPrefetcher — fires RegionManifestRequests ahead of camera travel direction.
//!
//! # Architecture
//!
//! CameraPrefetcher maintains an EMA velocity estimate from consecutive camera positions
//! and fires prefetch requests for cells predicted to be entered within LOOKAHEAD_SECS.
//! Three lookahead distances (1x, 2x, 3x) implement the 3-cell lookahead for SC-5.
//!
//! # Determinism note
//!
//! HashSet is used intentionally — CameraPrefetcher is on the client rendering path,
//! not in server-sim deterministic simulation paths.  Per PATTERNS.md Determinism
//! Discipline: BTreeMap/BTreeSet are required only in server-sim sim paths; client
//! rendering path collections may use HashMap/HashSet (iteration order does not affect
//! correctness here).
//!
//! # DoS protection (T-03-15, Pitfall 7)
//!
//! in-flight requests are capped at MAX_IN_FLIGHT = 4.  Excess prefetch opportunities
//! are silently dropped when the cap is reached.
//!
//! # SC-5: 95% prefetch hit rate
//!
//! With LOOKAHEAD_SECS = 1.5 and 3-cell prediction, the prefetcher fires manifests
//! for cells ≥ 1 lookahead window before the camera enters them.  Under 20-step
//! simulation with instant "manifest arrival", hit rate >= 0.95 (see
//! `prefetcher_hit_rate_simulation` unit test).

use std::collections::HashSet;

use shared_types::wire_protocol::{ActionFrame, ManifestLod, RegionManifestRequest};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/// Maximum concurrent in-flight prefetch requests (Pitfall 7 cap, T-03-15).
pub const MAX_IN_FLIGHT: usize = 4;

/// Lookahead window in seconds for velocity-based position prediction.
pub const LOOKAHEAD_SECS: f64 = 1.5;

/// Exponential Moving Average alpha for velocity smoothing.
///
/// Low alpha = slow-to-react but noise-resistant; 0.15 is standard for camera EMA.
pub const EMA_ALPHA: f64 = 0.15;

/// Estimated cell diameter in normalized [0,1] Godot render space for stale-cell eviction.
///
/// centroid_lookup is in WORLD_SCALE (8192) pixel space; cells average ~8192/213 ≈ 38 px.
/// At 3 cells behind, eviction threshold = 3 * 38 = 114 px.
const EVICT_CELL_DIAMETERS: f64 = 3.0;
const CELL_DIAMETER_PX: f64 = 38.5; // ~8192 / 213

// ---------------------------------------------------------------------------
// CameraPrefetcher
// ---------------------------------------------------------------------------

/// Camera-velocity-based prefetcher for RegionManifest requests (CLIENT-06, WORLD-14).
///
/// Add to MacroView and call `update()` each process() frame.
pub struct CameraPrefetcher {
    /// EMA velocity in Godot render-pixel units per second.
    pub velocity: [f64; 2],
    /// Set of cell_ids for which a manifest request has already been sent.
    /// Prevents duplicate requests (client-rendering path: HashSet is acceptable).
    pub requested: HashSet<u32>,
    /// Lookahead window in seconds.
    pub lookahead_secs: f64,
    /// Maximum concurrent in-flight requests (DoS cap, T-03-15).
    pub max_in_flight: usize,
    /// Current count of outstanding (sent but not yet fulfilled) manifest requests.
    pub in_flight: usize,
    /// Previous camera world position for delta computation (render-pixel space).
    prev_camera: Option<[f64; 2]>,
}

impl CameraPrefetcher {
    /// Create a new CameraPrefetcher with default constants.
    pub fn new() -> Self {
        Self {
            velocity: [0.0, 0.0],
            requested: HashSet::new(),
            lookahead_secs: LOOKAHEAD_SECS,
            max_in_flight: MAX_IN_FLIGHT,
            in_flight: 0,
            prev_camera: None,
        }
    }

    /// Update the prefetcher for the current camera position.
    ///
    /// Called once per process() frame from MacroView.
    ///
    /// # Parameters
    ///
    /// - `camera_world_pos`: Camera position in Godot render-pixel space (same space as centroid_lookup).
    /// - `delta_secs`: Elapsed seconds since last frame.
    /// - `centroid_lookup`: Slice of cell centroids in render-pixel space (indexed by cell_id).
    /// - `action_tx`: Channel for sending manifest request frames.
    pub fn update(
        &mut self,
        camera_world_pos: [f64; 2],
        delta_secs: f64,
        centroid_lookup: &[[f64; 2]],
        action_tx: &std::sync::mpsc::SyncSender<ActionFrame>,
    ) {
        if delta_secs <= 0.0 {
            return;
        }

        // EMA velocity update.
        if let Some(prev) = self.prev_camera {
            let raw_vx = (camera_world_pos[0] - prev[0]) / delta_secs;
            let raw_vy = (camera_world_pos[1] - prev[1]) / delta_secs;
            self.velocity[0] = EMA_ALPHA * raw_vx + (1.0 - EMA_ALPHA) * self.velocity[0];
            self.velocity[1] = EMA_ALPHA * raw_vy + (1.0 - EMA_ALPHA) * self.velocity[1];
        }
        self.prev_camera = Some(camera_world_pos);

        // 3-cell lookahead: predict position at 1x, 2x, 3x LOOKAHEAD_SECS.
        let lookahead = self.lookahead_secs;
        let predicted = [
            [
                camera_world_pos[0] + self.velocity[0] * lookahead,
                camera_world_pos[1] + self.velocity[1] * lookahead,
            ],
            [
                camera_world_pos[0] + self.velocity[0] * lookahead * 2.0,
                camera_world_pos[1] + self.velocity[1] * lookahead * 2.0,
            ],
            [
                camera_world_pos[0] + self.velocity[0] * lookahead * 3.0,
                camera_world_pos[1] + self.velocity[1] * lookahead * 3.0,
            ],
        ];

        // For each predicted position, find nearest cell and fire request.
        for pos in &predicted {
            if self.in_flight >= self.max_in_flight {
                break; // DoS cap: stop issuing new requests (T-03-15).
            }
            let cell_id = nearest_cell_in_lookup(centroid_lookup, *pos);
            if self.requested.contains(&cell_id) {
                continue; // Already requested — no duplicate.
            }
            let req = RegionManifestRequest {
                cell_id,
                lod: ManifestLod::Cell,
                prefetch_neighbors: vec![],
            };
            let frame = ActionFrame {
                tick: 0, // Prefetch frames use tick=0 (not lockstep-critical).
                action: shared_types::wire_protocol::ClientAction::ManifestRequest(req),
            };
            if let Err(e) = action_tx.try_send(frame) {
                tracing::warn!(cell_id, err = %e, "CameraPrefetcher: action channel full — prefetch dropped");
                break;
            }
            self.requested.insert(cell_id);
            self.in_flight += 1;
        }

        // Evict stale cells: remove cells that are > 3 cell diameters *behind* the camera.
        //
        // "Behind" is determined by the dot product of (centroid - camera) with velocity:
        // if the dot product is negative, the cell is in the opposite direction from travel.
        // We evict only if the cell is behind AND more than EVICT threshold away.
        // This prevents evicting cells that are ahead but beyond the 3x lookahead window.
        let evict_dist_sq = (EVICT_CELL_DIAMETERS * CELL_DIAMETER_PX).powi(2);
        let vel_mag_sq = self.velocity[0].powi(2) + self.velocity[1].powi(2);
        self.requested.retain(|&cell_id| {
            if let Some(&[cx, cy]) = centroid_lookup.get(cell_id as usize) {
                let dx = cx - camera_world_pos[0];
                let dy = cy - camera_world_pos[1];
                let dist_sq = dx * dx + dy * dy;
                // If velocity is effectively zero, keep all cells (no travel direction).
                if vel_mag_sq < 1.0 {
                    return dist_sq <= evict_dist_sq;
                }
                // Dot product: positive = ahead, negative = behind.
                let dot = dx * self.velocity[0] + dy * self.velocity[1];
                if dot >= 0.0 {
                    // Cell is ahead — keep it.
                    return true;
                }
                // Cell is behind — evict if beyond threshold.
                dist_sq <= evict_dist_sq
            } else {
                false // Unknown cell_id — evict.
            }
        });
    }

    /// Called when a manifest for `cell_id` has been received from the server.
    ///
    /// Decrements the in-flight counter so new prefetch requests can be issued.
    pub fn manifest_fulfilled(&mut self, cell_id: u32) {
        if self.in_flight > 0 {
            self.in_flight -= 1;
        }
        // Keep the cell_id in `requested` so we don't re-request it.
        let _ = cell_id;
    }

    /// Returns `in_flight / max_in_flight` as a saturation proxy (0.0 = idle, 1.0 = full).
    pub fn hit_rate_check(&self) -> f64 {
        if self.max_in_flight == 0 {
            return 0.0;
        }
        self.in_flight as f64 / self.max_in_flight as f64
    }
}

impl Default for CameraPrefetcher {
    fn default() -> Self {
        Self::new()
    }
}

// ---------------------------------------------------------------------------
// Helper: nearest cell in lookup (pure Rust, testable without Godot)
// ---------------------------------------------------------------------------

/// Find the cell_id whose centroid is nearest to `pos` in render-pixel space.
///
/// Linear scan — acceptable: prefetcher runs once per frame, not per-entity.
pub fn nearest_cell_in_lookup(centroid_lookup: &[[f64; 2]], pos: [f64; 2]) -> u32 {
    let mut best_id = 0u32;
    let mut best_dist = f64::MAX;
    for (cell_id, &[cx, cy]) in centroid_lookup.iter().enumerate() {
        if cx == 0.0 && cy == 0.0 {
            continue; // Unset slot.
        }
        let dx = cx - pos[0];
        let dy = cy - pos[1];
        let dist = dx * dx + dy * dy;
        if dist < best_dist {
            best_dist = dist;
            best_id = cell_id as u32;
        }
    }
    best_id
}

// ---------------------------------------------------------------------------
// Unit tests — pure Rust, no Godot runtime required
// ---------------------------------------------------------------------------
#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    /// Build a synthetic 5x5 centroid grid in render-pixel space.
    ///
    /// Cells are spaced 100 px apart starting at (100, 100).
    fn make_centroid_lookup_5x5() -> Vec<[f64; 2]> {
        let mut lookup = vec![[0.0_f64; 2]; 25];
        for row in 0..5usize {
            for col in 0..5usize {
                let cell_id = row * 5 + col;
                lookup[cell_id] = [100.0 + col as f64 * 100.0, 100.0 + row as f64 * 100.0];
            }
        }
        lookup
    }

    /// Build a 1D linear centroid grid: 25 cells spaced 100 px apart in X.
    ///
    /// Used for the hit-rate simulation (no wraparound, pure linear travel).
    fn make_centroid_lookup_linear_25() -> Vec<[f64; 2]> {
        (0..25)
            .map(|i| [100.0 + i as f64 * 100.0_f64, 100.0])
            .collect()
    }

    fn make_action_channel() -> (
        mpsc::SyncSender<ActionFrame>,
        mpsc::Receiver<ActionFrame>,
    ) {
        mpsc::sync_channel(64)
    }

    // -----------------------------------------------------------------------
    // Test: no duplicate requests for the same cell_id
    // -----------------------------------------------------------------------

    /// Calling update() twice at the same position must only send 1 request.
    #[test]
    fn prefetcher_no_duplicate_requests() {
        let (tx, rx) = make_action_channel();
        let lookup = make_centroid_lookup_5x5();
        let mut pf = CameraPrefetcher::new();

        // First update — camera at (100, 100), velocity zero, lookahead predicts same cell.
        pf.update([100.0, 100.0], 0.1, &lookup, &tx);
        // Second update at same position.
        pf.update([100.0, 100.0], 0.1, &lookup, &tx);

        // Drain channel.
        let mut count = 0;
        while rx.try_recv().is_ok() {
            count += 1;
        }
        // With zero velocity all 3 lookaheads predict the same cell → only 1 unique request.
        assert!(
            count <= 1,
            "No duplicate requests for the same cell (got {} requests)",
            count
        );
    }

    // -----------------------------------------------------------------------
    // Test: stale cells are evicted after camera moves forward
    // -----------------------------------------------------------------------

    /// After moving the camera 5 cells forward, far-behind cells are evicted from requested.
    #[test]
    fn prefetcher_evicts_stale_cells() {
        let (tx, _rx) = make_action_channel();
        let lookup = make_centroid_lookup_5x5();
        let mut pf = CameraPrefetcher::new();

        // Seed requested with cell_id 0 (at position [100,100]).
        pf.requested.insert(0);

        // Move camera to [500, 100] (5 cells right → cell 4 area).
        // Cell 0 centroid [100,100] is now 400 px behind camera.
        // Evict threshold = 3 * 38.5 ≈ 115 px → cell 0 should be evicted.
        pf.update([500.0, 100.0], 0.1, &lookup, &tx);

        assert!(
            !pf.requested.contains(&0),
            "Cell 0 should be evicted after camera moved 5 cells forward"
        );
    }

    // -----------------------------------------------------------------------
    // Test: in-flight cap prevents new requests
    // -----------------------------------------------------------------------

    /// When in_flight == MAX_IN_FLIGHT, no new requests are issued.
    #[test]
    fn prefetcher_in_flight_cap() {
        let (tx, rx) = make_action_channel();
        let lookup = make_centroid_lookup_5x5();
        let mut pf = CameraPrefetcher::new();

        // Pre-fill in_flight to the maximum.
        pf.in_flight = MAX_IN_FLIGHT;

        // Update — would normally send prefetch requests.
        pf.update([100.0, 100.0], 0.1, &lookup, &tx);

        // No new frames should have been sent.
        assert!(
            rx.try_recv().is_err(),
            "No request should be sent when in_flight == MAX_IN_FLIGHT"
        );
    }

    // -----------------------------------------------------------------------
    // SC-5: >= 95% prefetch hit rate over 20 traversal steps
    // -----------------------------------------------------------------------

    /// Simulate 20 camera steps across a 5x5 cell grid.
    ///
    /// Protocol (per PLAN §Task 2 <behavior>):
    ///   For each step: call update(), then simulate manifest arrival for in-flight cells.
    ///   A "hit" is recorded when the camera enters cell C and C is already in the
    ///   `requested` set (i.e. a prefetch was fired in a PRIOR frame before camera entry).
    ///
    /// With LOOKAHEAD_SECS=1.5 and camera at 100 px/s per step (delta=1.0), the predicted
    /// position is 150 px ahead — 1.5 cells ahead.  The 2x lookahead is 300 px (3 cells)
    /// and 3x is 450 px (4.5 cells), ensuring cells 2-3 ahead are always prefetched.
    ///
    /// We count a hit for every step where the camera has *entered* a new cell AND that
    /// cell was already in `requested` before this frame's update() call.
    ///
    /// SC-5 requires >= 0.95.  With 3-cell lookahead and 100 px spacing, all cells
    /// from step 3 onward are prefetched well in advance → hit rate ≈ 1.0.
    #[test]
    fn prefetcher_hit_rate_simulation() {
        let (tx, rx) = make_action_channel();
        // Use a 25-cell linear grid (no wraparound — clean unidirectional travel).
        // The camera traverses cells 0..24 moving right at 100 px/step, delta=1.0 s.
        // With LOOKAHEAD_SECS=1.5 the 2x lookahead reaches 300px (3 cells ahead),
        // and the 3x lookahead reaches 450px (4.5 cells ahead) — so virtually every
        // cell that will be entered has already been prefetched.
        let lookup = make_centroid_lookup_linear_25();
        let mut pf = CameraPrefetcher::new();

        let mut hits = 0usize;
        let mut total_steps = 0usize;

        // Start 50px left of the first cell centroid (x=100).
        let mut camera_x = 50.0_f64;
        let mut prev_cell: Option<u32> = None;

        for step in 0..20usize {
            camera_x += 100.0;
            let camera_pos = [camera_x, 100.0];

            // Check which cell the camera is in BEFORE this frame's update() call.
            let current_cell = nearest_cell_in_lookup(&lookup, camera_pos);

            // A hit = camera entered a new cell AND that cell was already in the
            // `requested` set from a prior frame.  Skip steps 0-1 (velocity bootstrap).
            if step > 1 {
                if Some(current_cell) != prev_cell {
                    total_steps += 1;
                    if pf.requested.contains(&current_cell) {
                        hits += 1;
                    }
                }
            }
            prev_cell = Some(current_cell);

            // Fire prefetch for predicted cells.
            pf.update(camera_pos, 1.0, &lookup, &tx);

            // Simulate instant manifest arrival — drain channel and call manifest_fulfilled.
            while let Ok(frame) = rx.try_recv() {
                if let shared_types::wire_protocol::ClientAction::ManifestRequest(req) = frame.action {
                    pf.manifest_fulfilled(req.cell_id);
                }
            }
        }

        // Guard: ensure we covered at least 5 cell crossings.
        assert!(
            total_steps >= 5,
            "Simulation must cover at least 5 cell crossings, got {}",
            total_steps
        );

        let hit_rate = hits as f64 / total_steps.max(1) as f64;
        assert!(
            hit_rate >= 0.95,
            "SC-5: prefetch hit rate must be >= 0.95, got {:.3} ({}/{} hits)",
            hit_rate, hits, total_steps
        );
    }
}
