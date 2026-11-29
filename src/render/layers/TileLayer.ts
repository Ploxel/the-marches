// Per-tile Sprite+tint ownership recolor (01-RESEARCH.md Pattern 6, Option
// A) plus a non-hue terrain overlay (01-UI-SPEC.md's locked rule: tile tint
// is reserved exclusively for ownership color — D-10 — terrain must never
// be encoded as a hue change on the tile sprite itself).
//
// Reads ownership/terrain from the passed-in GameState snapshot only on
// every sync call — never caches/stores sim data on the DisplayObjects
// themselves (01-RESEARCH.md Architecture Patterns anti-pattern).
import { Container, Sprite, Texture } from "pixi.js";
import type { GameState, Tile, TerrainType } from "../../sim/state/GameState";
import { NEUTRAL_COLOR } from "../../data/realmColors";

// Terrain overlay per 01-UI-SPEC.md: a small corner-square child sprite at
// #15161A alpha 0.35, invisible for "plains" (baseline, no overlay), 8px for
// "forest", 14px for "hills".
const OVERLAY_COLOR = 0x15161a;
const OVERLAY_ALPHA = 0.35;
const OVERLAY_OFFSET_PX = 2;
const TILE_GAP_PX = 1;
const OVERLAY_SIZE_BY_TERRAIN: Record<TerrainType, number> = {
  plains: 0,
  forest: 8,
  hills: 14,
};

function coordKey(coord: { x: number; y: number }): string {
  return `${coord.x},${coord.y}`;
}

export interface TileLayer {
  container: Container;
  sprites: Map<string, Sprite>;
  overlays: Map<string, Sprite>;
}

export function buildTileLayer(tiles: Tile[], tileSizePx: number): TileLayer {
  const container = new Container();
  const sprites = new Map<string, Sprite>();
  const overlays = new Map<string, Sprite>();

  for (const tile of tiles) {
    const key = coordKey(tile.coord);

    // 1px short of the tile size so the dark background shows through as
    // grid lines — otherwise same-owner tiles merge into one flat block and
    // individual tiles are impossible to pick out.
    const sprite = new Sprite(Texture.WHITE);
    sprite.width = tileSizePx - TILE_GAP_PX;
    sprite.height = tileSizePx - TILE_GAP_PX;
    sprite.position.set(tile.coord.x * tileSizePx, tile.coord.y * tileSizePx);
    sprite.eventMode = "static"; // required for 01-08's hit-testing, not the deprecated interactive=true
    sprite.tint = NEUTRAL_COLOR;
    container.addChild(sprite);
    sprites.set(key, sprite);

    const overlay = new Sprite(Texture.WHITE);
    overlay.tint = OVERLAY_COLOR;
    overlay.alpha = OVERLAY_ALPHA;
    overlay.eventMode = "none";
    overlay.position.set(
      tile.coord.x * tileSizePx + OVERLAY_OFFSET_PX,
      tile.coord.y * tileSizePx + OVERLAY_OFFSET_PX,
    );
    overlay.width = 0;
    overlay.height = 0;
    overlay.visible = false;
    container.addChild(overlay);
    overlays.set(key, overlay);
  }

  return { container, sprites, overlays };
}

export function syncTileColors(layer: TileLayer, state: GameState): void {
  for (const tile of state.tiles) {
    const key = coordKey(tile.coord);

    const sprite = layer.sprites.get(key);
    if (sprite) {
      sprite.tint = tile.owner !== undefined ? state.realms.get(tile.owner)?.color ?? NEUTRAL_COLOR : NEUTRAL_COLOR;
    }

    const overlay = layer.overlays.get(key);
    if (overlay) {
      const size = OVERLAY_SIZE_BY_TERRAIN[tile.terrain];
      overlay.width = size;
      overlay.height = size;
      overlay.visible = size > 0;
    }
  }
}
