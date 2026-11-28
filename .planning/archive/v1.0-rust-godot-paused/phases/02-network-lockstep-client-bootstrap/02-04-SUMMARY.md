---
phase: 02-network-lockstep-client-bootstrap
plan: "04"
subsystem: networking/replay
tags: [replay, determinism, ci, multi-arch, ops-03, lockstep, tdd]
dependency_graph:
  requires:
    - server-sim/net/ingress (run_ingress — tap point for recorder)
    - server-sim/sim/determinism (world_hash FNV-1a — replay verification artifact)
    - shared-types/wire_protocol (ReplayFrame, ActionFrame, ClientAction)
  provides:
    - server-sim/net/replay (ReplayRecorder, ReplayRunner, run_replay, ReplayRecorderHandle)
    - .github/workflows/replay-determinism.yml (multi-arch CI gate OPS-03)
  affects:
    - server-sim/src/net/ingress.rs (run_ingress accepts optional ReplayRecorderHandle)
    - server-sim/src/net/server.rs (updated run_ingress call signature)
tech_stack:
  added: []
  patterns:
    - BufWriter<File> for synchronous replay file I/O (not async — replay writing is not hot path)
    - postcard length-prefixed frames (same framing as ingress wire protocol)
    - BTreeMap<arrived_at_tick, BTreeMap<client_id, Vec<ReplayFrame>>> for deterministic replay order (D-07)
    - FNV-1a world_hash as the byte-identical verification artifact (D-18)
    - Arc<Mutex<Option<ReplayRecorder>>> handle for shareable optional tap
    - GitHub Actions matrix [ubuntu-latest, ubuntu-24.04-arm] native runners
key_files:
  created:
    - .github/workflows/replay-determinism.yml
  modified:
    - server-sim/src/net/replay.rs
    - server-sim/src/net/ingress.rs
    - server-sim/src/net/server.rs
decisions:
  - run_ingress signature extended with client_id + optional ReplayRecorderHandle — avoids breaking server.rs accept path (None disables recording)
  - Recording errors logged via tracing::warn but never propagate to disrupt live ingress (T-02-15 accept disposition)
  - replay_determinism test manually pre-seeds the replay world to match the live run — create_seeded_world is a clean hook for future random-placement wiring (P3+)
  - world_hash.txt written as 16-char zero-padded hex for unambiguous cross-platform comparison in CI compare job
  - CI compare job uses shell string equality (not numeric) to avoid any platform-specific number formatting
  - QEMU fallback (uraimo/run-on-arch-action@v2) documented in YAML comment per D-19 discretion
metrics:
  duration: "~35 min"
  completed: "2026-05-29"
  tasks_completed: 2
  files_created: 1
  files_modified: 3
---

# Phase 2 Plan 4: Deterministic Replay System + Multi-Arch CI Summary

Single sentence: Deterministic replay system implemented with postcard-framed binary `.replay` files, FNV-1a world_hash footer verification, and a GitHub Actions CI matrix that runs the replay_determinism test on both x86_64 and ARM64 native runners, asserting byte-identical hashes or failing hard with a DESYNC message.

## What Was Built

### Task 1: Replay recorder + runner implementation

Replaced the `ReplayRecorder` stub in `server-sim/src/net/replay.rs` with a full implementation:

**ReplayRecorder:**
- `pub struct ReplayRecorder { file: BufWriter<std::fs::File> }` — synchronous buffered file writer
- `new(path)` — creates file, writes 16-byte header: `b"MCHREPLAY"` (9 bytes) + version=1 + tick_rate_hz=5 + 5 reserved zero bytes
- `record_frame(&ReplayFrame)` — serializes via `postcard::to_allocvec`, writes 4-byte big-endian length prefix + payload
- `finalize(world_hash: u64)` — writes 8-byte little-endian footer and flushes `BufWriter`

**ReplayRecorderHandle:**
- `pub struct ReplayRecorderHandle(pub Arc<Mutex<Option<ReplayRecorder>>>)` — clonable shareable tap
- `try_record()` — records frame; errors logged via `tracing::warn!`, never propagated
- `try_finalize()` — finalizes recorder; same error-safety contract

**ReplayRunner:**
- `pub struct ReplayRunner { frames: Vec<ReplayFrame>, expected_hash: u64 }` — loaded session
- `load(path)` — validates header (magic + version), reads all length-prefixed frames from remaining bytes minus last 8, parses footer as `u64::from_le_bytes`

**run_replay:**
- Groups frames into `BTreeMap<arrived_at_tick, BTreeMap<client_id, Vec<ReplayFrame>>>` for deterministic order (D-07)
- Applies `MoveToken` frames via `apply_replay_frame` (Attack/Ritual/Ping are no-ops in P2)
- Calls `world.progress()` then `world_hash(world, final_tick)` and returns the hash

**ingress.rs changes:**
- `run_ingress` now accepts `client_id: u16` and `recorder: Option<ReplayRecorderHandle>`
- Each deserialized ActionFrame is tapped into the recorder as `ReplayFrame { tick, client_id, action, arrived_at_tick }` before enqueueing

**server.rs changes:**
- Removed broken `let _recorder = ReplayRecorder;` reference (stub was a unit struct; now it has fields)
- Updated `run_ingress` call to pass `(recv, ingress_queue, client_id.0, None)` — recording disabled in default server path

**TDD tests (6 pass):**
1. `recorder_writes_correct_header` — magic, version, tick_rate_hz, reserved zeroes
2. `recorder_appends_length_prefixed_frame` — 4-byte BE length + deserializable payload
3. `recorder_finalize_writes_le_footer` — `0xDEAD_BEEF_CAFE_1234` round-trips via LE bytes
4. `runner_load_reads_frames_and_hash` — 2 frames + expected_hash loaded correctly
5. `run_replay_matches_live_run_hash` — identical world state produces identical world_hash
6. `run_replay_deterministic_across_two_runs` — two independent runs produce identical hash

### Task 2: replay_determinism integration test + multi-arch CI workflow

**replay_determinism test:**
- Scenario: seed 42, 2 entities at cells 1000/2000, MoveToken frames at tick 4 (→1001/2001) and tick 12 (→1002/2002)
- Records `.replay` file to `std::env::temp_dir() / "test_replay.replay"`
- Replays from same initial state, asserts `live_hash == replay_hash == runner.expected_hash`
- Writes `world_hash.txt` (hex-encoded `u64`) to `std::env::current_dir()` for CI artifact upload
- Verifies file was written and contains the expected content
- Passes with `--nocapture` producing `replay_determinism: world_hash = 46a627d42c4050cc`

**GitHub Actions CI workflow (`.github/workflows/replay-determinism.yml`):**
- `on: [push, pull_request]`
- `jobs.replay` matrix: `os: [ubuntu-latest, ubuntu-24.04-arm]` — native ARM64 runner (free for public repos as of Feb 2025, D-19)
- Steps: `actions/checkout@v4` → `dtolnay/rust-toolchain@stable` → `actions/cache@v4` → `cargo build --release -p server-sim` → `cargo test --release -p server-sim -- replay_determinism --nocapture` → verify `world_hash.txt` → `actions/upload-artifact@v4` with name `world-hash-${{ matrix.os }}`
- `jobs.compare` (needs: replay): downloads both artifacts, asserts `$X86_HASH == $ARM_HASH`, exits 1 with `DESYNC: x86=... arm=...` on mismatch (T-02-16 hard failure)
- Top-of-file comment documents ARM runner free status and QEMU fallback (`uraimo/run-on-arch-action@v2 arch: aarch64`)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] server.rs referenced ReplayRecorder as a unit struct**
- **Found during:** Task 1 (cargo build)
- **Issue:** `let _recorder = ReplayRecorder;` in `handle_connection()` treated `ReplayRecorder` as a unit struct (the stub). After replacing with the full struct with fields, this line failed to compile.
- **Fix:** Removed the `_recorder` line entirely (it was a placeholder from Plan 01 stub). Updated `run_ingress` call to pass the new `client_id` and `recorder` parameters.
- **Files modified:** `server-sim/src/net/server.rs`
- **Commit:** ecccd04

**2. [Rule 1 - Bug] Doctest used undefined `some_world_hash` identifier**
- **Found during:** Task 1 (cargo test -- replay)
- **Issue:** The doc example for `ReplayRecorder` called `rec.finalize(some_world_hash)` where `some_world_hash` was never defined. This failed the doctest.
- **Fix:** Replaced with a concrete literal `0xDEAD_BEEF_0000_0001u64`.
- **Files modified:** `server-sim/src/net/replay.rs`
- **Commit:** ecccd04

## Threat Model Implementation

| Threat ID | Status |
|-----------|--------|
| T-02-15 | Implemented: replay.rs module doc states "Replay files are NOT authenticated — tampering is detected by hash mismatch at replay time, not prevented." Footer world_hash is the detection artifact. |
| T-02-16 | Implemented: compare job uses `exit 1` with explicit `DESYNC: x86=... arm=...` message — hard failure, not log-only. |
| T-02-17 | Accept: replay.rs module doc states "Replay files contain raw ActionFrames (cell IDs, entity IDs). No PII, no passwords. Replay files are world-geometry-only data." |
| T-02-18 | Accept: ubuntu-24.04-arm is same ephemeral-VM trust model as ubuntu-latest. Documented in YAML comment. |

## Known Stubs

| Stub | File | Reason |
|------|------|--------|
| `create_seeded_world` ignores seed | `server-sim/src/net/replay.rs` | P2: world starts empty; seed reserved for future random entity placement (P3+). Replay test pre-seeds entities manually for determinism. |
| Recording disabled in production server path | `server-sim/src/net/server.rs` | `run_ingress(..., None)` — replay tap must be explicitly enabled. Wiring the path/config to enable recording at runtime is P3 ops tooling. |

## Verification

- `cargo test --package server-sim --lib`: 67 passed, 0 failed, 1 ignored
- `cargo test --package server-sim -- replay_determinism --nocapture` (run from `server-sim/`): PASS, writes `world_hash.txt = 46a627d42c4050cc`
- `cargo build --package server-sim`: 0 errors, 7 pre-existing warnings (dead code in azgaar_json.rs — out of scope)
- `.github/workflows/replay-determinism.yml` exists, contains `ubuntu-24.04-arm` matrix, `world-hash-${{ matrix.os }}` artifact, compare job with `exit 1` on mismatch
- No HashMap import in `server-sim/src/net/replay.rs` — only BTreeMap (D-07)
- FNV-1a world_hash footer: 8 bytes LE u64 (test 3 confirms)
- Byte-identical replay: Test 5 + Test 6 + replay_determinism all assert hash equality

## Self-Check: PASSED

- server-sim/src/net/replay.rs: EXISTS — contains ReplayRecorder, ReplayRunner, run_replay, ReplayRecorderHandle
- .github/workflows/replay-determinism.yml: EXISTS — matrix [ubuntu-latest, ubuntu-24.04-arm], compare job with exit 1
- Commits: ecccd04 (Task 1 — recorder + runner + ingress tap), 47a208e (Task 2 — integration test + CI workflow)
- 67 lib tests pass (no regressions from prior plans)
- world_hash.txt written and verified by replay_determinism test
