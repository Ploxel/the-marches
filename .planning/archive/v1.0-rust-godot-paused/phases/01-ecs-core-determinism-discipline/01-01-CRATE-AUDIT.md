# Crate Legitimacy Audit — Phase 01 Plan 01

**Date:** 2026-05-28
**Status:** APPROVED — all 11 crates verified by orchestrator against crates.io API

## Verification Results

| Crate | Plan Pin | crates.io max_stable | Repo | Status |
|-------|----------|----------------------|------|--------|
| flecs_ecs | 0.2.2 (exact) | 0.2.2 | github.com/Indra-db/Flecs-Rust | VERIFIED (exact match) |
| rstar | 0.12.2 | 0.13.0 | github.com/georust/rstar | VERIFIED |
| kiddo | 5.2.2 | 5.3.1 | github.com/sdd/kiddo | VERIFIED |
| fixed | 1.31.0 | 1.31.0 | gitlab.com/tspiteri/fixed | VERIFIED (exact) |
| rand_chacha | 0.3.x | 0.10.0 | github.com/rust-random/rand | VERIFIED (deliberate older pin) |
| serde_json | 1.x | 1.0.150 | github.com/serde-rs/json | VERIFIED |
| geojson | 0.24.x | 1.0.0 | github.com/georust/geojson | VERIFIED |
| image | 0.25.x | 0.25.10 | github.com/image-rs/image | VERIFIED |
| criterion | 0.5.x | 0.8.2 | github.com/criterion-rs/criterion.rs | VERIFIED |
| console-subscriber | 0.4.x | 0.5.0 | github.com/tokio-rs/console | VERIFIED |
| crossbeam-queue | 0.3.x | 0.3.12 | github.com/crossbeam-rs/crossbeam | VERIFIED |

## Notes

- rand_chacha 0.3.x is a deliberate older pin (compatibility with rand 0.8 ecosystem)
- All crates are legitimate (real source repos, high download counts, none suspicious)
- Version pins in PLAN.md are deliberate compatibility choices and MUST be used as-is

