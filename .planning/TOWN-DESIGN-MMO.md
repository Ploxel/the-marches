# Town designs in the MMO — notes (v0.7, 2026-12-03)

How the v0.7 town design format (`src/sim/world/townDesign.ts`, file `towns-534.json`) carries over to the
multiplayer server, where towns are edited live by players and the world is persistent. Nothing here is built yet;
the v1 format was kept so that none of it needs a breaking change.

## What v1 already gives
- **Versioned, self-describing designs**: `{ v: 1, id: "cell:<seat world cell>", cell, seed, centre, cells, wards,
  roads, wall?, landmarks, … }`. Unknown versions are refused whole; broken designs are dropped one by one with a
  warning, never thrown.
- **Determinism**: same design + same geography → the same plan byte for byte (plan-hash tests). So the server
  stores designs, never plans, lots or buildings; every client regenerates them.
- **Locks as the authoring contract**: only locked wards are stored; everything unlocked is the generator's and
  is regenerated from the seed. A player's change is "lock what I shaped"; a reroll keeps it.
- **Stable serialisation**: sorted by id, fixed key order, coordinates rounded to 1e-4 tiles, 2-space JSON —
  diffable and hashable.
- **Ownership in the sim, not in the design**: which outer cells count is derived each tick from owners (the seat
  decides). Conquest never rewrites a design.

## Delta format (proposal)
The server holds a base design per town (baked, or generated from the seed = no record at all) and an append-only
log of edits, the same commands the editor's undo stack records:

```jsonc
{ "town": "cell:18586", "rev": 42, "by": "<character id>", "at": <tick>,
  "op": "set", "key": "wards", "before": "<hash>", "after": [ /* full new value of the field */ ] }
```

- One op = one field of the design (`name`, `holding`, `seed`, `centre`, `cells`, `size`, `density`, `variant`,
  `rural`, `wards`, `roads`, `wall`, `landmarks`, `locks`), the whole new value, plus the hash of the value it
  replaces. Field-level whole values keep ops tiny for scalars and simple to merge; `wards` is the only big field.
- **Conflict rule**: an op whose `before` hash does not match the live field is rejected (optimistic
  concurrency); the client re-reads and retries. No operational transforms.
- **Snapshots**: every N ops (or on a schedule) the server folds the log into a new base design (`rev` kept), so
  a client joining downloads base + short tail.
- **Clients** apply ops to their copy and rebuild only that town's plan (the editor already does this: one rebuild
  per frame, only the edited town).

## Rights (proposal)
- Seat holder edits wards, roads, wall, landmarks of their town; liege may override (feudal contract terms).
- `cells` changes are game actions (expanding the town into a cell costs and takes time), not free edits.
- `name` and `holding` change only through game events (renaming, converting a holding).
- New settlements: founding creates a design with just `{ cell, seed, centre }`; the generator does the rest.

## Open questions
1. **Wards as a field vs. per-ward ops**: per-ward ops (`wards[i]`) would make concurrent edits by two players
   in one town mergeable, but indices shift on split/merge. Needs stable ward ids (v2 field `wid`) — additive.
2. **Generator drift**: any change to `planTown` changes every unlocked part of every town for everybody.
   Production needs a generator version in the design (`gen: 1`) and old generators kept, or a migration that
   locks everything before a generator change. v1 has no `gen`; absent = 1 is backward compatible.
3. **Geography edits** (rivers, coast) change plans too; same answer as 2, or freeze geography per town.
4. **Server-side validation**: `designFormIssues` and `designIssues` are pure and sim-side — they can run on the
   server unchanged. `designGeoIssues` needs the subcell water grid (render side today) — move it to `sim/`.
5. **Scale**: 1 design ≈ 1–3 KB with locks. 100k towns × 2 KB = 200 MB if everything were designed; in practice
   only shaped towns have a record (generated ones are just the seed in the world data).
6. **Plan cost on clients**: a 4-cell capital costs ~20 ms to plan (browser, 2026-12). Fine on demand, too much
   for hundreds at once — clients must keep building plans lazily on first sight, as now.
7. **Sprawl rules for player towns**: v0.7 only baked towns sprawl. Whether towns grow into new cells by
   themselves (population pressure) is a game-design question, not a format one: it would be an op on `cells`
   issued by the sim.
