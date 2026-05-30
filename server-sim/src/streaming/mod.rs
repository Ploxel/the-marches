//! Streaming subsystem — handles RegionManifest request/response pipeline (WORLD-12)
//! and INFRA-11 handover simulation.
//!
//! # Module structure
//!
//! - `coordinator` — StreamingCoordinator tokio task: receives RegionManifestRequests,
//!   acquires INFRA-05 advisory lock per cell, fires terrain bake in spawn_blocking,
//!   returns RegionManifest.
//! - `terrain_bake` — Pure sync functions: bake_height_grid + load_heightmap_optional.
//!   Called from coordinator via tokio::task::spawn_blocking (never on async thread).
//! - `manifest` — Server-side RegionManifest construction helpers (build_manifest).
//!   Wire types live in shared-types::wire_protocol.
//! - `handover` — Single-node cross-worker pub/sub simulation (INFRA-11) via
//!   tokio::sync::broadcast. CellMigrationEvent + HandoverBus + run_handover_subscriber.

pub mod coordinator;
pub mod handover;
pub mod manifest;
pub mod terrain_bake;
