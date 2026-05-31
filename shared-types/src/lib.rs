//! Shared types for The Marches — used across server-sim and future client crates.
//!
//! This crate is the single source of truth for the EntityId token schema (D-09),
//! world primitives (BiomeType, TierType, RiverType), and ECS component type stubs.

#![deny(unsafe_code)]

pub mod entity_id;
pub mod world_primitives;
pub mod components;
pub mod wire_protocol;
pub mod character_creation;
