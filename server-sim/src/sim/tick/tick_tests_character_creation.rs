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
use crate::sim::tick::{drain_character_creation_requests, execute_tick, process_connect_events, NetworkState};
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
// Test 1: happy path — request-in → entity-spawned → CharacterCreated + EntityAssigned emitted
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

    // Directly call drain (not execute_tick) so pending_deltas is not fanned-out before we check.
    drain_character_creation_requests(&world, &net, &mut counter, &name_gen, &cellinfo, 0);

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

    // (b) Egress channel received a frame with CharacterCreated and EntityAssigned events.
    let frame = resp_rx
        .try_recv()
        .expect("egress should have received a TickFrame");
    assert!(
        frame.events.len() >= 2,
        "frame should contain EntityAssigned + CharacterCreated (got {} events)",
        frame.events.len()
    );
    let has_char_created = frame.events.iter().any(|e| matches!(e, DeltaEvent::CharacterCreated(_)));
    assert!(has_char_created, "frame must contain CharacterCreated event: {:?}", frame.events);

    let has_entity_assigned = frame.events.iter().any(|e| matches!(e, DeltaEvent::EntityAssigned { .. }));
    assert!(has_entity_assigned, "frame must contain EntityAssigned event: {:?}", frame.events);

    // (c) spawn_cell > 0 in the CharacterCreated response.
    if let Some(DeltaEvent::CharacterCreated(resp)) = frame.events.iter().find(|e| matches!(e, DeltaEvent::CharacterCreated(_))) {
        assert!(resp.spawn_cell > 0, "spawn_cell must be > 0 in CharacterCreated response");
    }

    // (d) pending_deltas contains EntitySpawned (broadcast to all clients).
    // We check here before fanout, since we used drain directly (not execute_tick).
    let deltas = crate::sim::tick::collect_delta_events(&net);
    let has_entity_spawned = deltas.iter().any(|e| matches!(e, DeltaEvent::EntitySpawned { .. }));
    assert!(has_entity_spawned, "EntitySpawned must be in pending_deltas after character creation");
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
            // Frame now contains [EntityAssigned, CharacterCreated] — find CharacterCreated.
            match frame.events.iter().find(|e| matches!(e, DeltaEvent::CharacterCreated(_))) {
                Some(DeltaEvent::CharacterCreated(resp)) => {
                    (resp.final_stats.to_vec(), resp.congenital_traits.clone())
                }
                Some(other) => panic!("unexpected event type: {:?}", other),
                None => panic!("CharacterCreated not found in frame events: {:?}", frame.events),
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
// Test A: connect fires — entity IS registered, but no EntitySpawned/EntityAssigned emitted
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_connect_no_spawn_emitted() {
    let world = setup_world();
    let mut counter = EntityCounter::new();

    // Build NetworkState with NO pre-existing entities.
    let (_cc_tx_dummy, cc_rx) = mpsc::channel::<CharacterCreationRequest_>(32);
    let (_ns_tx_dummy, ns_rx) = mpsc::channel::<NameSuggestionRequest_>(32);

    let (egress_tx, mut egress_rx) = mpsc::channel::<TickFrame>(16);
    let mut egress_senders = BTreeMap::new();
    egress_senders.insert(0u16, egress_tx);

    let net = NetworkState {
        ingress_queues: Arc::new(Mutex::new(BTreeMap::new())),
        egress_senders: Arc::new(Mutex::new(egress_senders)),
        client_cells: Arc::new(Mutex::new(BTreeMap::new())),
        entity_ownership: Arc::new(Mutex::new(BTreeMap::new())),
        entity_flecs_ids: Arc::new(Mutex::new(BTreeMap::new())),
        flat_grid: Arc::new(crate::spatial::flat_grid::FlatGrid::new(0.001)),
        pending_deltas: Arc::new(Mutex::new(Vec::new())),
        server_tick: Arc::new(std::sync::atomic::AtomicU32::new(0)),
        connect_events: Arc::new(Mutex::new(vec![0u16])),
        disconnect_events: Arc::new(Mutex::new(Vec::new())),
        char_creation_rx: Arc::new(Mutex::new(cc_rx)),
        name_suggestion_rx: Arc::new(Mutex::new(ns_rx)),
    };

    // Process connect events.
    process_connect_events(&world, &net, &mut counter, 0);

    // entity_flecs_ids must have exactly ONE entry (connection entity registered).
    {
        let flecs_ids = net.entity_flecs_ids.lock().unwrap();
        assert_eq!(
            flecs_ids.len(),
            1,
            "exactly one connection entity should be registered in entity_flecs_ids after connect"
        );
    }

    // entity_ownership must map the entity to client 0.
    {
        let ownership = net.entity_ownership.lock().unwrap();
        assert_eq!(
            ownership.len(),
            1,
            "exactly one ownership entry after connect"
        );
        let owner = ownership.values().next().copied();
        assert_eq!(owner, Some(0u16), "connection entity must be owned by client 0");
    }

    // pending_deltas must be EMPTY — no EntitySpawned broadcast on connect.
    let deltas = crate::sim::tick::collect_delta_events(&net);
    assert!(
        deltas.is_empty(),
        "pending_deltas must be empty after connect (EntitySpawned deferred to creation): {:?}",
        deltas
    );

    // No EntityAssigned frame should be sent to the egress channel.
    assert!(
        egress_rx.try_recv().is_err(),
        "no EntityAssigned should be sent to egress on connect (deferred to creation)"
    );
}

// ---------------------------------------------------------------------------
// Test B: after connect, creation drain emits EntitySpawned + EntityAssigned and registers entity
// ---------------------------------------------------------------------------

#[tokio::test]
async fn tick_creation_drain_emits_spawn_and_assigned() {
    let world = setup_world();
    let mut counter = EntityCounter::new();
    let name_gen = CultureNameGen::new();
    let cellinfo = make_cellinfo();

    // Step 1: connect client 0 (reuse the channel pattern from Test A).
    let (cc_tx, cc_rx) = mpsc::channel::<CharacterCreationRequest_>(32);
    let (_ns_tx_dummy, ns_rx) = mpsc::channel::<NameSuggestionRequest_>(32);

    let (egress_tx, mut egress_rx) = mpsc::channel::<TickFrame>(32);
    let mut egress_senders = BTreeMap::new();
    egress_senders.insert(0u16, egress_tx);

    let net = NetworkState {
        ingress_queues: Arc::new(Mutex::new(BTreeMap::new())),
        egress_senders: Arc::new(Mutex::new(egress_senders)),
        client_cells: Arc::new(Mutex::new(BTreeMap::new())),
        entity_ownership: Arc::new(Mutex::new(BTreeMap::new())),
        entity_flecs_ids: Arc::new(Mutex::new(BTreeMap::new())),
        flat_grid: Arc::new(crate::spatial::flat_grid::FlatGrid::new(0.001)),
        pending_deltas: Arc::new(Mutex::new(Vec::new())),
        server_tick: Arc::new(std::sync::atomic::AtomicU32::new(0)),
        connect_events: Arc::new(Mutex::new(vec![0u16])),
        disconnect_events: Arc::new(Mutex::new(Vec::new())),
        char_creation_rx: Arc::new(Mutex::new(cc_rx)),
        name_suggestion_rx: Arc::new(Mutex::new(ns_rx)),
    };

    // Process connect event (registers connection entity, no spawn emitted).
    process_connect_events(&world, &net, &mut counter, 0);

    // Verify connect registered one entity.
    let conn_entity_id = {
        let flecs_ids = net.entity_flecs_ids.lock().unwrap();
        assert_eq!(flecs_ids.len(), 1, "one connection entity after connect");
        *flecs_ids.keys().next().unwrap()
    };

    // Drain egress from connect (should be empty — no EntityAssigned on connect).
    assert!(egress_rx.try_recv().is_err(), "no frame from connect (pre-condition)");

    // Step 2: push a valid creation request for client 0.
    let (resp_tx, mut resp_rx) = mpsc::channel::<TickFrame>(8);
    cc_tx
        .try_send((0u16, valid_request(42), resp_tx))
        .expect("cc_tx send should succeed");

    // Run drain_character_creation_requests.
    drain_character_creation_requests(&world, &net, &mut counter, &name_gen, &cellinfo, 1);

    // (a) pending_deltas contains exactly one EntitySpawned for the PlayerCharacter.
    let deltas = crate::sim::tick::collect_delta_events(&net);
    let spawned: Vec<_> = deltas.iter().filter(|e| matches!(e, DeltaEvent::EntitySpawned { .. })).collect();
    assert_eq!(
        spawned.len(),
        1,
        "exactly one EntitySpawned should be in pending_deltas after creation: {:?}",
        deltas
    );
    // The spawn_cell in EntitySpawned must be nonzero.
    if let DeltaEvent::EntitySpawned { cell, .. } = spawned[0] {
        assert!(*cell > 0, "EntitySpawned.cell must be nonzero");
    }

    // (b) direct egress frame contains EntityAssigned and CharacterCreated.
    let frame = resp_rx
        .try_recv()
        .expect("egress should have received a TickFrame after creation");
    let has_assigned = frame.events.iter().any(|e| matches!(e, DeltaEvent::EntityAssigned { .. }));
    let has_char_created = frame.events.iter().any(|e| matches!(e, DeltaEvent::CharacterCreated(_)));
    assert!(has_assigned, "egress frame must contain EntityAssigned: {:?}", frame.events);
    assert!(has_char_created, "egress frame must contain CharacterCreated: {:?}", frame.events);

    // (c) entity_ownership has TWO entries: connection entity + PlayerCharacter entity.
    {
        let ownership = net.entity_ownership.lock().unwrap();
        assert_eq!(
            ownership.len(),
            2,
            "entity_ownership must have 2 entries (connection + player character): {:?}",
            ownership
        );
        // Both must be owned by client 0.
        for (&_eid, &cid) in ownership.iter() {
            assert_eq!(cid, 0u16, "all entities must be owned by client 0");
        }
    }

    // (d) entity_flecs_ids has TWO entries.
    {
        let flecs_ids = net.entity_flecs_ids.lock().unwrap();
        assert_eq!(
            flecs_ids.len(),
            2,
            "entity_flecs_ids must have 2 entries after creation: {:?}",
            flecs_ids
        );
        // The original connection entity must still be present.
        assert!(
            flecs_ids.contains_key(&conn_entity_id),
            "original connection entity must still be in entity_flecs_ids"
        );
    }

    // (e) client_cells maps client 0 to the spawn_cell from CharacterCreated.
    let spawn_cell_from_event = if let Some(DeltaEvent::CharacterCreated(resp)) =
        frame.events.iter().find(|e| matches!(e, DeltaEvent::CharacterCreated(_)))
    {
        resp.spawn_cell
    } else {
        panic!("CharacterCreated event not found in frame");
    };

    {
        let cells = net.client_cells.lock().unwrap();
        let client_cell = cells.get(&0u16).copied();
        assert_eq!(
            client_cell,
            Some(spawn_cell_from_event),
            "client_cells[0] must equal spawn_cell from CharacterCreated"
        );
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
