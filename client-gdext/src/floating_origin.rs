//! Client-side floating-origin rebase for f32 precision at 13,000 km world scale (WORLD-13).
//!
//! # Purpose
//!
//! At 13,000 km from the world origin, IEEE 754 f32 has approximately 1 meter precision
//! (1 ULP ≈ 1m at that scale). A unit moving 1m would jitter because consecutive f32 values
//! at that scale are >1m apart. By keeping the render origin near the camera, all render-space
//! values are small (< a few km), where f32 has sub-millimeter precision.
//!
//! # SERVER-ONLY INVARIANT
//!
//! This module must NEVER be imported in server-sim. The server always uses normalized
//! [0,1] world space or fixed-point integer space for determinism.
//! See RESEARCH.md Pitfall 2: applying floating origin server-side breaks determinism.
//!
//! # Rebase Threshold
//!
//! f32 epsilon at 1 km distance from origin ≈ 0.12 mm. Safe working radius for sub-mm
//! precision: ~500 m from origin. Rebase is triggered at 250 m (half the safe radius).
//!
//! # Usage
//!
//! ```rust,ignore
//! let mut fo = FloatingOrigin::new([13_000_000.0, 0.0]);
//! // Each frame:
//! let render_pos = fo.to_render([entity_world_x, entity_world_y]);
//! // After camera moves far enough:
//! if fo.needs_rebase(camera_world_pos) {
//!     fo.rebase_to(camera_world_pos);
//!     // Re-compute all entity render positions with updated origin
//! }
//! ```

/// Client-side floating-origin for f32 precision at 13,000 km world scale (WORLD-13).
///
/// Owned by MicroView. Not a GodotClass — plain Rust struct.
pub struct FloatingOrigin {
    /// World-space render origin in f64 (camera center in meters at 1:1 scale).
    pub origin: [f64; 2],
    /// Rebase threshold in world units (meters at 1:1 scale). Default: 250.0 m.
    pub rebase_threshold: f64,
}

impl FloatingOrigin {
    /// Create a new FloatingOrigin anchored at the given world-space position.
    ///
    /// Uses the standard 250 m rebase threshold (sub-mm f32 precision guarantee).
    pub fn new(initial_origin: [f64; 2]) -> Self {
        FloatingOrigin {
            origin: initial_origin,
            rebase_threshold: 250.0,
        }
    }

    /// Convert a world-space f64 position to f32 render-space offset from origin.
    ///
    /// Call this for every entity position before submitting to Godot transforms.
    /// With origin rebased near the camera, the resulting f32 values are small and
    /// have sub-millimeter precision even at 13,000 km from the world origin.
    pub fn to_render(&self, world_pos: [f64; 2]) -> [f32; 2] {
        [
            (world_pos[0] - self.origin[0]) as f32,
            (world_pos[1] - self.origin[1]) as f32,
        ]
    }

    /// Check if a rebase is needed given the current camera world position.
    ///
    /// Returns `true` if the camera has moved more than `rebase_threshold` meters
    /// from the current origin. When true, call `rebase_to(camera_world_pos)` and
    /// recompute all entity render positions.
    pub fn needs_rebase(&self, camera_world_pos: [f64; 2]) -> bool {
        let dx = camera_world_pos[0] - self.origin[0];
        let dy = camera_world_pos[1] - self.origin[1];
        (dx * dx + dy * dy).sqrt() > self.rebase_threshold
    }

    /// Shift the render origin to a new world-space position.
    ///
    /// After rebasing, all entity render positions must be recomputed by calling
    /// `to_render()` again. This is a one-time batch update on the frame the
    /// rebase occurs.
    pub fn rebase_to(&mut self, new_origin: [f64; 2]) {
        self.origin = new_origin;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Demonstrates sub-meter f32 precision at 13,000 km from the world origin.
    ///
    /// Without floating origin, to_render at 13,000,000.0 m would have ~1 m precision
    /// (ULP at that scale is ~1 m). With a rebased origin, the render offset is small
    /// and has sub-millimeter precision.
    #[test]
    fn floating_origin_precision_at_13000km() {
        // Origin at world coordinate zero — 13,000 km is the world extent.
        let fo = FloatingOrigin::new([0.0, 0.0]);
        // Position at exactly 13,000 km east (same as origin distance from world zero).
        let world_pos = [13_000_000.0_f64, 0.0];
        let render = fo.to_render(world_pos);
        // With origin at [0,0], render offset equals world position cast to f32.
        // At 13 million meters, f32 precision is ~1 m — this is the UNREBASED case.
        assert_eq!(render[0], 13_000_000.0_f32);

        // Now rebase origin to the camera's world position (13,000 km east).
        let mut fo_rebased = FloatingOrigin::new([13_000_000.0, 0.0]);
        // Entity is 1 meter east of the rebased origin.
        let near_pos = [13_000_001.0_f64, 0.0];
        let render_near = fo_rebased.to_render(near_pos);
        // With origin rebased near the camera: offset = 1.0 m → f32 is exact.
        // Assert sub-meter precision: result must be within [0.5, 1.5] of the true 1.0 m offset.
        assert!(
            render_near[0] >= 0.5 && render_near[0] <= 1.5,
            "Expected render offset near 1.0 m, got {}. \
             Floating origin rebase must produce sub-meter f32 precision at 13,000 km.",
            render_near[0]
        );

        // Rebase_to also works correctly.
        fo_rebased.rebase_to([13_000_000.0, 0.0]);
        let after_rebase = fo_rebased.to_render([13_000_001.0, 0.0]);
        assert!(after_rebase[0] >= 0.5 && after_rebase[0] <= 1.5);
    }

    /// Verify needs_rebase returns false below the 250 m threshold.
    #[test]
    fn needs_rebase_below_threshold() {
        let fo = FloatingOrigin {
            origin: [0.0, 0.0],
            rebase_threshold: 250.0,
        };
        assert!(
            !fo.needs_rebase([249.9, 0.0]),
            "needs_rebase must return false when distance (249.9) is below threshold (250.0)"
        );
    }

    /// Verify needs_rebase returns true strictly above the 250 m threshold.
    #[test]
    fn needs_rebase_at_threshold() {
        let fo = FloatingOrigin {
            origin: [0.0, 0.0],
            rebase_threshold: 250.0,
        };
        assert!(
            fo.needs_rebase([251.0, 0.0]),
            "needs_rebase must return true when distance (251.0) exceeds threshold (250.0)"
        );
    }

    /// Verify rebase_to updates the origin and subsequent to_render reflects the new basis.
    #[test]
    fn rebase_to_updates_origin_correctly() {
        let mut fo = FloatingOrigin::new([0.0, 0.0]);
        fo.rebase_to([500.0, 0.0]);
        // After rebasing to [500, 0], entity at [501, 0] should render as ~[1.0, 0.0].
        let render = fo.to_render([501.0, 0.0]);
        assert!(
            (render[0] - 1.0_f32).abs() < 0.001,
            "After rebase_to([500,0]), to_render([501,0]) expected ~1.0, got {}",
            render[0]
        );
        assert!(
            render[1].abs() < 0.001,
            "Y component should be ~0.0, got {}",
            render[1]
        );
    }
}
