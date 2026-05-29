//! Macro view GodotClass — renders the full Eryndor Voronoi map and player tokens.
//!
//! In P3 this node will:
//! - Build an ArrayMesh from the 45,118 Eryndor Voronoi cell polygons (biome-colored fills)
//! - Overlay the SVG parchment-style faction borders via Godot's native SVG rasterization
//! - Render player tokens as GPU-instanced colored circles via MultiMeshInstance2D
//! - Support free-floating Camera2D pan (mouse drag) and zoom (scroll wheel)
//! - Show a cell hover tooltip (Azgaar name, owner faction, biome) on mouse hover
//!
//! # Visual style (D-09, D-10, D-11, D-12, D-13)
//!
//! Minimalist chit/token aesthetic. No sprites or icons in P2/P3 — colored circles only.
//! This is a deliberate anti-scope-creep guardrail.

use godot::prelude::*;

/// Macro view node — renders the full Eryndor Voronoi map at strategic scale.
///
/// TODO CLIENT-02: macro view rendering in Plan 03.
#[derive(GodotClass)]
#[class(base=Node2D)]
pub struct MacroView {
    base: Base<Node2D>,
}

#[godot_api]
impl INode2D for MacroView {
    fn init(base: Base<Node2D>) -> Self {
        todo!("CLIENT-02: macro view rendering in Plan 03")
    }

    fn ready(&mut self) {
        todo!("CLIENT-02: macro view rendering in Plan 03")
    }

    fn process(&mut self, _delta: f64) {
        todo!("CLIENT-02: macro view rendering in Plan 03")
    }
}
