//! Home Anchoring grace timer (LIFE-08, D-15, D-16, D-17).
//!
//! # Design
//!
//! When a client disconnects, `handle_disconnect` spawns a 30-second grace task via
//! `tokio::select!`. During the window:
//! - If the client reconnects, `handle_reconnect` cancels the token → cancel branch fires
//!   → **no state change** (D-17: exploit prevention).
//! - If 30 seconds elapse without reconnect → sleep branch fires → `offline_callback`
//!   is called with the entity's home cell, triggering the `is_offline = true` ECS flip
//!   and recording the pending home teleport.
//!
//! # D-17 exploit prevention
//!
//! The home-cell teleport fires ONLY in the sleep(30s) branch, never on reconnect.
//! This prevents "disconnect to escape combat" exploits.

use std::time::Duration;

use shared_types::entity_id::EntityId;
use tokio_util::sync::CancellationToken;

/// Session state for an active Home Anchoring grace window.
///
/// Created when a client disconnects; passed to `handle_disconnect`.
/// The `cancel_token` is shared with the caller so `handle_reconnect` can cancel it.
pub struct HomeAnchorSession {
    /// The entity that disconnected.
    pub entity_id: EntityId,
    /// The bound Home cell (u32 CellId — no f64, D-07).
    pub home_cell: u32,
    /// Token shared between the caller and the spawned grace task.
    pub cancel_token: CancellationToken,
}

/// Start the 30-second grace timer for a disconnected entity.
///
/// Spawns a tokio task that races `sleep(30s)` vs `cancel_token.cancelled()`.
///
/// **Sleep branch (grace window expired):** calls `offline_callback(entity_id, home_cell)`
/// to flip `is_offline = true` and record the pending home teleport.
///
/// **Cancel branch (reconnected within window):** logs reconnect, no state change (D-17).
///
/// # Arguments
///
/// * `session` - Home anchor session (takes ownership; the token lives inside).
/// * `offline_callback` - Closure called only if the grace window expires.
///   The closure receives `(entity_id, home_cell)` and must apply the ECS mutation.
///   The closure is `Send + 'static` so it can be sent to the spawned task.
pub async fn handle_disconnect<F>(session: HomeAnchorSession, offline_callback: F)
where
    F: FnOnce(EntityId, u32) + Send + 'static,
{
    let cancel = session.cancel_token.clone();
    tokio::spawn(async move {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(30)) => {
                tracing::info!(
                    entity_id = session.entity_id.0,
                    home_cell = session.home_cell,
                    "grace window expired — transitioning to offline NPC"
                );
                // D-17: teleport callback fires ONLY here, never in the cancel branch.
                offline_callback(session.entity_id, session.home_cell);
            }
            _ = cancel.cancelled() => {
                tracing::info!(
                    entity_id = session.entity_id.0,
                    "client reconnected within grace window — no state change"
                );
                // D-17: intentionally empty — do NOT move the entity to home_cell here.
            }
        }
    });
}

/// Cancel the grace timer for a reconnecting entity.
///
/// Calling this within the 30-second window triggers the cancel branch of the
/// `tokio::select!` in `handle_disconnect`, which logs and exits without calling
/// `offline_callback`. If the timer has already fired, the cancel is a no-op.
///
/// # D-17 compliance
///
/// This function ONLY cancels the timer. It does NOT move the entity to home_cell.
/// Home-cell teleport is exclusively handled by the `offline_callback` in the sleep branch.
pub fn handle_reconnect(session: &HomeAnchorSession) {
    session.cancel_token.cancel();
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    use shared_types::entity_id::EntityId;
    use tokio_util::sync::CancellationToken;

    use super::*;

    fn make_session() -> HomeAnchorSession {
        HomeAnchorSession {
            entity_id: EntityId(42),
            home_cell: 7,
            cancel_token: CancellationToken::new(),
        }
    }

    /// Test 1: After grace window expires (~31s), the offline_callback is called.
    /// We use start_paused = true so tokio auto-advances time when the runtime is idle.
    #[tokio::test(start_paused = true)]
    async fn home_anchor_offline_callback_fires_after_timeout() {
        let session = make_session();
        let fired = Arc::new(AtomicBool::new(false));
        let fired_clone = Arc::clone(&fired);

        handle_disconnect(session, move |_entity_id, _home_cell| {
            fired_clone.store(true, Ordering::SeqCst);
        })
        .await;

        // Sleep 31 seconds in paused-time mode: tokio will auto-advance the clock,
        // waking our sleep AND the spawned task's sleep simultaneously.
        tokio::time::sleep(Duration::from_secs(31)).await;
        // Give the runtime multiple yields to let the spawned task's callback run.
        for _ in 0..10 {
            tokio::task::yield_now().await;
        }

        assert!(
            fired.load(Ordering::SeqCst),
            "offline_callback must fire after 30s grace window expires"
        );
    }

    /// Test 2: handle_reconnect called within the window cancels the token;
    /// the spawned task completes via the cancel branch (not the sleep branch).
    #[tokio::test(start_paused = true)]
    async fn home_anchor_reconnect_within_window_cancels_timer() {

        let session = make_session();
        let fired = Arc::new(AtomicBool::new(false));
        let fired_clone = Arc::clone(&fired);

        // Clone the token before moving session into handle_disconnect.
        let token = session.cancel_token.clone();

        handle_disconnect(session, move |_entity_id, _home_cell| {
            fired_clone.store(true, Ordering::SeqCst);
        })
        .await;

        // Cancel immediately (simulating reconnect within 5 seconds).
        tokio::time::sleep(Duration::from_secs(5)).await;
        // Create a temporary session handle just to call handle_reconnect.
        let tmp = HomeAnchorSession {
            entity_id: EntityId(42),
            home_cell: 7,
            cancel_token: token,
        };
        handle_reconnect(&tmp);

        // Give the runtime multiple opportunities to poll the spawned task.
        for _ in 0..10 {
            tokio::task::yield_now().await;
        }

        assert!(
            !fired.load(Ordering::SeqCst),
            "offline_callback must NOT fire when reconnect cancels within grace window"
        );
    }

    /// Test 3: handle_reconnect called after the timer fires has no effect.
    #[tokio::test(start_paused = true)]
    async fn home_anchor_reconnect_after_expiry_is_noop() {

        let session = make_session();
        let fired = Arc::new(AtomicBool::new(false));
        let fired_clone = Arc::clone(&fired);
        let token = session.cancel_token.clone();

        handle_disconnect(session, move |_entity_id, _home_cell| {
            fired_clone.store(true, Ordering::SeqCst);
        })
        .await;

        // Let the timer expire.
        tokio::time::sleep(Duration::from_secs(31)).await;
        for _ in 0..10 {
            tokio::task::yield_now().await;
        }

        // Now reconnect after expiry — should be no-op.
        let tmp = HomeAnchorSession {
            entity_id: EntityId(42),
            home_cell: 7,
            cancel_token: token,
        };
        handle_reconnect(&tmp);
        for _ in 0..5 {
            tokio::task::yield_now().await;
        }

        // Callback already fired from sleep branch; cancel after is harmless.
        assert!(
            fired.load(Ordering::SeqCst),
            "offline_callback must have fired (timer already expired); reconnect after is noop"
        );
    }

    /// Test 4: Two rapid disconnect/reconnect cycles do not leave a dangling offline task.
    #[tokio::test(start_paused = true)]
    async fn home_anchor_two_cycles_no_dangling_task() {

        // Cycle 1: disconnect → reconnect quickly.
        let session1 = HomeAnchorSession {
            entity_id: EntityId(99),
            home_cell: 3,
            cancel_token: CancellationToken::new(),
        };
        let fired1 = Arc::new(AtomicBool::new(false));
        let fired1_clone = Arc::clone(&fired1);
        let token1 = session1.cancel_token.clone();

        handle_disconnect(session1, move |_e, _c| {
            fired1_clone.store(true, Ordering::SeqCst);
        })
        .await;

        // Reconnect before timer fires.
        let tmp1 = HomeAnchorSession {
            entity_id: EntityId(99),
            home_cell: 3,
            cancel_token: token1,
        };
        handle_reconnect(&tmp1);

        // Cycle 2: disconnect again → let expire.
        let session2 = HomeAnchorSession {
            entity_id: EntityId(99),
            home_cell: 3,
            cancel_token: CancellationToken::new(),
        };
        let fired2 = Arc::new(AtomicBool::new(false));
        let fired2_clone = Arc::clone(&fired2);

        handle_disconnect(session2, move |_e, _c| {
            fired2_clone.store(true, Ordering::SeqCst);
        })
        .await;

        tokio::time::sleep(Duration::from_secs(31)).await;
        for _ in 0..10 {
            tokio::task::yield_now().await;
        }

        assert!(
            !fired1.load(Ordering::SeqCst),
            "cycle 1 callback must NOT fire (was cancelled)"
        );
        assert!(
            fired2.load(Ordering::SeqCst),
            "cycle 2 callback MUST fire (timer expired)"
        );
    }
}
