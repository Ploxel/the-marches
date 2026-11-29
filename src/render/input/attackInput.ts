// Pointer-driven attack input (EXP-01): tap = Broad Attack, drag = Directed
// Offensive, both read the HUD's commit-% slider and push Intents into the
// shared IntentQueue (SIM-02) — this file never mutates GameState directly.
//
// The adjacency/ownership checks below are a UX nicety only, giving instant
// visual feedback instead of a silent NO_OP a tick later. They are NOT the
// authoritative validator: CommandProcessor.resolve() in
// src/sim/commands/CommandProcessor.ts re-validates every Intent regardless
// of what this file decided (defense-in-depth per ASVS V5, already
// implemented in 01-04). A malicious/buggy caller that bypasses this file
// entirely and pushes a bad Intent straight into the queue is still caught
// there.
import { Graphics } from "pixi.js";
import type { TileLayer } from "../layers/TileLayer";
import type { GameState } from "../../sim/state/GameState";
import type { IntentQueue } from "../../sim/intents/IntentQueue";
import type { TileCoord } from "../../sim/state/components/InfluenceSource";
import { isAdjacent, sharedBorderTiles, toPixel } from "../../grid/squareGrid";

// Narrow port onto src/ui/hud.ts's public API — taken as parameters rather
// than imported directly so this file has zero dependency on ui/hud.ts
// (keeps render/input/ independently buildable/testable and matches the
// sim/render/ui layering this codebase already enforces elsewhere).
export interface AttackInputHudPorts {
  getCommitSliderValue(): number;
  showAttackError(message: string): void;
}

// Colors locked by 01-UI-SPEC.md's Color table.
const ACCENT_COLOR = 0xf5c84c;
const DESTRUCTIVE_COLOR = 0xff3b30;

const TAP_PULSE_MS = 150; // 01-UI-SPEC.md Broad Attack feedback row
const INVALID_FLASH_MS = 200; // 01-UI-SPEC.md Invalid attack feedback row
// "one tick-flash" per 01-UI-SPEC.md Directed Offensive feedback row —
// matches sim/tick.ts's FIXED_STEP_MS (200ms = one fixed sim step).
const DRAG_SOLID_FLASH_MS = 200;
const OUTLINE_WIDTH_PX = 2;
const DASH_LEN_PX = 6;
const GAP_LEN_PX = 4;

// Locked microcopy, 01-UI-SPEC.md Copywriting Contract "Error state" row.
const INVALID_ATTACK_MESSAGE =
  "Can't reach that tile — attack only tiles bordering your territory.";
const OWN_TILE_MESSAGE = "That tile is already yours — attack a tile bordering your territory.";
const NO_TROOPS_MESSAGE =
  "No troops to send — raise the commit % or wait for your levy to muster.";

function parseCoordKey(key: string): TileCoord {
  const [x, y] = key.split(",").map(Number);
  return { x: x ?? 0, y: y ?? 0 };
}

function findTile(state: GameState, coord: TileCoord) {
  return state.tiles.find(
    (tile) => tile.coord.x === coord.x && tile.coord.y === coord.y,
  );
}

function isOwnTile(state: GameState, realmId: GameState["playerRealmId"], coord: TileCoord): boolean {
  return findTile(state, coord)?.owner === realmId;
}

// PixiJS v8 has no built-in dashed-stroke helper on the public Graphics API
// (01-RESEARCH.md Pattern 7 confirms only solid strokes are documented) — a
// hand-rolled series of short moveTo/lineTo segments is the simplest way to
// get the locked "2px dashed accent-colored line" visual without reaching
// for an internal/undocumented shader module.
function drawDashedLine(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  if (length === 0) return;
  const ux = dx / length;
  const uy = dy / length;
  let drawn = 0;
  while (drawn < length) {
    const dashEnd = Math.min(drawn + DASH_LEN_PX, length);
    g.moveTo(x1 + ux * drawn, y1 + uy * drawn);
    g.lineTo(x1 + ux * dashEnd, y1 + uy * dashEnd);
    drawn = dashEnd + GAP_LEN_PX;
  }
  g.stroke({ width: OUTLINE_WIDTH_PX, color });
}

// Wires tap/drag handlers onto every tile sprite TileLayer built. Called
// once at bootstrap (src/main.ts), after buildTileLayer().
export function wireAttackInput(
  tileLayer: TileLayer,
  state: GameState,
  intentQueue: IntentQueue,
  tileSizePx: number,
  hud: AttackInputHudPorts,
): void {
  const playerRealmId = state.playerRealmId;
  if (playerRealmId === undefined) return; // no human player this match

  // Required for globalpointermove to fire on the container at all (v8
  // confirmed API — 01-RESEARCH.md Pattern 7), not the deprecated
  // interactive=true.
  tileLayer.container.eventMode = "static";

  // One shared Graphics per feedback type, cleared/redrawn on each use
  // rather than allocating a new Graphics per tap/drag — cheap at this tile
  // count and avoids leaking display objects over a long match.
  const feedbackOutline = new Graphics();
  feedbackOutline.eventMode = "none";
  feedbackOutline.visible = false;
  tileLayer.container.addChild(feedbackOutline);

  const dragLine = new Graphics();
  dragLine.eventMode = "none";
  dragLine.visible = false;
  tileLayer.container.addChild(dragLine);

  let dragFrom: TileCoord | null = null;
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined;

  function isMatchOver(): boolean {
    return state.matchResult?.ended === true;
  }

  function tileCenterPx(coord: TileCoord): { x: number; y: number } {
    const pixel = toPixel(coord, tileSizePx);
    return { x: pixel.x + tileSizePx / 2, y: pixel.y + tileSizePx / 2 };
  }

  function flashOutline(tiles: TileCoord[], color: number, durationMs: number): void {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackOutline.clear();
    for (const coord of tiles) {
      const pixel = toPixel(coord, tileSizePx);
      feedbackOutline.rect(pixel.x, pixel.y, tileSizePx, tileSizePx);
    }
    feedbackOutline.stroke({ width: OUTLINE_WIDTH_PX, color });
    feedbackOutline.visible = true;
    feedbackTimer = setTimeout(() => {
      feedbackOutline.visible = false;
    }, durationMs);
  }

  function showInvalid(targetCoord: TileCoord, message = INVALID_ATTACK_MESSAGE): void {
    flashOutline([targetCoord], DESTRUCTIVE_COLOR, INVALID_FLASH_MS);
    hud.showAttackError(message);
  }

  function clearDrag(): void {
    dragFrom = null;
    dragLine.visible = false;
  }

  // Mirrors combatSystem's own rounding of committed troops, so an attack
  // that would send nobody is flagged here instead of silently doing nothing.
  function hasTroopsToCommit(commitPct: number): boolean {
    const army = playerRealmId !== undefined ? state.realms.get(playerRealmId)?.army ?? 0 : 0;
    return Math.round(army * (commitPct / 100)) >= 1;
  }

  for (const [key, sprite] of tileLayer.sprites) {
    const coord = parseCoordKey(key);

    // Broad Attack — tap any tile adjacent to the player's territory.
    sprite.on("pointertap", () => {
      if (isMatchOver()) return;
      if (isOwnTile(state, playerRealmId, coord)) {
        showInvalid(coord, OWN_TILE_MESSAGE);
        return;
      }
      const border = sharedBorderTiles(state.tiles, playerRealmId, coord);
      if (border.length === 0) {
        showInvalid(coord);
        return;
      }
      const commitPct = hud.getCommitSliderValue();
      if (!hasTroopsToCommit(commitPct)) {
        flashOutline([coord], DESTRUCTIVE_COLOR, INVALID_FLASH_MS);
        hud.showAttackError(NO_TROOPS_MESSAGE);
        return;
      }
      intentQueue.push({
        kind: "BroadAttack",
        realmId: playerRealmId,
        targetTile: coord,
        commitPct,
      });
      flashOutline(border.map((tile) => tile.coord), ACCENT_COLOR, TAP_PULSE_MS);
    });

    // Directed Offensive — drag from a player-owned tile to an adjacent one.
    sprite.on("pointerdown", () => {
      if (isMatchOver()) return;
      const tile = findTile(state, coord);
      if (tile?.owner === playerRealmId) {
        dragFrom = coord;
      }
    });

    sprite.on("pointerup", () => {
      if (!dragFrom) return;
      const origin = dragFrom;
      clearDrag();
      if (isMatchOver()) return;
      // Released on the tile it started from: that's a tap, handled by
      // pointertap, not a drag.
      if (origin.x === coord.x && origin.y === coord.y) return;

      if (!isAdjacent(origin, coord)) {
        showInvalid(coord);
        return;
      }

      if (isOwnTile(state, playerRealmId, coord)) {
        showInvalid(coord, OWN_TILE_MESSAGE);
        return;
      }

      const commitPct = hud.getCommitSliderValue();
      if (!hasTroopsToCommit(commitPct)) {
        flashOutline([coord], DESTRUCTIVE_COLOR, INVALID_FLASH_MS);
        hud.showAttackError(NO_TROOPS_MESSAGE);
        return;
      }
      intentQueue.push({
        kind: "DirectedOffensive",
        realmId: playerRealmId,
        fromTile: origin,
        targetTile: coord,
        commitPct,
      });

      const from = tileCenterPx(origin);
      const to = tileCenterPx(coord);
      if (feedbackTimer) clearTimeout(feedbackTimer);
      dragLine.clear();
      dragLine.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke({
        width: OUTLINE_WIDTH_PX,
        color: ACCENT_COLOR,
      });
      dragLine.visible = true;
      setTimeout(() => {
        dragLine.visible = false;
      }, DRAG_SOLID_FLASH_MS);
    });

    // Safety net: releasing the pointer outside every tile (off-canvas,
    // between tiles, etc.) would otherwise leave a stuck dashed line and a
    // dangling dragFrom with no pointerup ever landing on a tile sprite.
    sprite.on("pointerupoutside", clearDrag);
  }

  // Dashed drag-preview line, tracked via globalpointermove (v8's
  // documented primitive for drag-tracking — plain pointermove only fires
  // over a hovered display object in v8, per 01-RESEARCH.md's State of the
  // Art table).
  tileLayer.container.on("globalpointermove", (event) => {
    if (!dragFrom || isMatchOver()) return;
    const local = tileLayer.container.toLocal(event.global);
    const from = tileCenterPx(dragFrom);
    dragLine.clear();
    drawDashedLine(dragLine, from.x, from.y, local.x, local.y, ACCENT_COLOR);
    dragLine.visible = true;
  });
}
