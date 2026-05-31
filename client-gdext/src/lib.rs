//! The Marches Godot extension — gdext Rust cdylib entry point.
//!
//! This crate compiles as a `cdylib` and is loaded by Godot via the
//! `client/godot-project/marches.gdextension` manifest.
//!
//! # Float arithmetic policy
//!
//! Unlike `server-sim`, this crate allows f32/f64. Godot screen coordinates,
//! camera transforms, and mesh vertex positions legitimately require floats.
//! Only the `shared-types` wire protocol types (imported from `shared_types::wire_protocol`)
//! must remain float-free.
//!
//! # Safety policy
//!
//! The `#[gdextension]` macro requires `unsafe impl ExtensionLibrary`, which is an
//! unavoidable gdext API contract. The unsafe_code lint is allowed in the `entry`
//! module that contains this single required unsafe block, while all other modules
//! remain under the deny.

pub mod net_client;
pub mod macro_view;
pub mod floating_origin;
pub mod micro_view;
pub mod prefetcher;
pub mod character_creation;

/// gdext entry point module.
///
/// Isolates the single required `unsafe impl ExtensionLibrary` from the rest of
/// the codebase. All other modules in this crate use safe Rust only.
#[allow(unsafe_code)]
mod entry {
    use godot::prelude::*;

    struct MarchesExtension;

    #[gdextension]
    unsafe impl ExtensionLibrary for MarchesExtension {}
}
