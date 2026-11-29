// One filled-circle Graphics chit per realm (D-10 — identical shape for
// player and AI, no distinct border), positioned at the realm's capital
// tile and sized/tweened by population share, per 01-UI-SPEC.md's
// Game-World Interaction & Token Visuals table.
import { Container, Graphics } from "pixi.js";
import type { EntityId } from "../../sim/state/EntityId";
import type { Realm } from "../../sim/state/components/Realm";
import type { GameState } from "../../sim/state/GameState";
import { toPixel } from "../../grid/squareGrid";

// Diameter bounds: always-visible floor even near-zero population, cap
// allowed to slightly overflow the 32px tile for a visible "growing" effect.
const TOKEN_FLOOR_PX = 16;
const TOKEN_CAP_PX = 48;
const TWEEN_DURATION_MS = 300;
const TOKEN_OUTLINE_PX = 3;
const TOKEN_OUTLINE_COLOR = 0x15161a;
// Matches the tileSizePx TileLayer.ts/main.ts use to build the grid — kept
// local since this module's syncTokens signature takes no size parameter.
const TILE_SIZE_PX = 32;

interface TweenState {
  fromPx: number;
  toPx: number;
  startMs: number;
}

// Keyed by the token's own Graphics instance (not EntityId/GameState), so
// tween state lives exactly as long as the token it animates — never stored
// on GameState or read back from it (T-01-12: render stays read-only).
const tweens = new WeakMap<Graphics, TweenState>();

export interface TokenLayer {
  container: Container;
  tokens: Map<EntityId, Graphics>;
}

export function buildTokenLayer(realms: Realm[]): TokenLayer {
  const container = new Container();
  const tokens = new Map<EntityId, Graphics>();

  for (const realm of realms) {
    const token = new Graphics();
    token.eventMode = "none"; // read-only visualization this phase
    container.addChild(token);
    tokens.set(realm.id, token);
  }

  return { container, tokens };
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function capitalTileOf(state: GameState, realmId: EntityId): { x: number; y: number } | undefined {
  return state.influenceSources.find((source) => source.realmId === realmId)?.tile;
}

export function syncTokens(layer: TokenLayer, state: GameState): void {
  const allRealms = [...state.realms.values()];
  const maxPopulation = Math.max(...allRealms.map((realm) => realm.population), 1);
  const now = Date.now();

  for (const [realmId, realm] of state.realms) {
    const token = layer.tokens.get(realmId);
    if (!token) continue;

    const capital = capitalTileOf(state, realmId);
    if (capital) {
      const pixel = toPixel(capital, TILE_SIZE_PX);
      token.position.set(pixel.x + TILE_SIZE_PX / 2, pixel.y + TILE_SIZE_PX / 2);
    }

    const normalized = realm.population / maxPopulation;
    const targetPx = TOKEN_FLOOR_PX + normalized * (TOKEN_CAP_PX - TOKEN_FLOOR_PX);

    let tween = tweens.get(token);
    if (!tween || tween.toPx !== targetPx) {
      const elapsedBefore = tween ? Math.min((now - tween.startMs) / TWEEN_DURATION_MS, 1) : 1;
      const currentPx = tween ? tween.fromPx + (tween.toPx - tween.fromPx) * easeOutCubic(elapsedBefore) : TOKEN_FLOOR_PX;
      tween = { fromPx: currentPx, toPx: targetPx, startMs: now };
      tweens.set(token, tween);
    }

    const elapsed = Math.min((now - tween.startMs) / TWEEN_DURATION_MS, 1);
    const diameter = tween.fromPx + (tween.toPx - tween.fromPx) * easeOutCubic(elapsed);

    // Dark outline so the chit reads against its own realm's tiles, which
    // share the exact same fill color.
    token.clear();
    token.circle(0, 0, diameter / 2).fill(realm.color).stroke({ width: TOKEN_OUTLINE_PX, color: TOKEN_OUTLINE_COLOR });
  }
}
