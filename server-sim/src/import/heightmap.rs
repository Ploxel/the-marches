//! Heightmap PNG decoder and terrain classification.
//!
//! # Overview
//!
//! The Azgaar heightmap PNG is a 15360x7656 grayscale image (4x upscaled from the base
//! 3840x2160 export resolution) where pixel luma values (0–255) represent terrain elevation
//! (0–100 in Azgaar's height scale, where 20 = sea level).
//!
//! # WORLD-04 note
//!
//! Biome classification uses `pack.cells[].biome` from the Azgaar JSON (see azgaar_json.rs),
//! NOT the PNG. The PNG provides terrain elevation only — used for impassable mountain detection
//! (h > 70) and elevation mesh generation (deferred to P3 Micro view).

use anyhow::Context as _;
use std::path::Path;

/// Terrain classification derived from Azgaar height values.
///
/// Ocean: h < 20 (below sea level)
/// Land:  20 <= h <= 70 (habitable)
/// Mountain: h > 70 (impassable terrain)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TerrainClass {
    Ocean,
    Land,
    Mountain,
}

/// Decoded heightmap grid — one byte per pixel (0–255 luma value).
///
/// The Eryndor heightmap is 15360x7656 pixels (4x upscaled from the 3840x2160 Azgaar base).
/// Call `height_at_pixel(x, y)` to get the Azgaar-scale height (0–100)
/// for a specific pixel coordinate.
pub struct HeightmapGrid {
    pub width: u32,
    pub height: u32,
    /// Flat Vec of luma values, row-major (pixel at (x,y) = pixels[y * width + x]).
    pixels: Vec<u8>,
}

impl HeightmapGrid {
    /// Load and decode a grayscale heightmap PNG.
    ///
    /// # Errors
    ///
    /// Returns an error if:
    /// - The file cannot be read
    /// - The image cannot be decoded
    /// - Dimensions are not 15360x7656 (T-03-03: dimension assertion for Eryndor 4x export)
    pub fn load(path: &Path) -> anyhow::Result<Self> {
        let img = image::open(path)
            .with_context(|| format!("Failed to open heightmap PNG at {:?}", path))?
            .into_luma8();

        let (w, h) = img.dimensions();

        // T-03-03: reject altered or swapped PNG files with wrong dimensions.
        // The Eryndor heightmap export is 15360x7656 (4x upscaled from the 3840x2160 base).
        if w != 15360 || h != 7656 {
            anyhow::bail!(
                "Heightmap dimensions mismatch: expected 15360x7656, got {}x{}",
                w,
                h
            );
        }

        let pixels = img.into_raw();

        Ok(Self {
            width: w,
            height: h,
            pixels,
        })
    }

    /// Return the Azgaar-scale height (0–100) for a pixel at (x, y).
    ///
    /// Maps luma value 0–255 to height scale 0–100:
    /// `height = (luma * 100) / 255`
    ///
    /// Pixel (0, 0) is top-left. Out-of-bounds access is clamped to edges.
    pub fn height_at_pixel(&self, x: u32, y: u32) -> u8 {
        let x = x.min(self.width - 1);
        let y = y.min(self.height - 1);
        let luma = self.pixels[(y * self.width + x) as usize] as u32;
        // Map 0-255 luma to 0-100 height scale (Azgaar convention).
        (luma * 100 / 255) as u8
    }
}

/// Classify a terrain height value into Ocean / Land / Mountain.
///
/// - Ocean:    h < 20  (below sea level; 20 = sea level in Azgaar)
/// - Land:     20 <= h <= 70 (habitable terrain)
/// - Mountain: h > 70  (impassable; >70 is the threshold per RESEARCH.md)
pub fn classify_cell_height(h: u8) -> TerrainClass {
    if h < 20 {
        TerrainClass::Ocean
    } else if h <= 70 {
        TerrainClass::Land
    } else {
        TerrainClass::Mountain
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn heightmap_path() -> std::path::PathBuf {
        // Use the 58MB file (the heightmap export, identified by largest size and 22-40 timestamp).
        std::path::Path::new("Mapa/Eryndor 2026-05-27-22-40.png").to_path_buf()
    }

    /// Test 5: HeightmapGrid::load() decodes the PNG and returns width=15360, height=7656.
    /// (Eryndor export is 4x upscaled from the 3840x2160 base resolution.)
    #[test]
    fn test_heightmap_dimensions() {
        let path = heightmap_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let grid = HeightmapGrid::load(&path).expect("load should succeed");
        assert_eq!(grid.width, 15360, "Width should be 15360");
        assert_eq!(grid.height, 7656, "Height should be 7656");
    }

    /// Test 6: HeightmapGrid::height_at_pixel(0, 0) returns a u8 value without panic.
    #[test]
    fn test_heightmap_pixel_access() {
        let path = heightmap_path();
        if !path.exists() {
            eprintln!("Skipping test: {:?} not found", path);
            return;
        }
        let grid = HeightmapGrid::load(&path).expect("load should succeed");
        let h = grid.height_at_pixel(0, 0);
        // Just verify it's a valid u8 value (no panic).
        assert!(h <= 100, "height_at_pixel should return value in [0,100], got {}", h);
    }

    /// Test 7: classify_cell_height terrain classification boundaries.
    #[test]
    fn test_terrain_classification() {
        assert_eq!(
            classify_cell_height(10),
            TerrainClass::Ocean,
            "h=10 should be Ocean"
        );
        assert_eq!(
            classify_cell_height(19),
            TerrainClass::Ocean,
            "h=19 should be Ocean (just below sea level)"
        );
        assert_eq!(
            classify_cell_height(20),
            TerrainClass::Land,
            "h=20 should be Land (sea level)"
        );
        assert_eq!(
            classify_cell_height(50),
            TerrainClass::Land,
            "h=50 should be Land"
        );
        assert_eq!(
            classify_cell_height(70),
            TerrainClass::Land,
            "h=70 should be Land (boundary)"
        );
        assert_eq!(
            classify_cell_height(80),
            TerrainClass::Mountain,
            "h=80 should be Mountain"
        );
        assert_eq!(
            classify_cell_height(100),
            TerrainClass::Mountain,
            "h=100 should be Mountain"
        );
    }
}
