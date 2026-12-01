// Save files (v0.3). A match is saved as one JSON file the player keeps and
// can open in any browser. The fixed geography — the world, its counties and
// the routes between them — is not saved: it is rebuilt from the world file
// and the match seed, and the file records the world's hash to make sure it is
// the same world. Everything that changes in play is saved as is, plus the
// position of the random generator, so a loaded match plays on exactly as the
// original would have.
import { migrateCounty } from "./districts";
import type { World, WorldTiles } from "../world/world";
import { createGame } from "./createGame";
import type { GameState } from "./types";

export const SAVE_FORMAT = "the-marches-save";
/** v2 (v0.5): casillas replaced the old counties — older saves describe a different map. */
export const SAVE_VERSION = 3; // v3: counties born with towns, custom duchies

/** JSON has no Infinity or NaN: they travel as {"$num": "Infinity"}. */
const encode = (_k: string, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? { $num: String(v) } : v);
function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.$num === "string" && Object.keys(o).length === 1) return Number(o.$num);
    for (const k of Object.keys(o)) o[k] = decode(o[k]);
  }
  return v;
}

/** Fields rebuilt on load instead of saved. */
const REBUILT = new Set(["world", "geo", "links", "rng", "commands", "changed"]);

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  /** Game version that wrote it (package.json). */
  game: string;
  world: string;
  worldHash: string;
  savedAt: string;
  /** For the load screen. */
  summary: { realm: string; tick: number; color: number };
  rng: number;
  state: Record<string, unknown>;
}

export function saveGame(state: GameState, gameVersion: string): SaveFile {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(state)) {
    if (REBUILT.has(k)) continue;
    out[k] = ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v;
  }
  const player = state.realms[state.playerId]!;
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    game: gameVersion,
    world: state.world.name,
    worldHash: state.world.hash,
    savedAt: new Date().toISOString(),
    summary: { realm: player.name, tick: state.tick, color: player.color },
    rng: state.rng.save(),
    state: JSON.parse(JSON.stringify(out, encode)),
  };
}

/** Why a file can't be loaded into this world, or null. */
export function saveBlocker(file: unknown, world: World): string | null {
  const f = file as Partial<SaveFile> | null;
  if (!f || f.format !== SAVE_FORMAT) return "This is not a The Marches save file.";
  if ((f.version ?? 0) > SAVE_VERSION) return "This save comes from a newer version of the game.";
  if ((f.version ?? 0) < 3) return "This save is from an older map (before towns founded their counties) and can't be opened.";
  if (f.worldHash !== world.hash) return `This save belongs to another world (${f.world ?? "unknown"}).`;
  if (!f.state || typeof f.rng !== "number") return "The save file is damaged.";
  return null;
}

export function loadGame(file: SaveFile, world: World, tiles?: WorldTiles): GameState {
  const why = saveBlocker(file, world);
  if (why) throw new Error(why);
  const seed = file.state.seed as number;
  // Rebuild the fixed geography exactly as the match was created, then lay the saved state over it.
  const state = createGame(world, { seed, tiles });
  for (const [k, raw] of Object.entries(file.state)) {
    const v = decode(structuredClone(raw));
    const cur = (state as unknown as Record<string, unknown>)[k];
    if (cur instanceof Uint16Array) (state as unknown as Record<string, unknown>)[k] = Uint16Array.from(v as number[]);
    else if (cur instanceof Uint8Array) (state as unknown as Record<string, unknown>)[k] = Uint8Array.from(v as number[]);
    else if (cur instanceof Int32Array) (state as unknown as Record<string, unknown>)[k] = Int32Array.from(v as number[]);
    else (state as unknown as Record<string, unknown>)[k] = v;
  }
  state.rng.restore(file.rng);
  for (const c of state.counties) migrateCounty(c);
  state.commands = [];
  // The renderer repaints every county once.
  state.changed = state.counties.map((c) => c.id);
  return state;
}
