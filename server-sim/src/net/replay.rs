//! Deterministic replay recorder and runner (OPS-03).
//!
//! # Replay file format (from RESEARCH.md Pattern 8)
//!
//! ```text
//! [header: 16 bytes]
//!   magic: b"MCHREPLAY" (9 bytes)
//!   version: u8 (1)
//!   tick_rate_hz: u8 (5)
//!   reserved: 5 bytes zeroed
//! [frames: repeated, zero or more]
//!   length: u32 (big-endian)
//!   frame: postcard-serialized ReplayFrame
//! [footer: 8 bytes]
//!   final_world_hash: u64 (little-endian)
//! ```
//!
//! # Security notes (T-02-15)
//!
//! Replay files are NOT authenticated — tampering is detected by hash mismatch
//! at replay time, not prevented. A tampered file produces a different `world_hash()`
//! on replay, which the caller must compare against `runner.expected_hash`.
//!
//! Replay files contain raw ActionFrames (cell IDs, entity IDs). No PII, no passwords.
//! Replay files are world-geometry-only data (T-02-17 — accept).
//!
//! # Determinism guarantee
//!
//! The replay runner feeds frames sorted by `arrived_at_tick` then by `client_id`
//! (BTreeMap discipline, D-07). This guarantees that replaying the same frame log
//! produces the same `world_hash()` regardless of OS scheduling or network jitter.
//!
//! `world_hash()` uses FNV-1a via `DetHasher` (not `DefaultHasher` which is randomly
//! seeded per process). The footer stores the hash from the live run; the runner
//! recomputes it and the caller asserts equality.

use std::collections::BTreeMap;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};

use flecs_ecs::prelude::*;
use shared_types::entity_id::EntityId;
use shared_types::wire_protocol::{ClientAction, ReplayFrame};

use crate::ecs_components::CellId as CellIdComponent;
use crate::sim::determinism::world_hash;

// ---------------------------------------------------------------------------
// Replay file format limits (WR-06)
// ---------------------------------------------------------------------------

/// Maximum size (bytes) of a `.replay` file `ReplayRunner::load` will accept.
///
/// WR-06: Replay files are unauthenticated (T-02-15). A crafted oversized file
/// could OOM the process before any hash check runs. Cap the total file size to
/// a generous-but-bounded 64 MiB.
pub const MAX_REPLAY_FILE_BYTES: u64 = 64 * 1024 * 1024;

/// Maximum number of frames a single `.replay` file may contain (WR-06).
pub const MAX_REPLAY_FRAMES: usize = 1_000_000;

/// Maximum payload length (bytes) of a single replay frame (WR-06).
///
/// Mirrors the network ingress bound (`ingress::MAX_FRAME_LEN`).
pub const MAX_REPLAY_FRAME_LEN: usize = 4096;

// ---------------------------------------------------------------------------
// File format constants
// ---------------------------------------------------------------------------

/// Replay file magic bytes (9 bytes).
const MAGIC: &[u8; 9] = b"MCHREPLAY";

/// Replay file format version.
const VERSION: u8 = 1;

/// Tick rate stored in the header (informational — does not affect replay logic).
const TICK_RATE_HZ: u8 = 5;

// ---------------------------------------------------------------------------
// ReplayRecorder
// ---------------------------------------------------------------------------

/// Records every received ActionFrame to a `.replay` binary file.
///
/// Format: 16-byte header + repeated length-prefixed postcard frames + 8-byte
/// little-endian `world_hash` footer.
///
/// # Usage
///
/// ```no_run
/// # use server_sim::net::replay::ReplayRecorder;
/// # use std::path::Path;
/// let mut rec = ReplayRecorder::new(Path::new("run.replay")).unwrap();
/// // ... for each incoming frame: rec.record_frame(&frame).unwrap();
/// rec.finalize(0xDEAD_BEEF_0000_0001u64).unwrap();
/// ```
pub struct ReplayRecorder {
    file: BufWriter<std::fs::File>,
}

impl ReplayRecorder {
    /// Open `path` for write and write the 16-byte file header.
    ///
    /// Header layout:
    /// - bytes 0–8: `b"MCHREPLAY"` (magic, 9 bytes)
    /// - byte 9: version = 1
    /// - byte 10: tick_rate_hz = 5
    /// - bytes 11–15: reserved zeroes (5 bytes)
    pub fn new(path: &Path) -> anyhow::Result<Self> {
        let file = std::fs::File::create(path)?;
        let mut writer = BufWriter::new(file);

        // Write 16-byte header.
        writer.write_all(MAGIC)?; // 9 bytes
        writer.write_all(&[VERSION])?; // 1 byte
        writer.write_all(&[TICK_RATE_HZ])?; // 1 byte
        writer.write_all(&[0u8; 5])?; // 5 reserved bytes

        Ok(Self { file: writer })
    }

    /// Serialize `frame` via postcard and append it as a length-prefixed record.
    ///
    /// Format: 4-byte big-endian length prefix + postcard payload.
    pub fn record_frame(&mut self, frame: &ReplayFrame) -> anyhow::Result<()> {
        let payload = postcard::to_allocvec(frame)?;
        let len = payload.len() as u32;
        self.file.write_all(&len.to_be_bytes())?;
        self.file.write_all(&payload)?;
        Ok(())
    }

    /// Write the 8-byte little-endian world_hash footer and flush the buffer.
    ///
    /// Must be called exactly once, after all frames have been recorded.
    pub fn finalize(&mut self, hash: u64) -> anyhow::Result<()> {
        self.file.write_all(&hash.to_le_bytes())?;
        self.file.flush()?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// ReplayRecorderHandle — shareable, optional recorder tap
// ---------------------------------------------------------------------------

/// A clonable, thread-safe handle to an optional `ReplayRecorder`.
///
/// Pass this to `run_ingress` to tap every received `ActionFrame` into a replay
/// file. Use `None` inside the `Option` to disable recording without changing
/// the ingress function signature.
#[derive(Clone)]
pub struct ReplayRecorderHandle(pub Arc<Mutex<Option<ReplayRecorder>>>);

impl ReplayRecorderHandle {
    /// Create a handle wrapping the given recorder (recording enabled).
    pub fn new(recorder: ReplayRecorder) -> Self {
        Self(Arc::new(Mutex::new(Some(recorder))))
    }

    /// Create a handle with no recorder (recording disabled).
    pub fn disabled() -> Self {
        Self(Arc::new(Mutex::new(None)))
    }

    /// Record a frame if recording is enabled. Errors are logged but not propagated
    /// so that a recording failure never disrupts the live ingress path.
    pub fn try_record(&self, frame: &ReplayFrame) {
        if let Ok(mut guard) = self.0.lock() {
            if let Some(ref mut rec) = *guard {
                if let Err(e) = rec.record_frame(frame) {
                    tracing::warn!(err = %e, "replay recorder: failed to record frame");
                }
            }
        }
    }

    /// Finalize the replay file with the given `world_hash`.
    /// No-op if recording is disabled.
    pub fn try_finalize(&self, hash: u64) {
        if let Ok(mut guard) = self.0.lock() {
            if let Some(ref mut rec) = *guard {
                if let Err(e) = rec.finalize(hash) {
                    tracing::warn!(err = %e, "replay recorder: failed to finalize");
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// ReplayRunner
// ---------------------------------------------------------------------------

/// Reads a `.replay` file written by `ReplayRecorder` and holds the frame list
/// plus the expected `world_hash` footer for verification.
pub struct ReplayRunner {
    /// All frames loaded from the file, in file order.
    pub frames: Vec<ReplayFrame>,
    /// The `world_hash` stored in the file footer by the live run.
    pub expected_hash: u64,
}

impl ReplayRunner {
    /// Read and validate a `.replay` file.
    ///
    /// Validates the 16-byte header (magic + version). Reads all length-prefixed
    /// frames. Reads the 8-byte little-endian footer as `expected_hash`.
    ///
    /// # Errors
    ///
    /// Returns an error if the file cannot be opened, the magic is wrong, the
    /// version is not 1, a frame cannot be deserialized, or the file is truncated.
    pub fn load(path: &Path) -> anyhow::Result<Self> {
        let file = std::fs::File::open(path)?;

        // WR-06: reject oversized replay files before reading them into memory.
        let file_len = file.metadata()?.len();
        if file_len > MAX_REPLAY_FILE_BYTES {
            return Err(anyhow::anyhow!(
                "replay file too large: {} bytes exceeds MAX_REPLAY_FILE_BYTES {} (WR-06)",
                file_len,
                MAX_REPLAY_FILE_BYTES
            ));
        }

        let mut reader = BufReader::new(file);

        // --- Read and validate 16-byte header ---
        let mut magic_buf = [0u8; 9];
        reader.read_exact(&mut magic_buf)?;
        if &magic_buf != MAGIC {
            return Err(anyhow::anyhow!(
                "replay file magic mismatch: expected {:?}, got {:?}",
                MAGIC,
                magic_buf
            ));
        }

        let mut version_buf = [0u8; 1];
        reader.read_exact(&mut version_buf)?;
        if version_buf[0] != VERSION {
            return Err(anyhow::anyhow!(
                "replay file version mismatch: expected {}, got {}",
                VERSION,
                version_buf[0]
            ));
        }

        // Read tick_rate_hz + reserved (6 bytes) to advance past the header.
        let mut rest_header = [0u8; 6];
        reader.read_exact(&mut rest_header)?;

        // --- Read frames until only 8 bytes remain (footer) ---
        // Strategy: read all remaining bytes then split off the last 8.
        let mut remainder: Vec<u8> = Vec::new();
        reader.read_to_end(&mut remainder)?;

        if remainder.len() < 8 {
            return Err(anyhow::anyhow!(
                "replay file too short — missing 8-byte footer (got {} trailing bytes)",
                remainder.len()
            ));
        }

        let footer_start = remainder.len() - 8;
        let frames_data = &remainder[..footer_start];
        let footer_bytes: [u8; 8] = remainder[footer_start..].try_into().unwrap();
        let expected_hash = u64::from_le_bytes(footer_bytes);

        // --- Parse length-prefixed frames ---
        let mut frames: Vec<ReplayFrame> = Vec::new();
        let mut cursor = 0usize;

        while cursor < frames_data.len() {
            if cursor + 4 > frames_data.len() {
                return Err(anyhow::anyhow!(
                    "replay file: truncated frame length prefix at offset {}",
                    cursor
                ));
            }
            let len_bytes: [u8; 4] = frames_data[cursor..cursor + 4].try_into().unwrap();
            let len = u32::from_be_bytes(len_bytes) as usize;
            cursor += 4;

            // WR-06: reject zero-length and oversized frames (mirrors network bound).
            if len == 0 {
                return Err(anyhow::anyhow!(
                    "replay file: zero-length frame at offset {} (WR-06)",
                    cursor - 4
                ));
            }
            if len > MAX_REPLAY_FRAME_LEN {
                return Err(anyhow::anyhow!(
                    "replay file: frame length {} exceeds MAX_REPLAY_FRAME_LEN {} (WR-06)",
                    len,
                    MAX_REPLAY_FRAME_LEN
                ));
            }
            if frames.len() >= MAX_REPLAY_FRAMES {
                return Err(anyhow::anyhow!(
                    "replay file: frame count exceeds MAX_REPLAY_FRAMES {} (WR-06)",
                    MAX_REPLAY_FRAMES
                ));
            }

            if cursor + len > frames_data.len() {
                return Err(anyhow::anyhow!(
                    "replay file: truncated frame payload at offset {} (need {} bytes)",
                    cursor,
                    len
                ));
            }
            let payload = &frames_data[cursor..cursor + len];
            let frame: ReplayFrame = postcard::from_bytes(payload)?;
            frames.push(frame);
            cursor += len;
        }

        Ok(Self {
            frames,
            expected_hash,
        })
    }
}

// ---------------------------------------------------------------------------
// run_replay — the deterministic replay function
// ---------------------------------------------------------------------------

/// Description of one entity present in the world at the start of a replay.
///
/// To reproduce a live run byte-for-byte, the replay world must start from the
/// same initial entity set (same logical `EntityId`s at the same cells) the live
/// run started from. The recorded `.replay` file only stores client *actions*,
/// not the initial world, so the caller supplies the initial state here.
#[derive(Debug, Clone, Copy)]
pub struct InitialEntity {
    /// Logical (shared-types) entity id — matches the `entity_id` in MoveToken frames.
    pub entity_id: EntityId,
    /// The entity's starting `CellId`.
    pub cell: u32,
}

/// Replay a recorded session and return the computed `world_hash`.
///
/// Creates a fresh flecs `World` seeded with `initial_entities`, then applies each
/// frame from `runner.frames` through the **exact same mutation logic the live run
/// uses** (entity resolved by `entity_id`, CR-01). Frames are processed in
/// per-tick order (`arrived_at_tick`, tie-broken by `client_id`, BTreeMap
/// discipline D-07), and `world.progress()` is called once per tick across the
/// whole tick span (WR-02), mirroring `tick.rs::execute_tick`.
///
/// After replay, calls `world_hash(world, final_tick)` and returns it. The caller
/// should compare the return value to `runner.expected_hash` to verify
/// byte-identical determinism (D-19).
///
/// # Arguments
///
/// * `runner` — Loaded replay session from `ReplayRunner::load()`.
/// * `world_seed` — Seed reserved for future random world init (unused in P2; the
///   initial state is supplied explicitly via `initial_entities`).
/// * `initial_entities` — The world's starting entities, matching the live run.
///
/// # No floats in sim path
///
/// Only integer components are mutated here (CellId as u32). The world_hash
/// covers only integer/fixed-point components (see determinism.rs).
pub fn run_replay(
    runner: &ReplayRunner,
    world_seed: u64,
    initial_entities: &[InitialEntity],
) -> anyhow::Result<u64> {
    let (world, flecs_ids) = create_seeded_world(world_seed, initial_entities);

    // Group frames by arrived_at_tick, then by client_id for determinism.
    // BTreeMap<arrived_at_tick, BTreeMap<client_id, Vec<ReplayFrame>>>
    let mut tick_map: BTreeMap<u32, BTreeMap<u16, Vec<ReplayFrame>>> = BTreeMap::new();

    for frame in &runner.frames {
        tick_map
            .entry(frame.arrived_at_tick)
            .or_default()
            .entry(frame.client_id)
            .or_default()
            .push(frame.clone());
    }

    // Determine the final tick (highest arrived_at_tick seen, or 0 if no frames).
    let final_tick = tick_map.keys().copied().max().unwrap_or(0);

    // WR-02: iterate every tick from 0..=final_tick, applying that tick's frames
    // (if any) and then calling world.progress() once per tick — mirroring the
    // structure of the live run in execute_tick. This guarantees the replay sees
    // the same per-tick progression the live run did, so any future per-tick
    // system reacts identically.
    for tick in 0..=final_tick {
        if let Some(clients) = tick_map.get(&tick) {
            for frames in clients.values() {
                for frame in frames {
                    apply_replay_frame(&world, frame, &flecs_ids);
                }
            }
        }
        world.progress();
    }

    let hash = world_hash(&world, final_tick as u64);
    Ok(hash)
}

/// Create a deterministic fresh world seeded with `initial_entities`.
///
/// Returns the world plus an `EntityId -> raw flecs id` map so the replay path
/// can resolve the exact entity for each `MoveToken` (CR-01), exactly as the live
/// path does via `NetworkState.entity_flecs_ids`.
///
/// `seed` is reserved for future random world init; currently unused.
fn create_seeded_world(
    seed: u64,
    initial_entities: &[InitialEntity],
) -> (World, BTreeMap<EntityId, u64>) {
    let _ = seed; // reserved for future random entity placement.
    let world = World::new();
    let mut flecs_ids: BTreeMap<EntityId, u64> = BTreeMap::new();

    for ent in initial_entities {
        let e = world.entity();
        e.set(CellIdComponent(ent.cell));
        flecs_ids.insert(ent.entity_id, e.id().0);
    }

    (world, flecs_ids)
}

/// Apply a single `ReplayFrame` to the world using the same entity-resolution
/// logic as the live path (`tick.rs::validate_and_apply_frame`).
///
/// Only `MoveToken` actions have ECS effects in P2. Attack/Ritual/Ping are
/// no-ops for replay (same as the live run).
///
/// CR-01/WR-09: the entity is resolved by its exact `entity_id` via `flecs_ids`
/// and exactly one entity is moved — never "all entities in `from_cell`". Both
/// `from_cell` and `to_cell` are bound in the single outer pattern.
///
/// No ownership validation is performed in replay mode — the live run already
/// validated these frames at ingress. Replay assumes the recorded frames are
/// valid inputs.
fn apply_replay_frame(world: &World, frame: &ReplayFrame, flecs_ids: &BTreeMap<EntityId, u64>) {
    match &frame.action {
        ClientAction::MoveToken {
            entity_id,
            from_cell: _from_cell,
            to_cell,
        } => {
            // Resolve the exact entity by its logical id, mirroring the live path.
            let Some(&raw) = flecs_ids.get(entity_id) else {
                // Entity not part of the seeded initial state — skip (the live
                // path likewise rejects unknown entities).
                return;
            };
            let e = world.entity_from_id(Entity::from(raw));
            e.set(CellIdComponent(*to_cell));
        }

        ClientAction::Attack { .. }
        | ClientAction::Ritual { .. }
        | ClientAction::Ping
        | ClientAction::ManifestRequest(_)
        | ClientAction::CharacterCreate(_)
        | ClientAction::RequestNameSuggestions(_) => {
            // Not wired in the replay path — ManifestRequest and character-creation
            // actions are routed at ingress time and never recorded as replay frames.
        }
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use flecs_ecs::prelude::*;
    use shared_types::entity_id::EntityId;
    use shared_types::wire_protocol::{ClientAction, ReplayFrame};

    use super::*;
    use crate::ecs_components::CellId as CellIdComponent;
    use crate::sim::determinism::world_hash;

    /// Returns a temp path for test replay files.
    fn temp_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(name)
    }

    // ---------------------------------------------------------------------------
    // Test 1: ReplayRecorder::new creates a file with the correct 16-byte header
    // ---------------------------------------------------------------------------

    #[test]
    fn recorder_writes_correct_header() {
        let path = temp_path("test_header.replay");
        let rec = ReplayRecorder::new(&path).expect("recorder should create file");
        // Finalize immediately with a dummy hash to flush.
        let mut rec = rec;
        rec.finalize(0).expect("finalize should succeed");

        let data = std::fs::read(&path).expect("should read written file");
        assert!(
            data.len() >= 16,
            "file should be at least 16 bytes (header) + 8 (footer)"
        );

        // Check magic.
        assert_eq!(&data[0..9], b"MCHREPLAY", "magic bytes must match");
        // Check version.
        assert_eq!(data[9], 1, "version must be 1");
        // Check tick_rate_hz.
        assert_eq!(data[10], 5, "tick_rate_hz must be 5");
        // Check reserved bytes are zero.
        assert_eq!(&data[11..16], &[0u8; 5], "reserved bytes must be zero");
    }

    // ---------------------------------------------------------------------------
    // Test 2: record_frame appends a length-prefixed postcard frame
    // ---------------------------------------------------------------------------

    #[test]
    fn recorder_appends_length_prefixed_frame() {
        let path = temp_path("test_frame.replay");
        let mut rec = ReplayRecorder::new(&path).expect("recorder should create");

        let frame = ReplayFrame {
            tick: 1,
            client_id: 42,
            action: ClientAction::Ping,
            arrived_at_tick: 2,
        };

        rec.record_frame(&frame).expect("record_frame should succeed");
        rec.finalize(0).expect("finalize should succeed");

        let data = std::fs::read(&path).expect("should read file");

        // After the 16-byte header, the next 4 bytes are the frame length.
        let len_bytes: [u8; 4] = data[16..20].try_into().unwrap();
        let frame_len = u32::from_be_bytes(len_bytes) as usize;

        assert!(frame_len > 0, "frame length must be non-zero");

        // The payload after the length prefix should deserialize back to our frame.
        let payload = &data[20..20 + frame_len];
        let decoded: ReplayFrame = postcard::from_bytes(payload).expect("should deserialize");

        assert_eq!(decoded.tick, 1);
        assert_eq!(decoded.client_id, 42);
        assert!(matches!(decoded.action, ClientAction::Ping));
        assert_eq!(decoded.arrived_at_tick, 2);
    }

    // ---------------------------------------------------------------------------
    // Test 3: finalize writes an 8-byte little-endian footer
    // ---------------------------------------------------------------------------

    #[test]
    fn recorder_finalize_writes_le_footer() {
        let path = temp_path("test_footer.replay");
        let mut rec = ReplayRecorder::new(&path).expect("recorder should create");

        let test_hash: u64 = 0xDEAD_BEEF_CAFE_1234;
        rec.finalize(test_hash).expect("finalize should succeed");

        let data = std::fs::read(&path).expect("should read file");

        // Footer is the last 8 bytes.
        assert!(data.len() >= 24, "file should have at least header + footer");
        let footer_bytes: [u8; 8] = data[data.len() - 8..].try_into().unwrap();
        let stored_hash = u64::from_le_bytes(footer_bytes);

        assert_eq!(
            stored_hash, test_hash,
            "stored footer hash must equal the value passed to finalize()"
        );
    }

    // ---------------------------------------------------------------------------
    // Test 4: ReplayRunner::load reads the frame list and expected_hash correctly
    // ---------------------------------------------------------------------------

    #[test]
    fn runner_load_reads_frames_and_hash() {
        let path = temp_path("test_roundtrip.replay");
        let mut rec = ReplayRecorder::new(&path).expect("recorder should create");

        let frame1 = ReplayFrame {
            tick: 5,
            client_id: 1,
            action: ClientAction::MoveToken {
                entity_id: EntityId(0x0001_0000_0000_0001),
                from_cell: 100,
                to_cell: 101,
            },
            arrived_at_tick: 5,
        };
        let frame2 = ReplayFrame {
            tick: 10,
            client_id: 2,
            action: ClientAction::Ping,
            arrived_at_tick: 10,
        };

        rec.record_frame(&frame1).expect("record frame1");
        rec.record_frame(&frame2).expect("record frame2");

        let expected_hash: u64 = 0xABCD_EF01_2345_6789;
        rec.finalize(expected_hash).expect("finalize");

        // Load and verify.
        let runner = ReplayRunner::load(&path).expect("load should succeed");

        assert_eq!(runner.frames.len(), 2, "should have 2 frames");
        assert_eq!(runner.expected_hash, expected_hash);

        assert_eq!(runner.frames[0].tick, 5);
        assert_eq!(runner.frames[0].client_id, 1);
        assert_eq!(runner.frames[1].tick, 10);
        assert!(matches!(runner.frames[1].action, ClientAction::Ping));
    }

    // ---------------------------------------------------------------------------
    // Test 5: run_replay produces the same world_hash as a fresh live run
    //         for a deterministic scenario with 2 MoveToken frames.
    // ---------------------------------------------------------------------------

    #[test]
    fn run_replay_matches_live_run_hash() {
        // Two entities each starting at a unique cell.
        let ent1 = EntityId(0x0001_0000_0000_0001);
        let ent2 = EntityId(0x0001_0000_0000_0002);
        let initial = [
            InitialEntity {
                entity_id: ent1,
                cell: 100,
            },
            InitialEntity {
                entity_id: ent2,
                cell: 200,
            },
        ];

        // --- Live run: build the world the SAME way run_replay does, applying
        // frames at arrived_at_tick == 0 and progressing once per tick. ---
        let live_hash = {
            let world = World::new();
            let e1 = world.entity();
            e1.set(CellIdComponent(100));
            let e2 = world.entity();
            e2.set(CellIdComponent(200));
            // Tick 0: apply both moves, then progress.
            e1.set(CellIdComponent(110));
            e2.set(CellIdComponent(210));
            world.progress();
            world_hash(&world, 0)
        };

        // --- Record a replay file ---
        let path = temp_path("test_live_replay.replay");
        let mut rec = ReplayRecorder::new(&path).expect("recorder");

        rec.record_frame(&ReplayFrame {
            tick: 0,
            client_id: 1,
            action: ClientAction::MoveToken {
                entity_id: ent1,
                from_cell: 100,
                to_cell: 110,
            },
            arrived_at_tick: 0,
        })
        .expect("record frame1");
        rec.record_frame(&ReplayFrame {
            tick: 0,
            client_id: 2,
            action: ClientAction::MoveToken {
                entity_id: ent2,
                from_cell: 200,
                to_cell: 210,
            },
            arrived_at_tick: 0,
        })
        .expect("record frame2");
        rec.finalize(live_hash).expect("finalize");

        // --- Replay run: exercise the REAL run_replay path (CR-02). ---
        let runner = ReplayRunner::load(&path).expect("load");
        let replay_hash = run_replay(&runner, 0, &initial).expect("run_replay");

        assert_eq!(
            live_hash, replay_hash,
            "run_replay must reproduce the live-run world_hash"
        );
        assert_eq!(
            runner.expected_hash, replay_hash,
            "replay hash must equal the footer stored by the live run"
        );
    }

    // ---------------------------------------------------------------------------
    // Test: two entities sharing a from_cell — exercises the CR-01 fix.
    // The old by-from_cell algorithm would move BOTH entities; the live path
    // moves exactly one. run_replay must match the live run.
    // ---------------------------------------------------------------------------

    #[test]
    fn run_replay_moves_only_targeted_entity_in_shared_cell() {
        let ent1 = EntityId(0x0001_0000_0000_0001);
        let ent2 = EntityId(0x0001_0000_0000_0002);
        // Both entities start in the SAME cell (500).
        let initial = [
            InitialEntity {
                entity_id: ent1,
                cell: 500,
            },
            InitialEntity {
                entity_id: ent2,
                cell: 500,
            },
        ];

        // Live run: move ONLY ent1 from 500 -> 501. ent2 stays at 500.
        let live_hash = {
            let world = World::new();
            let e1 = world.entity();
            e1.set(CellIdComponent(500));
            let _e2 = world.entity();
            _e2.set(CellIdComponent(500));
            e1.set(CellIdComponent(501));
            world.progress();
            world_hash(&world, 0)
        };

        let path = temp_path("test_shared_cell_replay.replay");
        let mut rec = ReplayRecorder::new(&path).expect("recorder");
        rec.record_frame(&ReplayFrame {
            tick: 0,
            client_id: 1,
            action: ClientAction::MoveToken {
                entity_id: ent1,
                from_cell: 500,
                to_cell: 501,
            },
            arrived_at_tick: 0,
        })
        .expect("record");
        rec.finalize(live_hash).expect("finalize");

        let runner = ReplayRunner::load(&path).expect("load");
        let replay_hash = run_replay(&runner, 0, &initial).expect("run_replay");

        assert_eq!(
            live_hash, replay_hash,
            "run_replay must move only the targeted entity when two share a cell (CR-01)"
        );
    }

    // ---------------------------------------------------------------------------
    // Test 6: run_replay on same frames produces same hash on two separate runs
    //         (determinism-in-process test, before multi-arch CI)
    // ---------------------------------------------------------------------------

    #[test]
    fn run_replay_deterministic_across_two_runs() {
        let path = temp_path("test_det_two_runs.replay");

        // Build a simple scenario: 1 entity, 1 MoveToken frame at tick 0.
        let seed = 42u64;
        let ent = EntityId(0x0001_0000_0000_0001);
        let initial = [InitialEntity {
            entity_id: ent,
            cell: 50,
        }];

        // Live run: 1 entity 50 -> 60 at tick 0, progress once.
        let hash1 = {
            let world = World::new();
            let e = world.entity();
            e.set(CellIdComponent(50));
            e.set(CellIdComponent(60));
            world.progress();
            let h = world_hash(&world, 0);

            let mut rec = ReplayRecorder::new(&path).expect("recorder run1");
            rec.record_frame(&ReplayFrame {
                tick: 0,
                client_id: 1,
                action: ClientAction::MoveToken {
                    entity_id: ent,
                    from_cell: 50,
                    to_cell: 60,
                },
                arrived_at_tick: 0,
            })
            .expect("record");
            rec.finalize(h).expect("finalize run1");
            h
        };

        // Replay twice via the real run_replay path — must be deterministic.
        let runner = ReplayRunner::load(&path).expect("load");
        assert_eq!(runner.expected_hash, hash1, "footer must match live hash");

        let hash2 = run_replay(&runner, seed, &initial).expect("run_replay 2");
        let hash3 = run_replay(&runner, seed, &initial).expect("run_replay 3");

        assert_eq!(hash1, hash2, "run_replay must reproduce the live hash");
        assert_eq!(
            hash2, hash3,
            "two run_replay calls on the same input must be identical"
        );
    }

    // ---------------------------------------------------------------------------
    // Test: No HashMap in replay.rs (verified structurally — no import)
    // ---------------------------------------------------------------------------
    // This is verified at the module level: we use BTreeMap throughout.
    // The compiler would fail if we accidentally imported HashMap.

    // ---------------------------------------------------------------------------
    // Integration test: replay_determinism
    //
    // This is the CI artifact test (OPS-03). It:
    // 1. Creates a deterministic scenario (seed 42, 2 entities, 2 MoveToken frames)
    // 2. Records a .replay file
    // 3. Replays it and asserts the returned hash equals the recorded footer
    // 4. Writes world_hash.txt to the working directory for CI artifact upload
    // ---------------------------------------------------------------------------

    #[test]
    fn replay_determinism() {
        // Step 1: Create a deterministic scenario.
        // Seed 42 world with 2 entities, apply MoveToken frames at tick 4 and tick 12.
        let seed = 42u64;
        let replay_path = std::env::temp_dir().join("test_replay.replay");

        let ent1 = EntityId(0x0001_0000_0000_0001);
        let ent2 = EntityId(0x0001_0000_0000_0002);
        let initial = [
            InitialEntity {
                entity_id: ent1,
                cell: 1000,
            },
            InitialEntity {
                entity_id: ent2,
                cell: 2000,
            },
        ];

        // Build the live-run world the SAME way run_replay does: iterate ticks
        // 0..=12, apply that tick's moves, progress once per tick (WR-02). The
        // final_tick used for the hash is the max arrived_at_tick (12).
        let final_tick: u64 = 12;
        let world = World::new();
        let e1 = world.entity();
        e1.set(CellIdComponent(1000));
        let e2 = world.entity();
        e2.set(CellIdComponent(2000));

        for tick in 0..=final_tick {
            if tick == 4 {
                e1.set(CellIdComponent(1001));
                e2.set(CellIdComponent(2001));
            }
            if tick == 12 {
                e1.set(CellIdComponent(1002));
                e2.set(CellIdComponent(2002));
            }
            world.progress();
        }

        // Compute the "live" world_hash at the final tick.
        let live_hash = world_hash(&world, final_tick);

        // Step 2: Record the scenario to a replay file.
        let mut rec = ReplayRecorder::new(&replay_path).expect("recorder should create file");

        // Frame at tick 4: e1 moves 1000→1001
        rec.record_frame(&ReplayFrame {
            tick: 4,
            client_id: 1,
            action: ClientAction::MoveToken {
                entity_id: ent1,
                from_cell: 1000,
                to_cell: 1001,
            },
            arrived_at_tick: 4,
        })
        .expect("record frame 1a");

        // Frame at tick 4: e2 moves 2000→2001
        rec.record_frame(&ReplayFrame {
            tick: 4,
            client_id: 2,
            action: ClientAction::MoveToken {
                entity_id: ent2,
                from_cell: 2000,
                to_cell: 2001,
            },
            arrived_at_tick: 4,
        })
        .expect("record frame 2a");

        // Frame at tick 12: e1 moves 1001→1002
        rec.record_frame(&ReplayFrame {
            tick: 12,
            client_id: 1,
            action: ClientAction::MoveToken {
                entity_id: ent1,
                from_cell: 1001,
                to_cell: 1002,
            },
            arrived_at_tick: 12,
        })
        .expect("record frame 1b");

        // Frame at tick 12: e2 moves 2001→2002
        rec.record_frame(&ReplayFrame {
            tick: 12,
            client_id: 2,
            action: ClientAction::MoveToken {
                entity_id: ent2,
                from_cell: 2001,
                to_cell: 2002,
            },
            arrived_at_tick: 12,
        })
        .expect("record frame 2b");

        rec.finalize(live_hash).expect("finalize should succeed");

        // Step 3: Load and replay through the REAL run_replay path (CR-02).
        // This is the linchpin: the determinism gate must exercise run_replay,
        // not a hand-rolled inline world.
        let runner = ReplayRunner::load(&replay_path).expect("runner should load file");
        assert_eq!(
            runner.expected_hash, live_hash,
            "footer hash must equal the live-run hash"
        );

        let replay_hash =
            run_replay(&runner, seed, &initial).expect("run_replay should succeed");

        assert_eq!(
            live_hash, replay_hash,
            "replay hash must equal live-run hash — determinism assertion"
        );
        assert_eq!(
            runner.expected_hash, replay_hash,
            "replay hash must equal the footer stored by the live run"
        );

        // Step 4: Write world_hash.txt to current working directory for CI artifact upload.
        // The file contains the hash as a zero-padded 16-character hex string.
        let hash_hex = format!("{:016x}", replay_hash);
        let hash_file = std::env::current_dir()
            .expect("should have a current directory")
            .join("world_hash.txt");
        std::fs::write(&hash_file, &hash_hex).expect("should write world_hash.txt");

        // Step 5: Assert the file was written and contains the correct value.
        let written = std::fs::read_to_string(&hash_file).expect("should read world_hash.txt");
        assert_eq!(
            written.trim(),
            hash_hex.as_str(),
            "world_hash.txt must contain the hex-encoded world_hash"
        );

        // Print for --nocapture visibility and CI log correlation.
        println!("replay_determinism: world_hash = {} ({})", hash_hex, replay_hash);
        println!(
            "replay_determinism: world_hash.txt written to {}",
            hash_file.display()
        );
    }
}
