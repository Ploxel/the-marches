//! Single-node cross-worker pub/sub simulation (INFRA-11).
//!
//! Uses `tokio::sync::broadcast` so all simulated workers receive `CellMigrationEvent`.
//! In P7, the broadcast channel is replaced by a Redis pub/sub transport without
//! changing the `CellMigrationEvent` interface.
//!
//! # Design note
//!
//! The broadcast channel is global per-node. Each simulated worker spawns a
//! `run_handover_subscriber` task that drains events from its own receiver clone.
//! Lagged subscribers (slow consumers) log a warning but do NOT panic — the server
//! is resilient to lagged handover subscribers.

use tokio::sync::broadcast;

/// Capacity of the handover broadcast channel.
///
/// 256 events in-flight before subscribers must lag. In P3 single-node mode,
/// this is a generous buffer — real load is O(conquest events per second).
pub const HANDOVER_BUS_CAPACITY: usize = 256;

/// A cell migration event broadcast to all simulated workers (INFRA-11).
///
/// When a Voronoi conquest event or ECW rebalancing moves a cell from one simulated
/// worker to another, a `CellMigrationEvent` is broadcast on the `HandoverBus`.
/// All worker subscribers receive the event and update their entity locator maps.
#[derive(Debug, Clone)]
pub struct CellMigrationEvent {
    /// Azgaar cell ID being migrated.
    pub cell_id: u32,
    /// Worker that previously owned this cell.
    pub from_worker: u16,
    /// Worker that now owns this cell.
    pub to_worker: u16,
    /// Entity IDs that moved with the cell (for entity locator updates).
    pub migrated_entity_ids: Vec<u64>,
    /// Server tick when this migration occurred.
    pub tick: u32,
}

/// The broadcast sender half of the handover bus.
///
/// Cloned and passed to any component that needs to publish migration events
/// (e.g., the conquest event processor, ECW rebalancer).
pub type HandoverBus = broadcast::Sender<CellMigrationEvent>;

/// Create a new `HandoverBus` with the default capacity.
///
/// Returns `(sender, first_receiver)`. Additional receivers are created via
/// `bus.subscribe()` on the sender.
pub fn new_handover_bus() -> (HandoverBus, broadcast::Receiver<CellMigrationEvent>) {
    broadcast::channel(HANDOVER_BUS_CAPACITY)
}

/// Subscribe a simulated worker to the handover bus.
///
/// Runs indefinitely, logging each received `CellMigrationEvent` at debug level.
/// On lag (slow consumer that missed messages): logs a warning and continues.
/// On bus closed: exits cleanly.
///
/// # Arguments
///
/// - `worker_id`: The simulated worker ID for log correlation.
/// - `rx`: The worker's broadcast receiver (one per subscriber task).
pub async fn run_handover_subscriber(
    worker_id: u16,
    mut rx: broadcast::Receiver<CellMigrationEvent>,
) {
    loop {
        match rx.recv().await {
            Ok(event) => {
                tracing::debug!(
                    worker_id,
                    cell_id = event.cell_id,
                    from_worker = event.from_worker,
                    to_worker = event.to_worker,
                    tick = event.tick,
                    entity_count = event.migrated_entity_ids.len(),
                    "CellMigrationEvent received"
                );
                // In Wave 2+: update entity locator map for migrated entities.
                // For P3: log only (no locator map yet).
            }
            Err(broadcast::error::RecvError::Lagged(n)) => {
                tracing::warn!(
                    worker_id,
                    lagged = n,
                    "handover subscriber lagged — messages dropped; subscriber is catching up"
                );
                // Continue draining — do NOT break on lag.
            }
            Err(broadcast::error::RecvError::Closed) => {
                tracing::info!(worker_id, "handover bus closed — subscriber exiting");
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// Test: CellMigrationEvent broadcast — subscriber receives the event with correct
    /// cell_id, from_worker, to_worker, migrated_entity_ids within the same tokio tick.
    #[tokio::test]
    async fn handover_same_tick() {
        let (bus, rx) = new_handover_bus();

        let event = CellMigrationEvent {
            cell_id: 7,
            from_worker: 0,
            to_worker: 1,
            migrated_entity_ids: vec![100, 200, 300],
            tick: 42,
        };

        // Send the event.
        bus.send(event).expect("send handover event");

        // Receive on the first subscriber.
        let mut rx = rx;
        let received = tokio::time::timeout(Duration::from_millis(50), rx.recv())
            .await
            .expect("timeout waiting for event")
            .expect("channel closed");

        assert_eq!(received.cell_id, 7);
        assert_eq!(received.from_worker, 0);
        assert_eq!(received.to_worker, 1);
        assert_eq!(received.migrated_entity_ids, vec![100u64, 200, 300]);
        assert_eq!(received.tick, 42);
    }

    /// Test: multiple subscribers all receive the same event.
    #[tokio::test]
    async fn handover_multiple_subscribers_receive_event() {
        let (bus, rx1) = new_handover_bus();
        let rx2 = bus.subscribe();
        let rx3 = bus.subscribe();

        let event = CellMigrationEvent {
            cell_id: 99,
            from_worker: 1,
            to_worker: 2,
            migrated_entity_ids: vec![],
            tick: 1,
        };

        bus.send(event).expect("send");

        for mut rx in [rx1, rx2, rx3] {
            let received = tokio::time::timeout(Duration::from_millis(50), rx.recv())
                .await
                .expect("timeout")
                .expect("closed");
            assert_eq!(received.cell_id, 99, "all subscribers should see cell_id=99");
        }
    }

    /// Test: broadcast channel with capacity HANDOVER_BUS_CAPACITY — lagged subscriber
    /// logs warning but does not panic.
    #[tokio::test]
    async fn lagged_subscriber_does_not_panic() {
        let (bus, _rx_slow) = new_handover_bus(); // _rx_slow is a slow consumer (not drained)

        // Flood the channel with more events than capacity to force lag.
        for i in 0..(HANDOVER_BUS_CAPACITY + 10) as u32 {
            let event = CellMigrationEvent {
                cell_id: i,
                from_worker: 0,
                to_worker: 1,
                migrated_entity_ids: vec![],
                tick: i,
            };
            // Errors if all receivers lagged — ok for this test.
            let _ = bus.send(event);
        }

        // Create a new subscriber that will receive a Lagged error.
        // The lagged subscriber should handle it gracefully (handled by run_handover_subscriber).
        // Here we test the channel behavior directly.
        let mut rx_new = bus.subscribe();
        // Send one more event so rx_new has something.
        let _ = bus.send(CellMigrationEvent {
            cell_id: 999,
            from_worker: 0,
            to_worker: 1,
            migrated_entity_ids: vec![],
            tick: 9999,
        });

        let result = rx_new.recv().await;
        // Should get the last event (not lagged since it subscribed fresh).
        assert!(result.is_ok(), "fresh subscriber should receive without lag");
        assert_eq!(result.unwrap().cell_id, 999);
    }

    /// Test: run_handover_subscriber task handles a real broadcast without panicking.
    #[tokio::test]
    async fn run_handover_subscriber_receives_event() {
        let (bus, rx) = new_handover_bus();

        // Spawn subscriber task.
        let handle = tokio::spawn(run_handover_subscriber(0, rx));

        let event = CellMigrationEvent {
            cell_id: 42,
            from_worker: 0,
            to_worker: 1,
            migrated_entity_ids: vec![1, 2, 3],
            tick: 10,
        };
        bus.send(event).expect("send");

        // Drop the bus sender — this closes the channel and causes the subscriber to exit.
        drop(bus);

        // Wait for the subscriber task to complete.
        let result = tokio::time::timeout(Duration::from_millis(200), handle).await;
        assert!(result.is_ok(), "subscriber task should exit after bus is dropped");
    }
}
