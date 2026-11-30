# The Marches

A persistent feudal strategy world where success is dictated by logistics, diplomacy and brainpower — not by how fast you click.

**Current state:** v2.0 browser sandbox — a client-only TypeScript prototype to validate the design (CK3 politics + AoE fiefs + Foxhole logistics + M&B recruitment) before rebuilding the production stack.

## Run

```bash
npm install
npm run dev     # Vite dev server
npm test        # Vitest (sim logic)
npm run build   # type-check + production build
```

## Layout

| Path | What |
|---|---|
| `src/` | Game: sim (pure logic), render (PixiJS/WebGL), UI |
| `tests/` | Vitest suites |
| `public/world/` | Imported Azgaar world (`tools/import-azgaar.mjs`) |
| `.planning/` | Roadmap, phases, todos, `VERSIONS-WEB.md` release plan |
| `.planning/reference/` | Design references and reference maps |
| `.planning/archive/v1.0-rust-godot-paused/` | Paused production plan (Rust server + Godot client) |

The v1.0 Rust/Godot code is preserved at git tag `v1.0-rust-godot`.
