//! Entity-ID token schema (D-09) — frozen in Plan 01.
//!
//! Layout: [shard_id: bits 63-48][generation: bits 47-32][seq: bits 31-0]
//!
//! - shard_id: u16  — identifies the ECW worker shard (0 for P1 single-node)
//! - generation: u16 — entity generation counter (allows reuse of seq slots)
//! - seq: u32 — monotonic per-shard sequence number
//!
//! This schema is frozen here and used by all subsequent plans. Do not change
//! the bit layout without a migration plan — it is embedded in network protocol
//! frames and persistence records.

use std::collections::BTreeMap;

/// Packed u64 entity identifier with embedded shard, generation, and sequence.
///
/// See module-level docs for the bit layout.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
pub struct EntityId(pub u64);

impl EntityId {
    /// Pack a new EntityId from its three components.
    pub fn new(shard_id: u16, generation: u16, seq: u32) -> Self {
        let packed = ((shard_id as u64) << 48)
            | ((generation as u64) << 32)
            | (seq as u64);
        EntityId(packed)
    }

    /// Extract the shard_id (bits 63-48).
    pub fn shard_id(self) -> u16 {
        (self.0 >> 48) as u16
    }

    /// Extract the generation counter (bits 47-32).
    pub fn generation(self) -> u16 {
        ((self.0 >> 32) & 0xFFFF) as u16
    }

    /// Extract the monotonic sequence number (bits 31-0).
    pub fn seq(self) -> u32 {
        (self.0 & 0xFFFF_FFFF) as u32
    }
}

/// Entity type classification used as BTreeMap key for monotonic sequence counters.
///
/// Each EntityKind has its own counter, preventing cross-kind ID collisions and
/// enabling deterministic ordering (BTreeMap) per D-07.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
pub enum EntityKind {
    Cell,
    Burg,
    Faction,
    Province,
    River,
    TradeRoute,
    Garrison,
    /// Player character entity kind — added Phase 3.1 for player EntityId allocation.
    PlayerCharacter,
}

/// Monotonic entity sequence counter per kind, using BTreeMap for determinism (D-07).
///
/// Panics on u32::MAX overflow with an explicit message to prevent silent wraparound
/// that would create duplicate EntityId tokens (T-01-02 mitigation).
#[derive(Debug, Default)]
pub struct EntityCounter {
    counters: BTreeMap<EntityKind, u32>,
}

impl EntityCounter {
    /// Create a new counter with all kinds at zero.
    pub fn new() -> Self {
        Self {
            counters: BTreeMap::new(),
        }
    }

    /// Return the next sequence number for the given kind and advance the counter.
    ///
    /// # Panics
    ///
    /// Panics if the counter for `kind` has reached `u32::MAX`, which would cause
    /// wraparound and duplicate EntityId tokens.
    pub fn next(&mut self, kind: EntityKind) -> u32 {
        let counter = self.counters.entry(kind).or_insert(0);
        if *counter == u32::MAX {
            panic!(
                "EntityId seq counter overflow — shard 0 exhausted for kind {:?}",
                kind
            );
        }
        let seq = *counter;
        *counter += 1;
        seq
    }

    /// Allocate the next EntityId for a live connected player on the given shard.
    ///
    /// Uses `EntityKind::PlayerCharacter` for player entity ID allocation (added Phase 3.1).
    ///
    /// Generation is fixed at 0 for P2/P3 (no entity recycling yet).
    pub fn next_id(&mut self, shard_id: u16) -> EntityId {
        let seq = self.next(EntityKind::PlayerCharacter);
        EntityId::new(shard_id, 0, seq)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_pack_unpack() {
        let id = EntityId::new(0, 0, 42);
        assert_eq!(id.shard_id(), 0);
        assert_eq!(id.generation(), 0);
        assert_eq!(id.seq(), 42);
    }

    #[test]
    fn bit_layout_all_fields() {
        let id = EntityId::new(1, 2, 3);
        assert_eq!(id.shard_id(), 1);
        assert_eq!(id.generation(), 2);
        assert_eq!(id.seq(), 3);
    }

    #[test]
    fn counter_monotonic() {
        let mut c = EntityCounter::new();
        assert_eq!(c.next(EntityKind::Burg), 0);
        assert_eq!(c.next(EntityKind::Burg), 1);
        assert_eq!(c.next(EntityKind::Cell), 0); // independent counter per kind
    }

    /// Test 1 (Task 2): EntityKind::PlayerCharacter is a valid BTreeMap key and EntityCounter works.
    #[test]
    fn entity_kind_player_character_btreemap_and_counter() {
        let mut c = EntityCounter::new();
        // PlayerCharacter counter starts at 0 independently
        assert_eq!(c.next(EntityKind::PlayerCharacter), 0);
        assert_eq!(c.next(EntityKind::PlayerCharacter), 1);
        // Garrison counter is unaffected
        assert_eq!(c.next(EntityKind::Garrison), 0);
        // PlayerCharacter can be used as a BTreeMap key
        let mut map: std::collections::BTreeMap<EntityKind, u32> = std::collections::BTreeMap::new();
        map.insert(EntityKind::PlayerCharacter, 42);
        assert_eq!(map.get(&EntityKind::PlayerCharacter), Some(&42));
    }

    /// Test: next_id uses EntityKind::PlayerCharacter for player entity allocation (Phase 3.1).
    #[test]
    fn next_id_uses_player_character_kind() {
        let mut c = EntityCounter::new();
        let id = c.next_id(1);
        assert_eq!(id.shard_id(), 1);
        assert_eq!(id.generation(), 0);
        assert_eq!(id.seq(), 0);
        // Second call increments PlayerCharacter counter, not Garrison
        let id2 = c.next_id(1);
        assert_eq!(id2.seq(), 1);
        // Garrison counter must still be at 0 (untouched by next_id)
        assert_eq!(c.next(EntityKind::Garrison), 0);
    }
}
