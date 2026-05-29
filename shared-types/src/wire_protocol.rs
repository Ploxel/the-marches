//! Wire protocol types for The Marches lockstep network protocol.
//!
//! These types are the single source of truth for all data that crosses the
//! client↔server QUIC boundary. Both `server-sim` and `client-gdext` import
//! from this module.
//!
//! # Design Constraints (from CONTEXT.md)
//!
//! - D-01: Move-only action set for P2. `Attack` and `Ritual` are declared but not wired.
//! - D-02: Server emits discrete events (`EntityMoved`, `EntitySpawned`, `EntityDespawned`).
//!   No continuous position broadcast.
//! - No f32/f64 anywhere. All positions are u32 cell IDs.
//! - serde derives use the inline `serde::` path (not `use serde::*`).

use crate::entity_id::EntityId;

/// A single logical action from a client for one tick.
///
/// The client sends one `ActionFrame` per tick on the unidirectional client→server stream.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ActionFrame {
    /// The tick number this action targets.
    pub tick: u32,
    /// The action the client is performing.
    pub action: ClientAction,
}

/// Client action variants (D-01).
///
/// `Attack` and `Ritual` are declared for schema completeness but are not wired
/// to game logic in P2.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ClientAction {
    /// Move a token from one cell to an adjacent cell.
    MoveToken {
        entity_id: EntityId,
        from_cell: u32,
        to_cell: u32,
    },
    /// Declared for P2 schema; not wired to combat logic until P4.
    Attack {
        attacker: EntityId,
        target: EntityId,
    },
    /// Declared for P2 schema; not wired to ritual logic until P6.
    Ritual {
        caster: EntityId,
        ritual_id: u16,
    },
    /// Keep-alive / latency probe.
    Ping,
}

/// A server→client delta frame sent once per lockstep tick.
///
/// Contains all entity events that occurred in this tick and are visible to
/// this client's AOI subscription.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct TickFrame {
    /// The tick number this frame corresponds to.
    pub tick: u32,
    /// Events that occurred in this tick, filtered to the client's AOI.
    pub events: Vec<DeltaEvent>,
}

/// A discrete entity state-change event emitted by the server (D-02).
///
/// Clients reconstruct their view from the stream of delta events.
/// No continuous position broadcast — entities move by cell-to-cell events only.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum DeltaEvent {
    /// An entity moved from one cell to an adjacent cell.
    EntityMoved {
        id: EntityId,
        from_cell: u32,
        to_cell: u32,
    },
    /// A new entity appeared in the client's AOI.
    EntitySpawned {
        id: EntityId,
        cell: u32,
        /// Faction owning this entity, encoded as a u16 index.
        owner_faction: u16,
    },
    /// An entity left the client's AOI or was destroyed.
    ///
    /// `cell` is the entity's last-known cell, carried so the server can
    /// AOI-filter the despawn correctly (WR-05) — without it, despawns could not
    /// be matched to a client's area of interest and tokens would linger forever.
    EntityDespawned { id: EntityId, cell: u32 },

    /// The client's own entity assignment — which entity is "theirs".
    ///
    /// Sent exactly once per connection after the server spawns the player entity.
    /// The client stores `entity_id` as its owned entity for send_move() calls.
    /// Not broadcast to other clients — only the owning client receives this.
    EntityAssigned { entity_id: EntityId },
}

/// A record of a single client action used for deterministic replay (D-18).
///
/// The server writes one `ReplayFrame` per received `ActionFrame` into the
/// binary replay log. Running the same frames through the deterministic tick
/// loop must produce the same `world_hash()` on any architecture (D-19).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ReplayFrame {
    /// The server tick at which this frame was processed.
    pub tick: u32,
    /// The originating client connection (newtype u16).
    pub client_id: u16,
    /// The action payload.
    pub action: ClientAction,
    /// The tick at which this frame arrived (may differ from `tick` if queued).
    pub arrived_at_tick: u32,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entity_id::EntityId;

    fn test_entity() -> EntityId {
        EntityId::new(0, 0, 42)
    }

    /// Test 1: ActionFrame serializes and round-trips via postcard.
    #[test]
    fn action_frame_roundtrip() {
        let frame = ActionFrame {
            tick: 7,
            action: ClientAction::Ping,
        };
        let bytes = postcard::to_allocvec(&frame).expect("serialize ActionFrame");
        let decoded: ActionFrame = postcard::from_bytes(&bytes).expect("deserialize ActionFrame");
        assert_eq!(decoded.tick, 7);
        matches!(decoded.action, ClientAction::Ping);
    }

    /// Test 2: ClientAction::MoveToken round-trips with entity_id, from_cell, to_cell intact.
    #[test]
    fn client_action_move_token_roundtrip() {
        let entity_id = test_entity();
        let action = ClientAction::MoveToken {
            entity_id,
            from_cell: 100,
            to_cell: 200,
        };
        let frame = ActionFrame { tick: 1, action };
        let bytes = postcard::to_allocvec(&frame).expect("serialize");
        let decoded: ActionFrame = postcard::from_bytes(&bytes).expect("deserialize");
        match decoded.action {
            ClientAction::MoveToken {
                entity_id: eid,
                from_cell,
                to_cell,
            } => {
                assert_eq!(eid, entity_id);
                assert_eq!(from_cell, 100);
                assert_eq!(to_cell, 200);
            }
            _ => panic!("expected MoveToken"),
        }
    }

    /// Test 3: ClientAction::Attack and ClientAction::Ritual compile and are declared variants.
    #[test]
    fn client_action_attack_and_ritual_compile() {
        let entity_id = test_entity();
        let _attack = ClientAction::Attack {
            attacker: entity_id,
            target: entity_id,
        };
        let _ritual = ClientAction::Ritual {
            caster: entity_id,
            ritual_id: 1,
        };
        // No assertion needed — compilation is the contract.
    }

    /// Test 4: TickFrame with empty events vec round-trips.
    #[test]
    fn tick_frame_empty_events_roundtrip() {
        let tf = TickFrame {
            tick: 42,
            events: vec![],
        };
        let bytes = postcard::to_allocvec(&tf).expect("serialize TickFrame");
        let decoded: TickFrame = postcard::from_bytes(&bytes).expect("deserialize TickFrame");
        assert_eq!(decoded.tick, 42);
        assert!(decoded.events.is_empty());
    }

    /// Test 5: DeltaEvent variants each round-trip correctly.
    #[test]
    fn delta_event_variants_roundtrip() {
        let id = test_entity();

        let moved = DeltaEvent::EntityMoved {
            id,
            from_cell: 10,
            to_cell: 11,
        };
        let bytes = postcard::to_allocvec(&moved).unwrap();
        let decoded: DeltaEvent = postcard::from_bytes(&bytes).unwrap();
        match decoded {
            DeltaEvent::EntityMoved {
                id: eid,
                from_cell,
                to_cell,
            } => {
                assert_eq!(eid, id);
                assert_eq!(from_cell, 10);
                assert_eq!(to_cell, 11);
            }
            _ => panic!("expected EntityMoved"),
        }

        let spawned = DeltaEvent::EntitySpawned {
            id,
            cell: 5,
            owner_faction: 3,
        };
        let bytes = postcard::to_allocvec(&spawned).unwrap();
        let decoded: DeltaEvent = postcard::from_bytes(&bytes).unwrap();
        match decoded {
            DeltaEvent::EntitySpawned {
                id: eid,
                cell,
                owner_faction,
            } => {
                assert_eq!(eid, id);
                assert_eq!(cell, 5);
                assert_eq!(owner_faction, 3);
            }
            _ => panic!("expected EntitySpawned"),
        }

        let despawned = DeltaEvent::EntityDespawned { id, cell: 77 };
        let bytes = postcard::to_allocvec(&despawned).unwrap();
        let decoded: DeltaEvent = postcard::from_bytes(&bytes).unwrap();
        match decoded {
            DeltaEvent::EntityDespawned { id: eid, cell } => {
                assert_eq!(eid, id);
                assert_eq!(cell, 77);
            }
            _ => panic!("expected EntityDespawned"),
        }
    }

    /// Test 6b: DeltaEvent::EntityAssigned round-trips.
    #[test]
    fn delta_event_entity_assigned_roundtrip() {
        let id = test_entity();
        let assigned = DeltaEvent::EntityAssigned { entity_id: id };
        let bytes = postcard::to_allocvec(&assigned).unwrap();
        let decoded: DeltaEvent = postcard::from_bytes(&bytes).unwrap();
        match decoded {
            DeltaEvent::EntityAssigned { entity_id } => {
                assert_eq!(entity_id, id);
            }
            _ => panic!("expected EntityAssigned"),
        }
    }

    /// Test 6: ReplayFrame round-trips preserving all four fields.
    #[test]
    fn replay_frame_roundtrip() {
        let id = test_entity();
        let rf = ReplayFrame {
            tick: 99,
            client_id: 7,
            action: ClientAction::MoveToken {
                entity_id: id,
                from_cell: 50,
                to_cell: 51,
            },
            arrived_at_tick: 100,
        };
        let bytes = postcard::to_allocvec(&rf).expect("serialize ReplayFrame");
        let decoded: ReplayFrame = postcard::from_bytes(&bytes).expect("deserialize ReplayFrame");
        assert_eq!(decoded.tick, 99);
        assert_eq!(decoded.client_id, 7);
        assert_eq!(decoded.arrived_at_tick, 100);
        match decoded.action {
            ClientAction::MoveToken {
                entity_id,
                from_cell,
                to_cell,
            } => {
                assert_eq!(entity_id, id);
                assert_eq!(from_cell, 50);
                assert_eq!(to_cell, 51);
            }
            _ => panic!("expected MoveToken"),
        }
    }
}
