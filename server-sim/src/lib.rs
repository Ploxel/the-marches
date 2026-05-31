//! The Marches simulation server crate.
//!
//! # Determinism Discipline (D-07)
//!
//! Float arithmetic is banned at compile time on this crate. All numerical computation
//! on hot simulation paths must use `fixed`-point types. Client-side rendering floats
//! live in the Godot client (P2+).
//!
//! # Lint policy
//!
//! - `deny(clippy::float_arithmetic)` — compile-time float ban on this crate (D-07)
//! - `deny(unsafe_code)` — no unsafe allowed in simulation code

#![deny(clippy::float_arithmetic)]
#![deny(unsafe_code)]

pub mod ecs_components;
pub mod import;
pub mod spatial;
pub mod sim;
pub mod names;
pub mod observability;
pub mod persistence;
pub mod net;
pub mod streaming;
pub mod character;
