//! Deterministic replay recorder stub — full implementation in Plan 04 (OPS-03).
//!
//! # Replay file format (from RESEARCH.md Pattern 8)
//!
//! ```text
//! [header: 16 bytes]
//!   magic: b"MCHREPLAY" (9 bytes)
//!   version: u8 (1)
//!   tick_rate_hz: u8 (5)
//!   reserved: 5 bytes
//! [frames: length-prefixed postcard ReplayFrame, repeated]
//! [footer: 8 bytes — final_world_hash: u64 little-endian]
//! ```
//!
//! The `world_hash()` from `server-sim/src/sim/determinism.rs` is the footer
//! verification artifact (D-18). Running the same frames through the deterministic
//! tick loop must produce the same hash on x86 and ARM64 runners (D-19).

/// Replay recorder — records a timestamped log of every received ActionFrame.
///
/// TODO OPS-03: implemented in Plan 04. The stub is here to satisfy the mod
/// declaration in `net/mod.rs` and allow the server.rs accept loop to reference it.
pub struct ReplayRecorder;
