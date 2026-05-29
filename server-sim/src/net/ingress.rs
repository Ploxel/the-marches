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

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

use crossbeam_queue::ArrayQueue;
use shared_types::wire_protocol::{ActionFrame, ReplayFrame};
use tokio::io::AsyncReadExt;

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
