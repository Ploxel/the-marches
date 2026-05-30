// SVG PARSING IS INTENTIONALLY OMITTED — server never parses SVG (D-04). The Eryndor *.svg export is client-only for parchment-style border rendering in Godot (P2+).
// WORLD-06: SVG ingestion intentionally skipped server-side per D-04

//! Azgaar import pipeline — three-layer parsers for the Eryndor world files.
//!
//! # Architecture
//!
//! The import pipeline is split into three concerns:
//! - `azgaar_json`: Full JSON parser (burgs, factions, cultures, rivers, routes, military)
//! - `geojson`: GeoJSON parsers for Voronoi cell polygons and river linestrings
//! - `heightmap`: PNG heightmap decoder and terrain classification
//! - `seeder`: ECS entity instantiation from parsed data
//!
//! # D-04 Compliance
//!
//! The Eryndor `*.svg` export file is intentionally NOT parsed on the server. SVG contains
//! parchment-style faction border art — purely a client rendering concern. The server derives
//! faction borders from ECS cell ownership relationships only.

pub mod azgaar_json;
pub mod cellinfo_export;
pub mod cells_export;
pub mod geojson;
pub mod heightmap;
pub mod rivers_export;
pub mod seeder;
