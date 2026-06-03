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
//! - **Append-only policy:** postcard encodes enums by variant index (0-based). Inserting
//!   a new variant mid-sequence shifts all higher indices, corrupting existing serialized
//!   data. New variants MUST be appended at the END of each enum (T-03.1-01 mitigation).

use crate::character_creation::{
    CharacterCreationRequest, CharacterCreationResponse, NameSuggestionRequest,
    NameSuggestionResponse,
};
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
    /// Request a RegionManifest for macro→micro zoom transition (CLIENT-06).
    ///
    /// Routes through the existing action channel. Server-side routing to the
    /// StreamingCoordinator is owned by 03-02 Task 4 (BLOCKER D).
    ManifestRequest(RegionManifestRequest),
    // --- Phase 3.1 additions: append-only, never insert above ---
    /// Submit a character creation form. Server validates and responds via DeltaEvent::CharacterCreated.
    CharacterCreate(CharacterCreationRequest),
    /// Request culturally appropriate name suggestions. Server responds via DeltaEvent::NameSuggestions.
    RequestNameSuggestions(NameSuggestionRequest),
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
    // --- Phase 3.1 additions: append-only, never insert above ---
    /// Character creation succeeded. Carries the full creation result.
    CharacterCreated(CharacterCreationResponse),
    /// Name suggestions in response to ClientAction::RequestNameSuggestions.
    NameSuggestions(NameSuggestionResponse),
    /// Character creation failed. `reason` is a human-readable error message.
    CharacterCreationFailed { reason: String },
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

// ---------------------------------------------------------------------------
// RegionManifest wire types (WORLD-12)
//
// These are RENDER-side types — f32 fields are OK here (not sim paths).
// prefetch_neighbors is capped at 8 server-side for DoS mitigation (T-03-02).
// ---------------------------------------------------------------------------

/// Level-of-detail tier for a RegionManifest request/response.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ManifestLod {
    /// Cell cluster — metadata only, no terrain height samples.
    Region,
    /// Full 1:1 micro — terrain height samples + burg pins.
    Cell,
}

/// Client→server manifest request.
///
/// `prefetch_neighbors` is capped at 8 server-side (DoS mitigation per T-03-02).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RegionManifestRequest {
    /// The Azgaar cell ID being requested.
    pub cell_id: u32,
    /// Desired level of detail.
    pub lod: ManifestLod,
    /// Camera-prefetched neighbor cells (capped at 8 server-side for DoS mitigation).
    pub prefetch_neighbors: Vec<u32>,
}

/// Height sample grid for a Voronoi cell's terrain.
///
/// Samples are in row-major order (row 0 = top of cell bbox).
/// f32 height values in [0, 100] (Azgaar scale) — render path, float OK.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct HeightGrid {
    /// Grid width in samples.
    pub width: u16,
    /// Grid height in samples.
    pub height: u16,
    /// Height values in [0, 100] (Azgaar scale). Render path — float OK.
    pub samples: Vec<f32>,
}

/// A structure/prop placeholder in a cell for micro view rendering (D-07, Phase 03.2).
///
/// Positions are relative to the cell polygon AABB ([0,1] space, same as BurgPin).
/// struct_type dispatch: 0 = building box, 1 = resource diamond, 2 = well/circle.
///
/// APPEND-ONLY: never insert fields before existing ones.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct StructurePin {
    pub struct_id: u32,
    pub x_cell_rel: f32,
    pub y_cell_rel: f32,
    pub struct_type: u8,
}

/// A burg (town/city) location pinned within a cell, for micro view spatial reference.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct BurgPin {
    /// Azgaar burg ID.
    pub burg_id: u32,
    /// X position within the cell, normalized [0,1] relative to cell bbox.
    pub x_cell_rel: f32,
    /// Y position within the cell, normalized [0,1] relative to cell bbox.
    pub y_cell_rel: f32,
    /// Index into the connection-time name table.
    pub name_idx: u16,
}

/// Server→client manifest response.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RegionManifest {
    /// The Azgaar cell ID this manifest covers.
    pub cell_id: u32,
    /// Level of detail served.
    pub lod: ManifestLod,
    /// Height sample grid for terrain mesh generation (64×64 recommended).
    pub height_samples: HeightGrid,
    /// Burg pins for spatial reference in micro view (D-07).
    pub burg_pins: Vec<BurgPin>,
    /// Server tick when this manifest was generated.
    pub server_tick: u32,
    /// Structure/prop placeholder pins for micro view rendering (D-07, Phase 03.2).
    ///
    /// APPEND-ONLY: this field must remain the LAST field in RegionManifest.
    pub structures: Vec<StructurePin>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::character_creation::{
        CharacterCreationRequest, CharacterCreationResponse, CongenitalTraitEntry,
        NameSuggestionRequest, NameSuggestionResponse,
    };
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

    /// Test 7: RegionManifestRequest with prefetch_neighbors round-trips via postcard.
    #[test]
    fn region_manifest_request_roundtrip() {
        let req = RegionManifestRequest {
            cell_id: 42,
            lod: ManifestLod::Cell,
            prefetch_neighbors: vec![43, 44],
        };
        let bytes = postcard::to_allocvec(&req).expect("serialize RegionManifestRequest");
        let decoded: RegionManifestRequest =
            postcard::from_bytes(&bytes).expect("deserialize RegionManifestRequest");
        assert_eq!(decoded.cell_id, 42);
        assert_eq!(decoded.prefetch_neighbors, vec![43, 44]);
        matches!(decoded.lod, ManifestLod::Cell);
    }

    /// Test 8: RegionManifest with a 64x64 HeightGrid round-trips via postcard.
    #[test]
    fn region_manifest_roundtrip() {
        let samples: Vec<f32> = (0..4096).map(|i| (i % 100) as f32).collect();
        let manifest = RegionManifest {
            cell_id: 99,
            lod: ManifestLod::Region,
            height_samples: HeightGrid {
                width: 64,
                height: 64,
                samples,
            },
            burg_pins: vec![BurgPin {
                burg_id: 7,
                x_cell_rel: 0.3,
                y_cell_rel: 0.7,
                name_idx: 2,
            }],
            server_tick: 1234,
            structures: vec![],
        };
        let bytes = postcard::to_allocvec(&manifest).expect("serialize RegionManifest");
        let decoded: RegionManifest =
            postcard::from_bytes(&bytes).expect("deserialize RegionManifest");
        assert_eq!(decoded.cell_id, 99);
        assert_eq!(decoded.server_tick, 1234);
        assert_eq!(decoded.height_samples.width, 64);
        assert_eq!(decoded.height_samples.height, 64);
        assert_eq!(decoded.height_samples.samples.len(), 4096);
        assert_eq!(decoded.burg_pins.len(), 1);
        assert_eq!(decoded.burg_pins[0].burg_id, 7);
    }

    /// Test T2-1: ClientAction::CharacterCreate round-trips and existing variants unaffected.
    #[test]
    fn client_action_character_create_roundtrip() {
        let req = CharacterCreationRequest {
            culture_id: 5,
            origin_class_id: 12,
            chosen_name: "Brennan".to_string(),
            client_seed: 0x1234_5678_9ABC_DEF0,
        };
        let action = ClientAction::CharacterCreate(req);
        let frame = ActionFrame { tick: 10, action };
        let bytes = postcard::to_allocvec(&frame).expect("serialize CharacterCreate");
        let decoded: ActionFrame = postcard::from_bytes(&bytes).expect("deserialize CharacterCreate");
        match decoded.action {
            ClientAction::CharacterCreate(r) => {
                assert_eq!(r.culture_id, 5);
                assert_eq!(r.origin_class_id, 12);
                assert_eq!(r.chosen_name, "Brennan");
                assert_eq!(r.client_seed, 0x1234_5678_9ABC_DEF0);
            }
            _ => panic!("expected CharacterCreate"),
        }

        // Verify existing variants still round-trip (regression guard)
        let ping = ActionFrame { tick: 1, action: ClientAction::Ping };
        let bytes = postcard::to_allocvec(&ping).expect("serialize Ping");
        let decoded: ActionFrame = postcard::from_bytes(&bytes).expect("deserialize Ping");
        matches!(decoded.action, ClientAction::Ping);
    }

    /// Test T2-2: ClientAction::RequestNameSuggestions round-trips.
    #[test]
    fn client_action_request_name_suggestions_roundtrip() {
        let req = NameSuggestionRequest { culture_id: 3, count: 8 };
        let action = ClientAction::RequestNameSuggestions(req);
        let frame = ActionFrame { tick: 5, action };
        let bytes = postcard::to_allocvec(&frame).expect("serialize RequestNameSuggestions");
        let decoded: ActionFrame = postcard::from_bytes(&bytes).expect("deserialize RequestNameSuggestions");
        match decoded.action {
            ClientAction::RequestNameSuggestions(r) => {
                assert_eq!(r.culture_id, 3);
                assert_eq!(r.count, 8);
            }
            _ => panic!("expected RequestNameSuggestions"),
        }
    }

    /// Test T2-3: DeltaEvent::CharacterCreated round-trips.
    #[test]
    fn delta_event_character_created_roundtrip() {
        let resp = CharacterCreationResponse {
            entity_id: EntityId::new(0, 0, 99),
            spawn_cell: 500,
            final_stats: [10, 12, 8, 14, 11, 9],
            congenital_traits: vec![CongenitalTraitEntry { trait_id: 3, level: 1 }],
            starting_skills: vec![(0u8, 1u8)],
            faction_id: 2,
            faction_name: "The Free Companies".to_string(),
            culture_name: "Lowlander".to_string(),
        };
        let event = DeltaEvent::CharacterCreated(resp);
        let bytes = postcard::to_allocvec(&event).expect("serialize CharacterCreated");
        let decoded: DeltaEvent = postcard::from_bytes(&bytes).expect("deserialize CharacterCreated");
        match decoded {
            DeltaEvent::CharacterCreated(r) => {
                assert_eq!(r.entity_id, EntityId::new(0, 0, 99));
                assert_eq!(r.spawn_cell, 500);
                assert_eq!(r.final_stats, [10, 12, 8, 14, 11, 9]);
                assert_eq!(r.faction_name, "The Free Companies");
            }
            _ => panic!("expected CharacterCreated"),
        }
    }

    /// Test T2-4: DeltaEvent::NameSuggestions round-trips.
    #[test]
    fn delta_event_name_suggestions_roundtrip() {
        let resp = NameSuggestionResponse {
            names: vec!["Aldric".to_string(), "Caelia".to_string()],
        };
        let event = DeltaEvent::NameSuggestions(resp);
        let bytes = postcard::to_allocvec(&event).expect("serialize NameSuggestions");
        let decoded: DeltaEvent = postcard::from_bytes(&bytes).expect("deserialize NameSuggestions");
        match decoded {
            DeltaEvent::NameSuggestions(r) => {
                assert_eq!(r.names.len(), 2);
                assert_eq!(r.names[0], "Aldric");
            }
            _ => panic!("expected NameSuggestions"),
        }
    }

    /// Test T2-5: DeltaEvent::CharacterCreationFailed round-trips.
    #[test]
    fn delta_event_character_creation_failed_roundtrip() {
        let event = DeltaEvent::CharacterCreationFailed {
            reason: "Name contains forbidden characters".to_string(),
        };
        let bytes = postcard::to_allocvec(&event).expect("serialize CharacterCreationFailed");
        let decoded: DeltaEvent = postcard::from_bytes(&bytes).expect("deserialize CharacterCreationFailed");
        match decoded {
            DeltaEvent::CharacterCreationFailed { reason } => {
                assert_eq!(reason, "Name contains forbidden characters");
            }
            _ => panic!("expected CharacterCreationFailed"),
        }
    }

    /// Test region_manifest_structures_roundtrip: RegionManifest with one StructurePin round-trips.
    #[test]
    fn region_manifest_structures_roundtrip() {
        let samples: Vec<f32> = (0..4096).map(|i| (i % 100) as f32).collect();
        let manifest = RegionManifest {
            cell_id: 1,
            lod: ManifestLod::Cell,
            height_samples: HeightGrid { width: 64, height: 64, samples },
            burg_pins: vec![],
            server_tick: 1,
            structures: vec![StructurePin {
                struct_id: 1,
                x_cell_rel: 0.5,
                y_cell_rel: 0.3,
                struct_type: 0,
            }],
        };
        let bytes = postcard::to_allocvec(&manifest).expect("serialize");
        let decoded: RegionManifest = postcard::from_bytes(&bytes).expect("deserialize");
        assert_eq!(decoded.structures.len(), 1);
        assert_eq!(decoded.structures[0].struct_id, 1);
        assert!((decoded.structures[0].x_cell_rel - 0.5).abs() < 1e-5);
        assert!((decoded.structures[0].y_cell_rel - 0.3).abs() < 1e-5);
        assert_eq!(decoded.structures[0].struct_type, 0);
    }

    /// Test region_manifest_empty_structures_roundtrip: empty structures; burg_pins unaffected.
    #[test]
    fn region_manifest_empty_structures_roundtrip() {
        let manifest = RegionManifest {
            cell_id: 2,
            lod: ManifestLod::Cell,
            height_samples: HeightGrid { width: 1, height: 1, samples: vec![0.0] },
            burg_pins: vec![BurgPin { burg_id: 3, x_cell_rel: 0.1, y_cell_rel: 0.2, name_idx: 0 }],
            server_tick: 2,
            structures: vec![],
        };
        let bytes = postcard::to_allocvec(&manifest).expect("serialize");
        let decoded: RegionManifest = postcard::from_bytes(&bytes).expect("deserialize");
        assert!(decoded.structures.is_empty());
        assert_eq!(decoded.burg_pins.len(), 1);
        assert_eq!(decoded.burg_pins[0].burg_id, 3);
    }

    /// Test struct_type_values: struct_type 0, 1, 2 each compile and round-trip.
    #[test]
    fn struct_type_values() {
        for t in [0u8, 1u8, 2u8] {
            let pin = StructurePin { struct_id: t as u32, x_cell_rel: 0.0, y_cell_rel: 0.0, struct_type: t };
            let manifest = RegionManifest {
                cell_id: 0,
                lod: ManifestLod::Cell,
                height_samples: HeightGrid { width: 1, height: 1, samples: vec![0.0] },
                burg_pins: vec![],
                server_tick: 0,
                structures: vec![pin],
            };
            let bytes = postcard::to_allocvec(&manifest).expect("serialize");
            let decoded: RegionManifest = postcard::from_bytes(&bytes).expect("deserialize");
            assert_eq!(decoded.structures[0].struct_type, t);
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
