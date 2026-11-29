// The only place sim/tick.ts touches anything Pixi-flavored (01-RESEARCH.md
// Pattern 2): one createTickDriver() instance, fed the Ticker's unscaled
// elapsed-ms field every frame — never the scaled, animation-speed-adjusted
// sibling field Ticker also exposes (Pitfall 3) — then the two render-sync
// calls that read the resulting GameState snapshot back onto the layers.
import type { Application } from "pixi.js";
import { createTickDriver } from "../sim/tick";
import type { GameState } from "../sim/state/GameState";
import type { IntentQueue } from "../sim/intents/IntentQueue";
import { syncTileColors } from "./layers/TileLayer";
import type { TileLayer } from "./layers/TileLayer";
import { syncTokens } from "./layers/TokenLayer";
import type { TokenLayer } from "./layers/TokenLayer";

export function startRenderLoop(
  app: Application,
  gameState: GameState,
  intentQueue: IntentQueue,
  tileLayer: TileLayer,
  tokenLayer: TokenLayer,
): void {
  const driveTick = createTickDriver(gameState, intentQueue);
  app.ticker.add((ticker) => {
    driveTick(ticker.elapsedMS);
    syncTileColors(tileLayer, gameState);
    syncTokens(tokenLayer, gameState);
  });
}
