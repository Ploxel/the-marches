//! Network subsystem — QUIC transport layer for lockstep protocol (INFRA-06).
//!
//! # Module layout
//!
//! - `server` — QUIC endpoint accept loop; spawns per-connection tasks
//! - `ingress` — Per-client ingress task (client→server); length-prefixed postcard framing
//! - `egress` — Per-client egress task (server→client); length-prefixed postcard framing
//! - `replay` — Deterministic replay recorder stub (full implementation in Plan 04)

pub mod server;
pub mod ingress;
pub mod egress;
pub mod replay;
