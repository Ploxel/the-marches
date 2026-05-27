# Stack Research — The Marches

**Domain:** Massively-multiplayer persistent feudal world simulator (millions of active entities, top-down 2D, deterministic lockstep, ECW distributed cluster)
**Researched:** 2026-05-27
**Confidence:** MEDIUM-HIGH (server stack HIGH; client engine MEDIUM; ECW topology custom-glue MEDIUM)

---

## TL;DR — Prescriptive Recommendations

| Concern | Choice | One-line rationale |
|---|---|---|
| Server ECS | **flecs_ecs** (Rust binding to Flecs v4) | Battle-tested archetype ECS proven at millions-of-entities scale, with relationships native (vassalage, ownership), unlike bevy_ecs which couples to a renderer/scheduler optimized for game-loop, not headless cluster sim |
| Async runtime | **tokio 1.x** (latest) | De facto Rust async standard; integrates with sqlx/fred/quinn |
| Cluster topology | **Custom ECW on tokio + ractor (actor wrappers)** | No off-the-shelf framework matches ECW + Voronoi balancing; Bastion is stagnant, Lunatic is WASM-sandbox-first, Actix is single-node |
| Cold persistence | **PostgreSQL 17 + sqlx 0.8** | sqlx wins async-first ergonomics; raw SQL macros give compile-time checks without ORM dynamic-query pain |
| Hot persistence | **Redis 7.x via fred 10.x** | Native cluster + rebalancing built-in; deadpool wraps a non-cluster client and adds latency for cluster ops |
| Spatial index (mobile) | **flecs queries + custom flat-grid hash** (per-region) | Archetype ECS already partitions; layer a uniform grid for AoI; reach for kiddo only when k-NN is the bottleneck |
| Spatial index (static) | **kiddo 5.x** (ImmutableKdTree) | Castles/resources don't move; immutable k-d tree is fastest k-NN in the ecosystem |
| Voronoi partitioning | **voronoice 0.3+** (or custom Fortune sweep) | voro_rs is FFI to C++ voro++ with build friction; voronoice is pure Rust, deterministic |
| Collision (tactical sub-map) | **parry2d 0.17+** | The only mature 2D collision lib in pure Rust; ports through Rapier ecosystem |
| Determinism | **Manual fixed-point math + `ordered-float`; explicit tick scheduler** | Bevy's scheduler is non-deterministic by default; you will roll your own anyway |
| Networking transport | **quinn 0.11+ (QUIC) + custom lockstep framing** | Lightyear is Bevy-coupled — reject. Naia is over-engineered for what is essentially "transmit input frames per tick" |
| Concurrency primitives | **crossbeam-queue + crossbeam-channel** (or **crossfire** for SPSC hot paths) | crossbeam-channel is the standard; crossfire benches 6-7x faster on bounded SPSC/MPSC if needed |
| Client engine | **Godot 4.5 with gdext (Rust)** for the client | Native 2D pipeline, native normal-map support, native SVG rasterization, gdext v0.5 stable on Godot 4.2+; Unity's 2D is 3D-faked and Vector Graphics is still a "preview" package |
| Map ingestion | **geojson 0.24 + image 0.25 + usvg 0.47** | All three are the de facto crates; usvg gives clean parsed SVG trees independent of rendering |
| Determinism math | **fixed 1.x + `ordered-float`** for hot paths | f32/f64 drift across CPUs will destroy lockstep — fixed-point or strict ordering is non-negotiable |

---

## 1. Server Stack (Rust)

### 1.1 ECS Framework — `flecs_ecs` (Rust binding to Flecs v4)

**Recommendation:** Use **flecs_ecs** as the server simulation core.

**Why over bevy_ecs:**
- bevy_ecs 0.17 is excellent but its ergonomic model assumes a game-loop schedule, asset pipeline, and renderer plugin context. The Marches server is **headless** and must run on cluster nodes; pulling in Bevy's scheduler glue is a tax with no payoff. (Confidence: HIGH — confirmed by Bevy 0.17 release notes and community discussions.)
- bevy_ecs had a measurable performance regression from 0.15 → 0.16 in `get` / insertion paths. Not catastrophic, but a signal that the ECS internals are still in motion. ([Issue #19504](https://github.com/bevyengine/bevy/issues/19504))
- **Relationships** in Flecs v4 are first-class. Vassalage (`(VassalOf, $liege)`), ownership (`(OwnsLand, $fief)`), and Voronoi cell membership map naturally onto Flecs relationships — in bevy_ecs you'd build a parallel index. ([Flecs v4 announcement](https://ajmmertens.medium.com/flecs-v4-0-is-out-58e99e331888))
- Flecs is **explicitly designed for millions-of-entities scale**; it has been the reference archetype ECS implementation since 2018 and the Rust binding (Indra-db/Flecs-Rust) is the actively-maintained one on the Flecs 4 C core. (Confidence: HIGH)

**Why not hecs:** Hecs is minimalist and lean, which is appealing, but it lacks the query DSL, relationships, and system scheduling Flecs gives you. You'd reinvent them. Hecs is best for "I want ECS-as-a-data-structure in an existing engine," not "I am building the engine."

**Why not specs:** Effectively abandoned. Last meaningful release was years ago. Avoid.

**Why not Legion:** Was archetype-based with good ideas, but its maintainers shifted focus and the crate has stagnated. The community has converged on bevy_ecs and flecs_ecs.

**Tradeoff to call out:** flecs_ecs is a Rust wrapper over a C core. You pay FFI cost on hot paths and you cannot use the Rust borrow checker to parallelize systems automatically the way bevy_ecs does. **Mitigation:** Flecs has its own staged-execution model — you commit changes through command queues which is itself a clean concurrency boundary.

```toml
# Cargo.toml
flecs_ecs = "0.1"   # alpha as of 2026-Q1 — pin tightly, expect breakage
# Alternative if alpha is too unstable for Phase 1:
# bevy_ecs = "0.17"  # use only the ECS crate, not the full Bevy
```

**Phase 1 contingency:** If flecs_ecs alpha proves unstable, fall back to `bevy_ecs = "0.17"` as a *crate-only* dependency (not full Bevy). Same archetype + SoA model, just less ergonomic for relationships. Migration path exists in either direction.

### 1.2 Async Runtime — `tokio` 1.x

**Recommendation:** **tokio 1.x** (latest stable; 1.46+ as of May 2026).

No serious alternative for production async Rust. Every recommended crate below (sqlx, fred, quinn) targets tokio. `async-std` is effectively unmaintained. `smol` is good for embedded but ecosystem support is thin.

### 1.3 Actor / Worker Framework — Custom on tokio + optional `ractor`

**Recommendation:** Build the ECW worker abstraction **directly on tokio tasks + mpsc channels**, optionally wrap workers in **ractor 0.13+** if you want supervised actor semantics.

**Why not the named options:**

| Framework | Verdict | Reason |
|---|---|---|
| **Lunatic** | NO | WebAssembly-sandboxed actors. Sandboxing cost is unacceptable for hot simulation loops. Designed for serverless workloads, not real-time sim. |
| **Bastion** | NO | Project has been stagnant; last meaningful activity 2022. The "fault-tolerant Erlang-like" promise was never finished. |
| **Actix** | NO | Single-node actor framework. The actor model itself is fine but Actix-as-a-cluster-framework is not what it does — Actix Web is the popular product. No native cluster topology. |
| **ractor** | OPTIONAL | Lightweight tokio-native actor wrapper. Fine for supervision; no built-in cluster discovery. |

**The real architecture:** ECW workers are *peer nodes*, not actors in a single runtime. They communicate over QUIC (quinn) with a custom protocol. Each worker internally runs:
- A tokio runtime
- A flecs world for its assigned spatial slice
- A handful of long-lived tasks: tick loop, network ingress, network egress, persistence flush

Trying to shoehorn this into an actor framework adds indirection. The "actor" granularity here is **the worker process**, not per-entity actors. Build it directly.

### 1.4 Persistence — PostgreSQL + Redis

#### Cold state: PostgreSQL 17 via `sqlx` 0.8

**Recommendation:** `sqlx 0.8.x` (latest). Use the `query!` and `query_as!` macros for compile-time SQL verification.

**Why sqlx over diesel:**
- Diesel is synchronous at its core; `diesel-async` is a bolt-on. For an async server, native async wins.
- Diesel's type-system errors are notoriously brutal ("40 lines of generic type vomit") and the project's strength — *static* query shapes — fights you when you need dynamic queries (e.g., variable WHERE clauses on inventory search).
- sqlx's compile-time SQL verification gives you most of the safety Diesel claims, without the type-system pain.
- ([Rust ORMs 2026 comparison](https://byteiota.com/rust-orms-2026-sqlx-vs-diesel-vs-seaorm-comparison/))

**Why sqlx over tokio-postgres direct:**
- tokio-postgres is faster (it supports pipelining; sqlx does not) but you lose compile-time query checking and have to hand-roll row-to-struct mapping.
- For Phase 1-3 the ergonomic win of sqlx outweighs the ~10-20% raw throughput edge of tokio-postgres. **If profiling shows persistence is the bottleneck, drop sqlx for tokio-postgres on the hottest paths** — the SQL stays the same.
- ([sqlx slower than tokio-postgres issue](https://github.com/launchbadge/sqlx/issues/2436))

**Why NOT an ORM (Diesel, SeaORM):**
- Player inventories, vassalage relationships, and battle logs have read patterns that benefit from **hand-written queries with JOINs and CTEs**.
- ORMs hide the SQL plan. For a million-entity world, you must read EXPLAIN plans.
- Raw SQL + sqlx macros = compile-time safety + zero ORM overhead. The right tradeoff.

```toml
sqlx = { version = "0.8", features = ["runtime-tokio", "postgres", "uuid", "json", "macros", "migrate", "chrono"] }
```

#### Hot state: Redis 7.x via `fred` 10.x

**Recommendation:** `fred 10.x` (latest), not `redis-rs` with `deadpool-redis`.

**Why fred:**
- **Native cluster support including live rebalancing.** Critical because the ECW worker topology will provoke Redis cluster reshapes.
- Built-in connection pool (round-robin) — no extra wrapper crate.
- Async-first, tokio-native, future-friendly.
- ([fred.rs README](https://github.com/azuqua/fred.rs); [Lib.rs page](https://lib.rs/crates/fred))

**Why not redis-rs + deadpool:** redis-rs is the "official" client and rock-solid. deadpool-redis adds cluster as an extension. But cluster behavior is bolted on — fred treats clustering as a first-class concern, which matters when you intentionally provoke topology changes.

```toml
fred = { version = "10", features = ["enable-rustls", "i-cluster"] }
```

#### Blob storage with distributed locks

**Recommendation:** **MinIO** (S3-compatible) + **Redis-based distributed locks** (Redlock pattern via fred).

- MinIO for the durable blob layer (player avatar customs, heraldry texture cache, world snapshots).
- The `rslock` crate (or fred's native Redlock helpers) for transactional cross-worker locks during entity transition between ECW nodes.
- **NOT etcd/Consul/Zookeeper:** Overkill. You don't need consensus for everything — just leases. Redlock is sufficient for entity-handoff locks and well-understood.

```toml
aws-sdk-s3 = "1"  # for MinIO via S3 API
rslock = "0.6"
```

### 1.5 Spatial Partitioning

| Layer | Recommendation | Why |
|---|---|---|
| Wide-area AoI (millions of mobile entities) | **Uniform flat grid hash** (custom; ~200 LOC) | O(1) update on entity move; trivially parallelizable; mismatches density but that's what Voronoi above it handles. Confirmed best practice in design doc Section 1. |
| Mid-range dense queries (battle sub-map, city) | **flecs queries with spatial relationship** | Already in the ECS — no extra data structure to keep coherent. |
| Static infrastructure k-NN | **kiddo 5.x ImmutableKdTree** | Castles, mines, shrines don't move. ImmutableKdTree is faster than the dynamic version and faster than rstar. Benchmarked at 1M+ nodes. ([kiddo docs](https://docs.rs/kiddo/latest/kiddo/)) |
| Variable-density 2D regions (per-realm) | **Quadtree** — recommend `nalgebra` + custom (or `quadtree-rs`) | rstar overkill (R*-tree is for rectangles, not points). Quadtree gives adaptive density per Azgaar cell. |
| Collision in tactical sub-map | **parry2d 0.17+** | The only mature 2D collision crate in Rust; same author as Rapier physics. |

**Voronoi partitioning for ECW load balancing:**

**Recommendation:** **voronoice 0.3+** (pure Rust Fortune's sweep).

- `voro_rs` is an FFI wrapper around C++ `voro++` — adds a C++ build dependency and cross-platform friction. Reject for production.
- voronoice is pure Rust, MIT-licensed, deterministic given the same input points. ([voronoice on crates.io](https://crates.io/crates/voronoice))
- The Voronoi diagram for load balancing recomputes only when worker load skews past threshold (every ~30s+), so performance is not the constraint — determinism and build simplicity are.

```toml
voronoice = "0.3"
parry2d = "0.17"
kiddo = "5"
```

### 1.6 Networking — QUIC + custom lockstep protocol

**Recommendation:** **quinn 0.11+** for QUIC transport; **build the lockstep framing yourself**.

**Why custom over Lightyear / Naia / GGRS:**

| Framework | Verdict |
|---|---|
| **Lightyear 0.26+** | Excellent library, but **Bevy-coupled**. ([Lightyear github](https://github.com/cBournhonesque/lightyear)) Our server is not Bevy. Could be evaluated for the *client* side, but coupling client networking to Bevy when the engine choice is Godot is a red flag. |
| **Naia** | Cross-engine but its replication model is property-diff oriented, not lockstep-input oriented. The design doc forbids continuous position replication — Naia's whole architecture is around it. |
| **GGRS** | Rollback netcode for fighting games, P2P-mesh. Not server-authoritative MMO. |
| **bevy_replicon** | Bevy-only and full-state replication. Wrong shape. |

The Marches' netcode is genuinely unusual: **transmit logical actions per tick, server confirms, clients simulate deterministically.** This is closer to RTS lockstep (StarCraft, Age of Empires) than to any modern MMO library. **Build it directly on quinn.**

- quinn for QUIC (built-in multiplexed streams + reliability options + low overhead vs TCP).
- Frame format: `bincode 2` for serialization (zero-copy where possible).
- Tick budget: 100-250ms per tick at strategic scale, 50ms in tactical sub-map.

```toml
quinn = "0.11"
bincode = "2"
```

**SPMC / lockless queues:**

- **crossbeam-channel** for the standard case (battle-tested, the de facto choice).
- **crossfire** if SPSC benchmarks show crossbeam as a bottleneck — crossfire is 6-7x faster on bounded SPSC at the cost of a smaller community. ([crossfire benchmark Jan 2026](https://github.com/frostyplanet/crossfire-rs/wiki/benchmark-v3.0.0-beta-2026%E2%80%9001%E2%80%9014))
- `crossbeam-queue::ArrayQueue` for the bounded MPMC case (e.g., per-worker ingress queue).

```toml
crossbeam = "0.8"
crossbeam-channel = "0.5"
# Optional, if profiling shows SPSC hot path:
crossfire = "3"
```

### 1.7 Determinism Primitives

**Recommendation:** Fixed-point math for anything that crosses the network/replay boundary.

- **`fixed` crate 1.x** for fixed-point numerics in simulation core (combat math, influence map decay, terrain modifiers).
- **`ordered-float`** for any float that must enter a `BTreeMap` or hash.
- **`rand_chacha`** as the seeded RNG (ChaCha8 is deterministic across platforms; `rand::thread_rng` is not).
- **Avoid f32/f64 in lockstep-critical paths.** Float drift across CPUs (Intel vs AMD vs ARM) is real and will break deterministic replay.

```toml
fixed = "1"
ordered-float = "4"
rand = "0.8"
rand_chacha = "0.3"
```

---

## 2. Client Stack — Godot 4.5 + gdext (Rust)

### 2.1 Engine Decision: **Godot 4.5, not Unity URP**

**Recommendation: Godot 4.5 with gdext for performance-critical client code.**

| Criterion | Godot 4.5 | Unity URP | Winner |
|---|---|---|---|
| Native 2D pipeline | Dedicated 2D renderer | "Fake 2D" in 3D space | **Godot** ([Sunstrike comparison](https://sunstrikestudios.com/en/blog/godot_vs_unity_in_2025/)) |
| 2D normal-map shaders | Built into `CanvasItem` (`NORMAL_MAP` slot) | Possible but bolted-on | **Godot** ([Godot canvas_item shader docs](https://docs.godotengine.org/en/stable/tutorials/shaders/shader_reference/canvas_item_shader.html)) |
| Native SVG support | SVG rasterized to texture at import (NanoSVG backend) | Vector Graphics package (still "experimental" as of 2026) | **Godot** |
| Rust integration | **gdext v0.5+** stable on Godot 4.2+ ([godot-rust](https://godot-rust.github.io/)) | Unity has no first-class Rust path; you'd FFI through C# native plugins | **Godot** |
| GPU instancing for 2D | `MultiMeshInstance2D` | Sprite Atlas + batching | Tie |
| Determinism alignment | Engine-side simulation easily replaced with server lockstep state | Unity's update loop fights you on this | **Godot** |
| Licensing | MIT, no royalty | Per-user/per-seat licensing in 2024+ | **Godot** |
| 4.5 release maturity | Released Sept 2025, 4.5.2 maintenance shipped 2026 | Stable | Tie |

**The deciding factors:**
1. **Determinism contract.** You will send authoritative server state to the client and let the client visualize/interpolate. Godot's loose decoupling between simulation and renderer makes this clean. Unity's MonoBehaviour update model fights you.
2. **gdext maturity is now sufficient.** v0.5 (2026) is stable on Godot 4.2+, the API is wide enough to do almost anything you could do in GDScript, and shared Rust types between client and server reduce protocol bugs. ([godot-rust March 2026 update](https://godot-rust.github.io/dev/march-2026-update/))
3. **Native SVG.** Godot rasterizes SVG at import time via NanoSVG; you can also reload SVGs at runtime. Unity's Vector Graphics package is still preview-tier in 2026.

**What about Unity?** Unity has better art tooling, broader asset store, and more mature shader graph. None of these matter for The Marches' minimalist token aesthetic. The art bar is *lower*, which means engine ergonomics matter more than artist throughput.

**Tradeoff to call out:** Godot's 2D renderer is excellent but it has fewer published-game datapoints at the scale you're targeting (thousands of animated tokens on screen). **Mitigation:** Phase 1 must include a renderer stress test — 10K animated tokens at 60fps on average hardware before you commit further.

### 2.2 Client-Side Rust via gdext

**Recommendation:** Use gdext for:
- Network protocol parsing (share types with server)
- Deterministic client-side prediction
- Heightmap/Azgaar import (already done server-side but useful for editor tools)

Use **GDScript** for:
- UI logic and signal wiring
- Scene composition
- Animation/timing glue

Use **GLSL shaders** (Godot's shader language is GLSL-ES dialect) for:
- Heraldry stamping (grayscale mask + RGB enamels)
- Postprocess weather (Perlin noise displacement)
- 2D normal-map dynamic lighting

**Avoid C#:** Adds a runtime (Mono/.NET), no shared types with the Rust server, no benefit you don't already get from gdext.

```toml
# Client Rust extension Cargo.toml
godot = "0.5"  # gdext
```

### 2.3 SVG / Heraldry Parsing (Client OR Server-Side Tooling)

**Recommendation:** **usvg 0.47+** for parsing, **resvg 0.47+** if you need server-side rasterization.

- usvg gives you a strongly-typed resolved SVG tree without the rendering dependency. ([usvg](https://crates.io/crates/usvg))
- resvg released 0.46 (Jan 2026) and 0.47 (Feb 2026) — actively maintained. ([resvg releases](https://docs.rs/crate/resvg/latest))
- Use case: parse Azgaar border SVGs server-side to extract polygon outlines for the influence-map subsystem; let Godot rasterize directly for client display.

```toml
usvg = "0.47"
resvg = "0.47"  # only if needed for server-side rendering
```

---

## 3. Map Pipeline (Azgaar Import)

| Input | Crate | Why |
|---|---|---|
| `Eryndor Full *.json` (entities/factions) | `serde_json 1` | Standard; Azgaar's schema is plain JSON. |
| `Eryndor Cells *.geojson` (cells) | `geojson 0.24` + `geo-types 0.7` | The georust ecosystem standard. `quick_collection` converts directly to `GeometryCollection`. ([geojson crate](https://crates.io/crates/geojson)) |
| `Eryndor Rivers *.geojson` (rivers) | Same as above | Same crate handles linestrings. |
| `Eryndor *.png` (heightmap) | `image 0.25` (with `png` feature) | Pure Rust PNG decode; performance on par with libpng. ([image-png](https://github.com/image-rs/image-png)) |
| `Eryndor *.svg` (borders) | `usvg 0.47` | Resolved SVG tree; trivial to walk for polygon extraction. |

**Critical implementation note from PROJECT.md:** Azgaar burg coordinates normalize via `x_rel = x_burg / graphWidth`. Apply this conversion at the geojson-ingest layer so all server-side coordinates are in normalized [0,1] space. This isolates the map-author tooling from the simulation coordinate system.

```toml
serde = { version = "1", features = ["derive"] }
serde_json = "1"
geojson = { version = "0.24", features = ["geo-types"] }
geo-types = "0.7"
geo = "0.29"
image = { version = "0.25", default-features = false, features = ["png"] }
usvg = "0.47"
```

---

## 4. Complete Cargo.toml Skeleton (Server)

```toml
[package]
name = "marches-server"
version = "0.1.0"
edition = "2021"

[dependencies]
# --- ECS ---
flecs_ecs = "0.1"  # ALPHA — pin tightly; fallback bevy_ecs = "0.17"

# --- Async runtime ---
tokio = { version = "1", features = ["full"] }
ractor = { version = "0.13", optional = true }  # only if you want supervised actor semantics

# --- Persistence ---
sqlx = { version = "0.8", features = ["runtime-tokio", "postgres", "uuid", "json", "macros", "migrate", "chrono"] }
fred = { version = "10", features = ["enable-rustls", "i-cluster"] }
aws-sdk-s3 = "1"  # MinIO blob storage
rslock = "0.6"   # Redis-based distributed locks

# --- Networking ---
quinn = "0.11"
rustls = "0.23"
bincode = "2"
serde = { version = "1", features = ["derive"] }

# --- Concurrency ---
crossbeam = "0.8"
crossbeam-channel = "0.5"
parking_lot = "0.12"  # faster Mutex/RwLock than std

# --- Determinism ---
fixed = "1"
ordered-float = "4"
rand = "0.8"
rand_chacha = "0.3"
uuid = { version = "1", features = ["v4", "v7", "serde"] }

# --- Spatial ---
kiddo = "5"
parry2d = "0.17"
voronoice = "0.3"

# --- Map ingestion ---
serde_json = "1"
geojson = { version = "0.24", features = ["geo-types"] }
geo-types = "0.7"
geo = "0.29"
image = { version = "0.25", default-features = false, features = ["png"] }
usvg = "0.47"

# --- Logging / observability ---
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter", "json"] }
metrics = "0.23"
metrics-exporter-prometheus = "0.15"

# --- Errors ---
thiserror = "1"
anyhow = "1"

[dev-dependencies]
criterion = { version = "0.5", features = ["html_reports"] }
proptest = "1"
```

---

## 5. What NOT to Use

| Avoid | Reason | Use Instead |
|---|---|---|
| **Lightyear** (server-side) | Bevy-coupled; our server is not Bevy | Custom lockstep on quinn |
| **Bastion** | Project stagnant since ~2022 | tokio + ractor |
| **Lunatic** | WASM sandbox cost on hot sim paths | Direct tokio worker processes |
| **Actix (as cluster framework)** | Single-node actor model only | Direct tokio worker processes |
| **Diesel** | Sync core; type-vomit errors; static-query bias | sqlx with raw SQL macros |
| **SeaORM** | Adds abstraction layer; hides plans | sqlx with raw SQL |
| **redis-rs + deadpool-redis** | Cluster support is bolted-on | fred (native cluster) |
| **voro_rs** | FFI to C++ voro++; build-pain on cross-platform | voronoice (pure Rust) |
| **rstar (R-tree)** | Better for rectangles; overkill for our point queries | kiddo (k-d tree) |
| **specs / Legion** | Both effectively abandoned | flecs_ecs or bevy_ecs |
| **f32/f64 in lockstep paths** | Float drift across CPUs breaks determinism | fixed-point via `fixed` crate |
| **`rand::thread_rng()`** | Non-deterministic seed | `rand_chacha::ChaCha8Rng` with explicit seed |
| **Unity URP** (engine choice) | "Fake 2D"; no first-class Rust; licensing risk | Godot 4.5 + gdext |
| **Unity Vector Graphics package** | Still preview-tier in 2026 | Godot native SVG / usvg server-side |
| **C# in Godot** | No shared types with Rust server; another runtime | gdext (Rust) + GDScript for UI |
| **Continuous position replication** | Forbidden by design doc | Lockstep input frames over quinn |
| **An ORM** (any) | Hides SQL plans at the scale we need to read them | sqlx with hand-written queries |

---

## 6. Stack Patterns by Variant

### If Phase 1 reveals flecs_ecs alpha is too unstable
- Swap to **bevy_ecs 0.17** (crate-only, not full Bevy engine).
- Lose: native relationships, less ergonomic queries.
- Gain: stability, better Rust ergonomics.
- Migration cost: ~moderate; the system fn signatures change but archetype semantics are identical.

### If 50v50 tactical sub-map needs full physics (not just position resolution)
- Add **Rapier2D 0.22+** (built on parry2d).
- Use only inside the tactical sub-map scope, never in macro sim.
- Determinism: Rapier supports `enhanced-determinism` feature flag — enable it.

### If load balancer Voronoi recomputation becomes a bottleneck
- voronoice gives a clean diagram; **persist** the previous frame's cell ownership and only recompute when load skew exceeds threshold.
- For incremental rebalancing, look at **CGAL bindings** (`cgal-rs`) only as a last resort — it's a C++ build.

### If client needs to reuse server's Rust types
- gdext lets you `#[derive(GodotClass)]` on Rust structs — share `Tick`, `EntityId`, `ActionFrame` etc. across both binaries.
- This is the single biggest reason to prefer gdext over GDScript for protocol code.

---

## 7. Version Compatibility Matrix (as of 2026-05-27)

| Package | Pinned | Tested With | Notes |
|---|---|---|---|
| `flecs_ecs` | 0.1.x (alpha) | Rust 1.78+ | API churn expected; pin exact patch version |
| `bevy_ecs` | 0.17.x | Rust 1.82+ | Fallback option |
| `tokio` | 1.46+ | Rust 1.78+ | Stable |
| `sqlx` | 0.8.x | PostgreSQL 14, 15, 16, 17 | Requires `cargo sqlx prepare` for offline builds |
| `fred` | 10.x | Redis 6.x, 7.x | Cluster mode tested on Redis 7.2+ |
| `quinn` | 0.11.x | rustls 0.23.x | Pin rustls version explicitly |
| `kiddo` | 5.x | Rust stable | `ImmutableKdTree` is in 4.x+ |
| `parry2d` | 0.17.x | nalgebra 0.33 | Pin nalgebra alongside |
| `image` | 0.25.x | Rust 1.75+ | Default features off; enable only what you need |
| `usvg` / `resvg` | 0.47.x | Rust 1.75+ | Released Feb 2026 |
| `geojson` | 0.24.x | `geo-types` 0.7.x | georust ecosystem versions move together |
| `gdext` (`godot`) | 0.5.x | Godot 4.2-4.5 | v0.5 announced 2026; check book compatibility matrix |
| Godot | 4.5.2 | — | Maintenance release shipped 2026 |

---

## 8. Confidence Summary

| Area | Confidence | Why |
|---|---|---|
| Server async + persistence (tokio, sqlx, fred) | **HIGH** | Industry standard, multiple independent confirmations |
| ECS choice (flecs vs bevy_ecs) | **MEDIUM-HIGH** | Both are credible; flecs_ecs alpha status is the risk |
| Networking transport (quinn + custom lockstep) | **HIGH** | quinn is mature; custom lockstep is well-understood pattern (RTS netcode) |
| Spatial crates (kiddo, parry2d, voronoice) | **HIGH** | All actively maintained, current versions verified |
| Client engine (Godot 4.5 + gdext) | **MEDIUM** | gdext v0.5 is recent; Godot's scale ceiling for 10K+ animated 2D tokens is unproven for this project — Phase 1 stress test required |
| Map ingestion crates | **HIGH** | georust ecosystem, image-rs, usvg all standard |
| ECW topology pattern | **MEDIUM** | The pattern is sound but it's custom-built on tokio; no battle-tested off-the-shelf alternative |
| Determinism approach | **MEDIUM-HIGH** | Fixed-point math + seeded RNG is the right answer but discipline-dependent |

---

## Sources

### Verified high-confidence
- [Flecs v4.0 announcement](https://ajmmertens.medium.com/flecs-v4-0-is-out-58e99e331888) — relationships, archetype model
- [Flecs-Rust on GitHub (Indra-db)](https://github.com/Indra-db/Flecs-Rust) — active Rust binding
- [Bevy 0.17 release notes](https://bevy.org/news/bevy-0-17/) — current ECS state
- [Bevy ECS 0.17.3 on docs.rs](https://docs.rs/crate/bevy_ecs/latest) — version verification
- [Lightyear on GitHub](https://github.com/cBournhonesque/lightyear) — Bevy-coupling confirmed
- [SQLx vs Diesel 2026 (byteiota)](https://byteiota.com/rust-orms-2026-sqlx-vs-diesel-vs-seaorm-comparison/) — async/perf comparison
- [SQLx pipelining issue #2436](https://github.com/launchbadge/sqlx/issues/2436) — known perf gap vs tokio-postgres
- [fred.rs](https://github.com/azuqua/fred.rs) — native Redis cluster support
- [kiddo k-d tree docs](https://docs.rs/kiddo/latest/kiddo/) — 1M+ entity benchmarks
- [rstar on GitHub](https://github.com/georust/rstar) — R*-tree implementation context
- [resvg/usvg on GitHub](https://github.com/linebender/resvg) — current SVG parsing
- [Godot 4.5 release coverage (Jettelly)](https://jettelly.com/blog/godot-4-5-new-update-new-features) — feature confirmation
- [Godot 4.5.2 maintenance](https://godotengine.org/article/maintenance-release-godot-4-5-2/) — release date verified
- [Godot canvas_item shaders](https://docs.godotengine.org/en/stable/tutorials/shaders/shader_reference/canvas_item_shader.html) — NORMAL_MAP support
- [gdext on GitHub](https://github.com/godot-rust/gdext) — maturity confirmation
- [godot-rust March 2026 update](https://godot-rust.github.io/dev/march-2026-update/) — v0.5 features
- [Godot vs Unity comparison 2026 (Sunstrike)](https://sunstrikestudios.com/en/blog/godot_vs_unity_in_2025/) — 2D pipeline architecture difference
- [geojson crate](https://crates.io/crates/geojson) — georust ecosystem
- [image-png on GitHub](https://github.com/image-rs/image-png) — performance characteristics
- [Crossfire benchmark 2026-01-14](https://github.com/frostyplanet/crossfire-rs/wiki/benchmark-v3.0.0-beta-2026%E2%80%9001%E2%80%9014) — SPSC/MPSC numbers
- [SpacetimeDB](https://spacetimedb.com/) — alternative architecture reference (rejected — see Anti-Pattern note below)

### Lower-confidence / inferred
- voronoice as preferred Voronoi crate — confirmed pure-Rust on crates.io but no formal benchmark vs voro_rs available
- ractor as supervision wrapper — credible but not stress-tested at MMO scale
- The specific decision to reject Lightyear hinges on the design doc's lockstep-only rule plus Lightyear's Bevy integration depth

### Notable rejection: SpacetimeDB
SpacetimeDB ([spacetimedb.com](https://spacetimedb.com/)) markets itself as "collapsing your backend into the database itself, with no servers or microservices." On paper it looks like a fit (BitCraft Online is the showcase title). **Rejected because:**
- The design doc mandates a custom ECW topology with Voronoi load balancing; SpacetimeDB is opinionated about its own actor model and would fight that.
- Vendor lock-in to a relatively new product (released ~2024).
- The persistence design (PostgreSQL cold + Redis hot + blob locks) is already specified and well-understood. SpacetimeDB would replace all three with its own opaque storage.
- For a solo/small team, vendor lock-in to a Rust framework you don't control is a much bigger risk than building on tokio + Postgres + Redis directly.

---

*Stack research for: The Marches — massive feudal MMO simulator*
*Researched: 2026-05-27*
