//! Integration tests for tick-loop character-creation draining (03.1-05 gap closure).
//!
//! These tests verify the full vertical slice:
//!   request-in → drain_character_creation_requests → entity-spawned → CharacterCreated emitted
//!
//! Each test uses a fresh World + fresh channel pair so there is no state leakage
//! between cases.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use crossbeam_queue::ArrayQueue;
use flecs_ecs::prelude::*;
use shared_types::character_creation::{CharacterCreationRequest, NameSuggestionRequest};
use shared_types::entity_id::{EntityCounter, EntityId};
use shared_types::wire_protocol::{ActionFrame, DeltaEvent, TickFrame};
use tokio::sync::mpsc;

use crate::character::creation::CellInfoExport;
use crate::ecs_components::{
    CellId as CellIdComponent, CharName, CongenitalTraits, FactionId, HotTier, IsPlayerCharacter,
    PlayerSheet, SkillSet,
};
use crate::names::CultureNameGen;
use crate::net::server::{CharacterCreationRequest_, NameSuggestionRequest_};
use crate::sim::tick::{execute_tick, NetworkState};
use crate::spatial::flat_grid::FlatGrid;

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/// Build a cell-info map with 14 entries (cultures 0..13), mirroring ingress.rs tests.
fn make_cellinfo() -> BTreeMap<u32, CellInfoExport> {
    let mut map = BTreeMap::new();
    for c in 0u8..14 {
        map.insert(
            c as u32 + 1,
            CellInfoExport {
                cell_id: c as u32 + 1,
                culture_id: c as u16,
                state_id: c as u16 + 10,
            },
        );
    }
    map
}

/// Register all character-creation ECS components on a fresh World.
fn setup_world() -> World {
    let world = World::new();
    world.component::<PlayerSheet>();
    world.component::<SkillSet>();
    world.component::<CongenitalTraits>();
    world.component::<CharName>();
    world.component::<CellIdComponent>();
    world.component::<FactionId>();
    world.component::<IsPlayerCharacter>();
    world.component::<HotTier>();
    world
}

/// Standard valid creation request.
fn valid_request(client_seed: u64) -> CharacterCreationRequest {
    CharacterCreationRequest {
        culture_id: 0,
        origin_class_id: 0,
        chosen_name: "Alaric".to_string(),
        client_seed,
    }
}

/// Build a full NetworkState with real char_creation_rx / name_suggestion_rx.
///
/// Returns:
///   - the NetworkState
///   - char_creation_tx (inject CharacterCreationRequest_ messages here)
///   - name_suggestion_tx (inject NameSuggestionRequest_ messages here)
fn make_full_net(
    client_id: u16,
    entity_id: EntityId,
    flecs_raw: u64,
    cell: u32,
) -> (
    NetworkState,
    mpsc::Sender<CharacterCreationRequest_>,
    mpsc::Sender<NameSuggestionRequest_>,
) {
    let (cc_tx, cc_rx) = mpsc::channel::<CharacterCreationRequest_>(32);
    let (ns_tx, ns_rx) = mpsc::channel::<NameSuggestionRequest_>(32);

    let (egress_tx, _egress_rx) = mpsc::channel::<TickFrame>(16);

    let mut egress_senders = BTreeMap::new();
    egress_senders.insert(client_id, egress_tx);

    let mut ingress_queues: BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>> = BTreeMap::new();
    ingress_queues.insert(client_id, Arc::new(ArrayQueue::new(64)));

    let mut client_cells = BTreeMap::new();
    client_cells.insert(client_id, cell);

    let mut entity_ownership = BTreeMap::new();
    entity_ownership.insert(entity_id, client_id);

    let mut entity_flecs_ids = BTreeMap::new();
    entity_flecs_ids.insert(entity_id, flecs_raw);

    let net = NetworkState {
        ingress_queues: Arc::new(Mutex::new(ingress_queues)),
        egress_senders: Arc::new(Mutex::new(egress_senders)),
        client_cells: Arc::new(Mutex::new(client_cells)),
        entity_ownership: Arc::new(Mutex::new(entity_ownership)),
        entity_flecs_ids: Arc::new(Mutex::new(entity_flecs_ids)),
        flat_grid: Arc::new(FlatGrid::new(0.001)),
        pending_deltas: Arc::new(Mutex::new(Vec::new())),
        server_tick: Arc::new(std::sync::atomic::AtomicU32::new(0)),
        connect_events: Arc::new(Mutex::new(Vec::new())),
        disconnect_events: Arc::new(Mutex::new(Vec::new())),
        char_creation_rx: Arc::new(Mutex::new(cc_rx)),
        name_suggestion_rx: Arc::new(Mutex::new(ns_rx)),
    };

    (net, cc_tx, ns_tx)
}

// ---------------------------------------------------------------------------
// Test 1: happy path — request-in → entity-spawned → CharacterCreated emitted
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_char_creation_integration() {
    let world = setup_world();
    let entity_id = EntityId(0x0001_0000_0000_0002);

    let conn = world.entity();
    conn.set(CellIdComponent(5000));
    let flecs_raw = conn.id().0;

    let (net, cc_tx, _ns_tx) = make_full_net(1, entity_id, flecs_raw, 5000);
    let mut counter = EntityCounter::new();
    let name_gen = CultureNameGen::new();
    let cellinfo = make_cellinfo();

    // Use a dedicated egress channel passed inside the request so we can observe output.
    let (resp_tx, mut resp_rx) = mpsc::channel::<TickFrame>(4);
    cc_tx
        .try_send((1, valid_request(42), resp_tx))
        .expect("channel send should succeed");

    // Run tick 0 — lockstep boundary (0 % 4 == 0).
    execute_tick(
        &world,
        0,
        Some(&net),
        Some(&mut counter),
        Some(&name_gen),
        Some(&cellinfo),
    );

    // (a) A flecs entity with IsPlayerCharacter tag must exist.
    let mut found = false;
    world
        .query::<()>()
        .with(IsPlayerCharacter)
        .build()
        .each(|_| {
            found = true;
        });
    assert!(found, "IsPlayerCharacter entity must exist after character creation");

    // (b) Egress channel received a CharacterCreated event.
    let frame = resp_rx
        .try_recv()
        .expect("egress should have received a TickFrame");
    assert_eq!(frame.events.len(), 1, "frame should contain exactly one event");
    match &frame.events[0] {
        DeltaEvent::CharacterCreated(resp) => {
            // (c) spawn_cell > 0.
            assert!(resp.spawn_cell > 0, "spawn_cell must be > 0 in CharacterCreated response");
        }
        other => panic!("expected CharacterCreated, got {:?}", other),
    }
}

// ---------------------------------------------------------------------------
// Test 2: failure path — invalid culture_id → CharacterCreationFailed, no entity
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_char_creation_failed_on_invalid() {
    let world = setup_world();
    let entity_id = EntityId(0x0001_0000_0000_0010);

    let conn = world.entity();
    conn.set(CellIdComponent(5000));
    let flecs_raw = conn.id().0;

    let (net, cc_tx, _ns_tx) = make_full_net(1, entity_id, flecs_raw, 5000);
    let mut counter = EntityCounter::new();
    let name_gen = CultureNameGen::new();
    let cellinfo = make_cellinfo();

    let bad_request = CharacterCreationRequest {
        culture_id: 200, // out of range — validation must fail
        origin_class_id: 0,
        chosen_name: "Alaric".to_string(),
        client_seed: 42,
    };
    let (resp_tx, mut resp_rx) = mpsc::channel::<TickFrame>(4);
    cc_tx
        .try_send((1, bad_request, resp_tx))
        .expect("channel send should succeed");

    execute_tick(
        &world,
        0,
        Some(&net),
        Some(&mut counter),
        Some(&name_gen),
        Some(&cellinfo),
    );

    // No IsPlayerCharacter entity spawned.
    let mut found = false;
    world
        .query::<()>()
        .with(IsPlayerCharacter)
        .build()
        .each(|_| {
            found = true;
        });
    assert!(!found, "no IsPlayerCharacter entity should be spawned on validation failure");

    // Egress received CharacterCreationFailed.
    let frame = resp_rx
        .try_recv()
        .expect("egress should have received a TickFrame");
    let has_failed = frame
        .events
        .iter()
        .any(|e| matches!(e, DeltaEvent::CharacterCreationFailed { .. }));
    assert!(has_failed, "egress must contain CharacterCreationFailed on invalid culture_id");
}

// ---------------------------------------------------------------------------
// Test 3: name suggestion path
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_name_suggestion_integration() {
    let world = setup_world();
    let entity_id = EntityId(0x0001_0000_0000_0020);

    let conn = world.entity();
    conn.set(CellIdComponent(5000));
    let flecs_raw = conn.id().0;

    let (net, _cc_tx, ns_tx) = make_full_net(1, entity_id, flecs_raw, 5000);
    let mut counter = EntityCounter::new();
    let name_gen = CultureNameGen::new();
    let cellinfo = make_cellinfo();

    let req = NameSuggestionRequest { culture_id: 0, count: 5 };
    let (resp_tx, mut resp_rx) = mpsc::channel::<TickFrame>(4);
    ns_tx
        .try_send((1, req, resp_tx))
        .expect("channel send should succeed");

    execute_tick(
        &world,
        0,
        Some(&net),
        Some(&mut counter),
        Some(&name_gen),
        Some(&cellinfo),
    );

    // Egress received NameSuggestions with names.len() in 1..=8.
    let frame = resp_rx
        .try_recv()
        .expect("egress should have received a TickFrame for name suggestion");
    assert_eq!(frame.events.len(), 1, "frame should contain exactly one event");
    match &frame.events[0] {
        DeltaEvent::NameSuggestions(resp) => {
            assert!(
                !resp.names.is_empty() && resp.names.len() <= 8,
                "name suggestions count must be in 1..=8, got {}",
                resp.names.len()
            );
        }
        other => panic!("expected NameSuggestions, got {:?}", other),
    }
}

// ---------------------------------------------------------------------------
// Test 4: drain ordering — two requests (out of order), both processed
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_char_creation_drain_ordering() {
    let world = setup_world();
    let entity_id_1 = EntityId(0x0001_0000_0000_0031);
    let entity_id_3 = EntityId(0x0001_0000_0000_0033);

    let conn1 = world.entity();
    conn1.set(CellIdComponent(5000));
    let raw1 = conn1.id().0;

    let conn3 = world.entity();
    conn3.set(CellIdComponent(5001));
    let raw3 = conn3.id().0;

    // Build NetworkState with two clients (id=1 and id=3).
    let (cc_tx, cc_rx) = mpsc::channel::<CharacterCreationRequest_>(32);
    let (_ns_tx, ns_rx) = mpsc::channel::<NameSuggestionRequest_>(32);

    let (egress_tx1, _egress_rx1) = mpsc::channel::<TickFrame>(16);
    let (egress_tx3, _egress_rx3) = mpsc::channel::<TickFrame>(16);

    let mut egress_senders = BTreeMap::new();
    egress_senders.insert(1u16, egress_tx1);
    egress_senders.insert(3u16, egress_tx3);

    let mut ingress_queues: BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>> = BTreeMap::new();
    ingress_queues.insert(1u16, Arc::new(ArrayQueue::new(64)));
    ingress_queues.insert(3u16, Arc::new(ArrayQueue::new(64)));

    let mut client_cells = BTreeMap::new();
    client_cells.insert(1u16, 5000u32);
    client_cells.insert(3u16, 5001u32);

    let mut entity_ownership = BTreeMap::new();
    entity_ownership.insert(entity_id_1, 1u16);
    entity_ownership.insert(entity_id_3, 3u16);

    let mut entity_flecs_ids = BTreeMap::new();
    entity_flecs_ids.insert(entity_id_1, raw1);
    entity_flecs_ids.insert(entity_id_3, raw3);

    let net = NetworkState {
        ingress_queues: Arc::new(Mutex::new(ingress_queues)),
        egress_senders: Arc::new(Mutex::new(egress_senders)),
        client_cells: Arc::new(Mutex::new(client_cells)),
        entity_ownership: Arc::new(Mutex::new(entity_ownership)),
        entity_flecs_ids: Arc::new(Mutex::new(entity_flecs_ids)),
        flat_grid: Arc::new(FlatGrid::new(0.001)),
        pending_deltas: Arc::new(Mutex::new(Vec::new())),
        server_tick: Arc::new(std::sync::atomic::AtomicU32::new(0)),
        connect_events: Arc::new(Mutex::new(Vec::new())),
        disconnect_events: Arc::new(Mutex::new(Vec::new())),
        char_creation_rx: Arc::new(Mutex::new(cc_rx)),
        name_suggestion_rx: Arc::new(Mutex::new(ns_rx)),
    };

    let mut counter = EntityCounter::new();
    let name_gen = CultureNameGen::new();
    let cellinfo = make_cellinfo();

    // Push client_id=3 FIRST (out of ascending order), then client_id=1.
    let (resp_tx3, mut resp_rx3) = mpsc::channel::<TickFrame>(4);
    let (resp_tx1, mut resp_rx1) = mpsc::channel::<TickFrame>(4);
    cc_tx
        .try_send((3, valid_request(99), resp_tx3))
        .expect("channel send client 3");
    cc_tx
        .try_send((1, valid_request(77), resp_tx1))
        .expect("channel send client 1");

    execute_tick(
        &world,
        0,
        Some(&net),
        Some(&mut counter),
        Some(&name_gen),
        Some(&cellinfo),
    );

    // Channel must be empty after drain (both messages processed).
    {
        let mut guard = net.char_creation_rx.lock().unwrap();
        assert!(
            guard.try_recv().is_err(),
            "char_creation_rx channel should be empty after drain"
        );
    }

    // Both egress senders received a response (both were processed in one drain).
    assert!(
        resp_rx1.try_recv().is_ok(),
        "client_id=1 egress should have received a response"
    );
    assert!(
        resp_rx3.try_recv().is_ok(),
        "client_id=3 egress should have received a response"
    );
}

// ---------------------------------------------------------------------------
// Test 5: determinism — two identical seeds → identical CharacterCreated output
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_char_creation_determinism() {
    let run_once =
        || -> (Vec<i16>, Vec<shared_types::character_creation::CongenitalTraitEntry>) {
            let world = setup_world();
            let entity_id = EntityId(0x0001_0000_0000_0050);

            let conn = world.entity();
            conn.set(CellIdComponent(5000));
            let flecs_raw = conn.id().0;

            let (net, cc_tx, _ns_tx) = make_full_net(1, entity_id, flecs_raw, 5000);
            let mut counter = EntityCounter::new();
            let name_gen = CultureNameGen::new();
            let cellinfo = make_cellinfo();

            let (resp_tx, mut resp_rx) = mpsc::channel::<TickFrame>(4);
            cc_tx
                .try_send((
                    1,
                    CharacterCreationRequest {
                        culture_id: 0,
                        origin_class_id: 0,
                        chosen_name: "Alaric".to_string(),
                        client_seed: 42, // same seed both runs
                    },
                    resp_tx,
                ))
                .expect("channel send");

            execute_tick(
                &world,
                0,
                Some(&net),
                Some(&mut counter),
                Some(&name_gen),
                Some(&cellinfo),
            );

            let frame = resp_rx.try_recv().expect("expected CharacterCreated frame");
            match &frame.events[0] {
                DeltaEvent::CharacterCreated(resp) => {
                    (resp.final_stats.to_vec(), resp.congenital_traits.clone())
                }
                other => panic!("expected CharacterCreated, got {:?}", other),
            }
        };

    let (stats_a, traits_a) = run_once();
    let (stats_b, traits_b) = run_once();

    assert_eq!(
        stats_a, stats_b,
        "final_stats must be identical across two runs with the same client_seed"
    );
    assert_eq!(
        traits_a.len(),
        traits_b.len(),
        "congenital_traits length must be identical across two runs"
    );
    for (ta, tb) in traits_a.iter().zip(traits_b.iter()) {
        assert_eq!(ta.trait_id, tb.trait_id, "trait_id must match (determinism)");
        assert_eq!(ta.level, tb.level, "trait level must match (determinism)");
    }
}

// ---------------------------------------------------------------------------
// Test 6: graceful no-entity drop — missing entity logged at warn, no panic
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_char_creation_no_entity_for_client() {
    let world = setup_world();

    // Build NetworkState with NO entity registered for client_id=99.
    let (cc_tx, cc_rx) = mpsc::channel::<CharacterCreationRequest_>(32);
    let (_ns_tx, ns_rx) = mpsc::channel::<NameSuggestionRequest_>(32);

    let net = NetworkState {
        ingress_queues: Arc::new(Mutex::new(BTreeMap::new())),
        egress_senders: Arc::new(Mutex::new(BTreeMap::new())),
        client_cells: Arc::new(Mutex::new(BTreeMap::new())),
        entity_ownership: Arc::new(Mutex::new(BTreeMap::new())), // empty — no entity for 99
        entity_flecs_ids: Arc::new(Mutex::new(BTreeMap::new())),
        flat_grid: Arc::new(FlatGrid::new(0.001)),
        pending_deltas: Arc::new(Mutex::new(Vec::new())),
        server_tick: Arc::new(std::sync::atomic::AtomicU32::new(0)),
        connect_events: Arc::new(Mutex::new(Vec::new())),
        disconnect_events: Arc::new(Mutex::new(Vec::new())),
        char_creation_rx: Arc::new(Mutex::new(cc_rx)),
        name_suggestion_rx: Arc::new(Mutex::new(ns_rx)),
    };

    let mut counter = EntityCounter::new();
    let name_gen = CultureNameGen::new();
    let cellinfo = make_cellinfo();

    let (resp_tx, mut resp_rx) = mpsc::channel::<TickFrame>(4);
    cc_tx
        .try_send((99, valid_request(42), resp_tx))
        .expect("channel send");

    // Must NOT panic — missing entity is handled gracefully (warn-logged, dropped).
    execute_tick(
        &world,
        0,
        Some(&net),
        Some(&mut counter),
        Some(&name_gen),
        Some(&cellinfo),
    );

    // No entity with IsPlayerCharacter spawned.
    let mut found = false;
    world
        .query::<()>()
        .with(IsPlayerCharacter)
        .build()
        .each(|_| {
            found = true;
        });
    assert!(
        !found,
        "no IsPlayerCharacter entity should be spawned when client entity is missing"
    );

    // No response frame sent (request was dropped gracefully).
    assert!(
        resp_rx.try_recv().is_err(),
        "no egress frame should be sent when client entity is missing"
    );
}
