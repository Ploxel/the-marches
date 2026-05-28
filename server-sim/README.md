# server-sim

The Marches simulation server crate. Implements the deterministic ECS simulation kernel,
Azgaar world import pipeline, spatial indexing, character systems, and observability.

## ECS Framework Choice

**Current:** `flecs_ecs = "=0.2.2"` (exact version pin)

`flecs_ecs` is the Rust binding to [Flecs v4](https://github.com/SanderMertens/flecs), an
archetype ECS engine designed explicitly for millions-of-entities scale with first-class
relationship support (VassalOf, OwnsCell). The Rust binding is actively maintained at
[Indra-db/Flecs-Rust](https://github.com/Indra-db/Flecs-Rust).

### Why Exact Pin?

`flecs_ecs` is an alpha crate that breaks its API within minor versions without standard
semver guarantees. The `=0.2.2` prefix prevents `cargo update` from silently picking up
a breaking or potentially compromised patch release (T-01-03 mitigation).

To upgrade: manually update the pin in `server-sim/Cargo.toml`, run `cargo check --workspace`,
fix any API changes, and document the upgrade in this file.

### Fallback Trigger (D-06)

Switch to `bevy_ecs 0.17` (crate-only, not full Bevy engine) if **either** of these
conditions is met:

1. **Build breakage:** The `flecs_ecs` build is broken for **>48 consecutive hours** after
   an upstream release — i.e., the CI pipeline cannot compile `cargo check --workspace` for
   more than 48 hours after a new `flecs_ecs` version is published that we are compelled to
   use (e.g., a security fix to the underlying C core).

2. **Performance regression:** The 1M entity tick benchmark (`benches/entity_tick.rs`) shows
   a **>5% throughput regression** versus `bevy_ecs 0.17` on the same machine (measured over
   10 samples of 60-second runs at 20 Hz).

**Migration cost (if fallback triggered):**

- Lose: native Flecs relationships (`VassalOf`, `OwnsCell` pairs); replace with parallel
  `BTreeMap<EntityId, EntityId>` indexes.
- Gain: stability, better Rust ergonomics, faster compile times.
- Migration effort: ~moderate. System function signatures change but archetype semantics
  are identical. The `EntityId` token schema and all `shared-types` remain unchanged.

## Determinism Discipline (D-07)

This crate enforces determinism at compile time:

```rust
#![deny(clippy::float_arithmetic)]
```

This causes a **compile error** on any `f32`/`f64` arithmetic in simulation code. All
numerical computation on hot paths uses the `fixed` crate for fixed-point arithmetic,
which produces bit-identical results across x86, ARM, and any other target platform.

**Rules:**

- Use `BTreeMap` (never `HashMap`) for all ordered collections — deterministic iteration
- Use `rand_chacha::ChaCha8Rng` seeded from world seed for all RNG — portable bit-identical
- Use `fixed::types::I32F16` or `I64F32` for stat values, world coordinates, and any value
  that enters a lockstep network frame
- Floats are only permitted in the Godot client (P2+) for rendering interpolation

## Crate Layout

```
server-sim/
  src/
    lib.rs          — lint enforcement, module declarations
    main.rs         — tokio entry point
    import/         — Azgaar JSON/GeoJSON/PNG ingestion pipeline (plan 02)
    spatial/        — rstar R-Tree + flat-grid AOI + kiddo k-d tree (plan 05)
    sim/            — ECS world bootstrap + tick loop (plan 03)
    names/          — Markovian name generator + culture corpora (plan 06)
    observability.rs — tracing + tokio-console setup (plan 07)
    persistence.rs  — PostgreSQL (INFRA-03) + Redis (INFRA-04) stubs (plan 01)
  benches/
    entity_tick.rs  — 1M entity tick benchmark at 20 Hz (plan 05)
```

## Dependencies

See `Cargo.toml` for the full dependency list. Key dependencies:

| Crate | Pin | Purpose |
|-------|-----|---------|
| `flecs_ecs` | `=0.2.2` (exact) | Archetype ECS engine |
| `sqlx` | `0.8` | PostgreSQL cold persistence (INFRA-03) |
| `fred` | `10` | Redis hot persistence (INFRA-04) |
| `rstar` | `0.12` | R-Tree spatial index for Voronoi cell AABBs |
| `kiddo` | `5` | ImmutableKdTree for static burg k-NN |
| `fixed` | `1.31` | Fixed-point numerics for determinism |
| `rand_chacha` | `0.3` | Seeded deterministic RNG (ChaCha8) |
| `console-subscriber` | `0.4` | tokio-console tracing layer (OPS-02) |
