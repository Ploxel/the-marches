//! Per-client ingress task — deserializes ActionFrames from the client's QUIC stream.
//!
//! # Frame format (length-prefixed postcard)
//!
//! Each frame is:
//! ```text
//! [4 bytes big-endian u32 length][length bytes of postcard-encoded ActionFrame]
//! ```
//!
//! # Security mitigations
//!
//! - T-02-02: Frame length is bounded to MAX_FRAME_LEN (4096 bytes) before buffer
//!   allocation, preventing OOM from a crafted large-length prefix.
//! - T-02-03: The `ArrayQueue` is bounded (INGRESS_QUEUE_CAPACITY = 64). Frames
//!   beyond capacity are dropped with a tracing::warn, not back-pressured.
//! - T-02-05: TODO CLIENT-01 / Plan 02 — server must validate that each ActionFrame's
//!   entity_id is owned by the sending client. Frames with non-owned entity_ids must
//!   be rejected. This is documented here as a requirement for Plan 02 integration.
//!
//! # Character creation dispatch (Phase 3.1, Plan 03)
//!
//! `CharacterCreate` and `RequestNameSuggestions` frames are intercepted before
//! reaching the ECS tick loop, via `dispatch_character_action()`.  This follows
//! the same pattern as `ManifestRequest` routing in `server.rs`.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

use crossbeam_queue::ArrayQueue;
use shared_types::wire_protocol::{ActionFrame, ClientAction, DeltaEvent, ReplayFrame, TickFrame};

use crate::character::creation::CharacterCreationHandler;
use crate::net::replay::ReplayRecorderHandle;

/// Maximum allowed frame payload length in bytes.
///
/// T-02-02: Any frame with a length prefix greater than this value is rejected
/// before buffer allocation to prevent OOM from a crafted packet.
pub const MAX_FRAME_LEN: usize = 4096;

/// Receive and deserialize ActionFrames from a client's unidirectional QUIC stream.
///
/// Runs until the stream is closed by the remote peer or an unrecoverable error occurs.
/// Deserialized frames are pushed onto the shared `ingress_queue`; if the queue is full,
/// the frame is dropped (T-02-03 bounded-queue DoS mitigation).
///
/// If `recorder` is `Some`, each successfully deserialized frame is also recorded to the
/// replay file (OPS-03). Recording failures are logged but do not disrupt ingress.
///
/// # Parameters
///
/// - `client_id`: The client's u16 ID, used to tag `ReplayFrame.client_id`.
/// - `server_tick`: Shared handle to the current server tick, published by the
///   tick loop. Used to stamp `ReplayFrame.arrived_at_tick` with the real server
///   tick at receive time (WR-01). Pass `None` to stamp `0` (e.g. when no tick
///   loop is running).
/// - `recorder`: Pass `None` to disable the replay tap.
pub async fn run_ingress(
    mut recv: quinn::RecvStream,
    queue: Arc<ArrayQueue<ActionFrame>>,
    client_id: u16,
    server_tick: Option<Arc<AtomicU32>>,
    recorder: Option<ReplayRecorderHandle>,
) {
    loop {
        match recv_framed(&mut recv).await {
            Ok(frame) => {
                // Tap the frame into the replay recorder before enqueueing (OPS-03).
                if let Some(ref handle) = recorder {
                    // WR-01: arrived_at_tick is the real server tick at receive
                    // time, not a per-stream frame ordinal.
                    let arrived_at_tick = server_tick
                        .as_ref()
                        .map(|t| t.load(Ordering::Relaxed))
                        .unwrap_or(0);
                    let replay_frame = ReplayFrame {
                        tick: frame.tick,
                        client_id,
                        action: frame.action.clone(),
                        arrived_at_tick,
                    };
                    handle.try_record(&replay_frame);
                }

                if queue.push(frame).is_err() {
                    // T-02-03: Queue full — drop frame rather than block or grow unbounded.
                    tracing::warn!(client_id, "ingress queue full — dropping ActionFrame");
                }
            }
            Err(e) => {
                tracing::info!(client_id, err = %e, "ingress stream closed");
                break;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Character creation dispatch (Phase 3.1, Plan 03)
// ---------------------------------------------------------------------------

/// Context required to dispatch a character-creation action.
///
/// Bundled as a struct so the dispatch function signature stays manageable and
/// mirrors the ManifestRequest routing pattern in `server.rs`.
pub struct CharacterDispatchCtx<'a> {
    pub world: &'a flecs_ecs::core::World,
    pub cellinfo: &'a std::collections::BTreeMap<u32, crate::character::creation::CellInfoExport>,
    pub entity_counter: &'a std::sync::Mutex<shared_types::entity_id::EntityCounter>,
    pub name_gen: &'a crate::names::CultureNameGen,
    pub connection_entity_raw: u64,
    pub client_id: u16,
    pub egress_sender: tokio::sync::mpsc::Sender<TickFrame>,
}

/// Dispatch a `ClientAction::CharacterCreate` or `ClientAction::RequestNameSuggestions`.
///
/// On success: pushes a `DeltaEvent::CharacterCreated` or `DeltaEvent::NameSuggestions`
/// TickFrame to the requesting client's egress channel (never broadcast).
///
/// On failure: pushes a `DeltaEvent::CharacterCreationFailed` TickFrame to the client.
///
/// Returns `true` if the action was a character-creation action (and was handled),
/// `false` if the action was not a character-creation action (caller should route
/// to the tick loop queue instead).
pub fn dispatch_character_action(ctx: &CharacterDispatchCtx<'_>, action: &ClientAction, tick: u32) -> bool {
    use flecs_ecs::prelude::Entity;

    match action {
        ClientAction::CharacterCreate(req) => {
            // Cap NameSuggestionRequest.count at 8 is handled in handle_name_suggestion.
            // For CharacterCreate, validation is in handle().

            let delta_event: DeltaEvent = {
                let connection_view =
                    ctx.world.entity_from_id(Entity::from(ctx.connection_entity_raw));

                let result = {
                    let mut counter = ctx.entity_counter.lock().unwrap_or_else(|e| e.into_inner());
                    CharacterCreationHandler::handle(
                        ctx.world,
                        ctx.cellinfo,
                        &mut counter,
                        ctx.name_gen,
                        connection_view,
                        req.clone(),
                    )
                };

                match result {
                    Ok((event, _eid, _cell, _raw)) => {
                        // NOTE: This dispatch path (ingress.rs) is the legacy direct path from
                        // plan 03.1-03, superseded by the channel-based tick loop path (03.1-05).
                        // In the channel path (tick.rs drain_character_creation_requests),
                        // _eid/_cell/_raw are used to register the entity in NetworkState maps
                        // and emit EntitySpawned+EntityAssigned. This direct path does not have
                        // access to NetworkState, so entity registration does not happen here.
                        // This path is only used in ingress.rs unit tests.
                        tracing::info!(
                            client_id = ctx.client_id,
                            "CharacterCreate succeeded"
                        );
                        event
                    }
                    Err(reason) => {
                        tracing::warn!(
                            client_id = ctx.client_id,
                            reason = %reason,
                            "CharacterCreate failed (T-03.1-06..T-03.1-11)"
                        );
                        DeltaEvent::CharacterCreationFailed { reason }
                    }
                }
            };

            // Send ONLY to the requesting client — never broadcast.
            let frame = TickFrame { tick, events: vec![delta_event] };
            if let Err(e) = ctx.egress_sender.try_send(frame) {
                tracing::warn!(
                    client_id = ctx.client_id,
                    err = %e,
                    "CharacterCreate response: egress send failed"
                );
            }
            true
        }

        ClientAction::RequestNameSuggestions(req) => {
            // T-03.1-09: cap count at 8 server-side before calling name_gen.
            let capped_req = shared_types::character_creation::NameSuggestionRequest {
                culture_id: req.culture_id,
                count: req.count.min(8),
            };

            let delta_event = CharacterCreationHandler::handle_name_suggestion(
                ctx.name_gen,
                capped_req,
            );

            // Send ONLY to the requesting client.
            let frame = TickFrame { tick, events: vec![delta_event] };
            if let Err(e) = ctx.egress_sender.try_send(frame) {
                tracing::warn!(
                    client_id = ctx.client_id,
                    err = %e,
                    "NameSuggestions response: egress send failed"
                );
            }
            true
        }

        _ => false,
    }
}

// ---------------------------------------------------------------------------
// Frame framing
// ---------------------------------------------------------------------------

/// Read one length-prefixed postcard frame from the stream.
///
/// Format: 4-byte big-endian u32 length, then `length` bytes of postcard payload.
///
/// # Errors
///
/// Returns an error on I/O failure, frame length exceeding MAX_FRAME_LEN,
/// or postcard deserialization failure.
async fn recv_framed(recv: &mut quinn::RecvStream) -> anyhow::Result<ActionFrame> {
    // Read 4-byte big-endian length prefix.
    let mut len_buf = [0u8; 4];
    recv.read_exact(&mut len_buf).await?;
    let len = u32::from_be_bytes(len_buf) as usize;

    // WR-07: reject zero-length frames before allocating a 0-byte buffer and
    // feeding an empty slice to postcard.
    if len == 0 {
        return Err(anyhow::anyhow!("zero-length frame (WR-07)"));
    }

    // T-02-02: Bound check before allocation.
    if len > MAX_FRAME_LEN {
        return Err(anyhow::anyhow!(
            "frame length {} exceeds MAX_FRAME_LEN {} — rejecting (T-02-02)",
            len,
            MAX_FRAME_LEN
        ));
    }

    // Read payload.
    let mut buf = vec![0u8; len];
    recv.read_exact(&mut buf).await?;

    // Deserialize.
    let frame: ActionFrame = postcard::from_bytes(&buf)?;
    Ok(frame)
}

// ---------------------------------------------------------------------------
// Unit tests — character creation dispatch (Task 2, Plan 03.1-03)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::character::creation::CellInfoExport;
    use crate::names::CultureNameGen;
    use flecs_ecs::prelude::*;
    use shared_types::character_creation::{CharacterCreationRequest, NameSuggestionRequest};
    use shared_types::entity_id::EntityCounter;
    use shared_types::wire_protocol::{ClientAction, DeltaEvent, TickFrame};
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    fn make_cellinfo() -> BTreeMap<u32, CellInfoExport> {
        let mut map = BTreeMap::new();
        for c in 0u8..14 {
            map.insert(c as u32 + 1, CellInfoExport {
                cell_id: c as u32 + 1,
                culture_id: c as u16,
                state_id: c as u16 + 10,
            });
        }
        map
    }

    fn setup_world() -> (World, u64) {
        let world = World::new();
        world.component::<crate::ecs_components::PlayerSheet>();
        world.component::<crate::ecs_components::SkillSet>();
        world.component::<crate::ecs_components::CongenitalTraits>();
        world.component::<crate::ecs_components::CharName>();
        world.component::<crate::ecs_components::CellId>();
        world.component::<crate::ecs_components::FactionId>();
        world.component::<crate::ecs_components::IsPlayerCharacter>();
        world.component::<crate::ecs_components::HotTier>();
        let entity = world.entity();
        let raw_id = entity.id().0;
        (world, raw_id)
    }

    // Test 1: CharacterCreate action → DeltaEvent queued for client (not panic)
    #[test]
    fn test1_character_create_queues_delta_event() {
        let (world, raw_id) = setup_world();
        let cellinfo = make_cellinfo();
        let counter = Mutex::new(EntityCounter::new());
        let name_gen = CultureNameGen::new();
        let (tx, mut rx) = tokio::sync::mpsc::channel::<TickFrame>(4);

        let ctx = CharacterDispatchCtx {
            world: &world,
            cellinfo: &cellinfo,
            entity_counter: &counter,
            name_gen: &name_gen,
            connection_entity_raw: raw_id,
            client_id: 1,
            egress_sender: tx,
        };

        let req = CharacterCreationRequest {
            culture_id: 0,
            origin_class_id: 0,
            chosen_name: "Alaric".to_string(),
            client_seed: 42,
        };
        let action = ClientAction::CharacterCreate(req);

        let handled = dispatch_character_action(&ctx, &action, 1);
        assert!(handled, "CharacterCreate should return true (was handled)");

        // Verify a TickFrame was queued.
        let frame = rx.try_recv().expect("a TickFrame should have been queued");
        assert_eq!(frame.events.len(), 1, "frame should contain exactly 1 event");
        match &frame.events[0] {
            DeltaEvent::CharacterCreated(resp) => {
                assert!(resp.spawn_cell > 0, "spawn_cell should be populated");
            }
            DeltaEvent::CharacterCreationFailed { reason } => {
                panic!("expected CharacterCreated, got CharacterCreationFailed: {}", reason);
            }
            other => panic!("expected CharacterCreated, got {:?}", other),
        }
    }

    // Test 2: RequestNameSuggestions action → NameSuggestions DeltaEvent queued
    #[test]
    fn test2_name_suggestions_queues_delta_event() {
        let (world, raw_id) = setup_world();
        let cellinfo = make_cellinfo();
        let counter = Mutex::new(EntityCounter::new());
        let name_gen = CultureNameGen::new();
        let (tx, mut rx) = tokio::sync::mpsc::channel::<TickFrame>(4);

        let ctx = CharacterDispatchCtx {
            world: &world,
            cellinfo: &cellinfo,
            entity_counter: &counter,
            name_gen: &name_gen,
            connection_entity_raw: raw_id,
            client_id: 2,
            egress_sender: tx,
        };

        let req = NameSuggestionRequest { culture_id: 0, count: 5 };
        let action = ClientAction::RequestNameSuggestions(req);

        let handled = dispatch_character_action(&ctx, &action, 1);
        assert!(handled, "RequestNameSuggestions should return true");

        let frame = rx.try_recv().expect("a TickFrame should have been queued");
        assert_eq!(frame.events.len(), 1);
        match &frame.events[0] {
            DeltaEvent::NameSuggestions(resp) => {
                assert!(!resp.names.is_empty(), "names should not be empty");
                assert!(resp.names.len() <= 8, "names should be capped at 8");
            }
            other => panic!("expected NameSuggestions, got {:?}", other),
        }
    }

    // Test 3: malformed CharacterCreationRequest (culture_id=200) → CharacterCreationFailed in egress
    #[test]
    fn test3_malformed_request_produces_creation_failed() {
        let (world, raw_id) = setup_world();
        let cellinfo = make_cellinfo();
        let counter = Mutex::new(EntityCounter::new());
        let name_gen = CultureNameGen::new();
        let (tx, mut rx) = tokio::sync::mpsc::channel::<TickFrame>(4);

        let ctx = CharacterDispatchCtx {
            world: &world,
            cellinfo: &cellinfo,
            entity_counter: &counter,
            name_gen: &name_gen,
            connection_entity_raw: raw_id,
            client_id: 3,
            egress_sender: tx,
        };

        let req = CharacterCreationRequest {
            culture_id: 200, // out of range — should fail
            origin_class_id: 0,
            chosen_name: "Alaric".to_string(),
            client_seed: 42,
        };
        let action = ClientAction::CharacterCreate(req);

        let handled = dispatch_character_action(&ctx, &action, 1);
        assert!(handled, "CharacterCreate should return true even on failure");

        let frame = rx.try_recv().expect("a TickFrame should have been queued even on error");
        assert_eq!(frame.events.len(), 1);
        match &frame.events[0] {
            DeltaEvent::CharacterCreationFailed { reason } => {
                assert!(!reason.is_empty(), "reason should be populated");
            }
            other => panic!("expected CharacterCreationFailed, got {:?}", other),
        }
    }

    // Test 4: non-character-creation actions return false (not handled by dispatch)
    #[test]
    fn test4_non_creation_actions_return_false() {
        let (world, raw_id) = setup_world();
        let cellinfo = make_cellinfo();
        let counter = Mutex::new(EntityCounter::new());
        let name_gen = CultureNameGen::new();
        let (tx, _rx) = tokio::sync::mpsc::channel::<TickFrame>(4);

        let ctx = CharacterDispatchCtx {
            world: &world,
            cellinfo: &cellinfo,
            entity_counter: &counter,
            name_gen: &name_gen,
            connection_entity_raw: raw_id,
            client_id: 4,
            egress_sender: tx,
        };

        let ping = ClientAction::Ping;
        assert!(!dispatch_character_action(&ctx, &ping, 1), "Ping should not be handled");

        let entity_id = shared_types::entity_id::EntityId::new(0, 0, 0);
        let move_token = ClientAction::MoveToken {
            entity_id,
            from_cell: 1,
            to_cell: 2,
        };
        assert!(!dispatch_character_action(&ctx, &move_token, 1), "MoveToken should not be handled");
    }
}
