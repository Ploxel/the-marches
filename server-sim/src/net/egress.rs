//! Per-client egress task — serializes TickFrames and writes them to the client's QUIC stream.
//!
//! # Frame format (length-prefixed postcard)
//!
//! Each frame is:
//! ```text
//! [4 bytes big-endian u32 length][length bytes of postcard-encoded TickFrame]
//! ```
//!
//! This matches the ingress framing format so a single framing helper pair is used
//! throughout the wire protocol.

use shared_types::wire_protocol::TickFrame;
use tokio::io::AsyncWriteExt;
use tokio::sync::mpsc;

/// Serialize and send TickFrames to the client's unidirectional QUIC stream.
///
/// Runs until the `rx` channel is closed (sender dropped), at which point the
/// stream is gracefully finished. This happens when the connection is torn down
/// by the server (e.g., client disconnects and the grace window expires).
pub async fn run_egress(
    mut send: quinn::SendStream,
    mut rx: mpsc::Receiver<TickFrame>,
) {
    while let Some(frame) = rx.recv().await {
        if let Err(e) = send_framed(&mut send, &frame).await {
            tracing::warn!(err = %e, "egress write error — closing stream");
            break;
        }
    }

    // Gracefully finish the QUIC stream.
    if let Err(e) = send.finish() {
        tracing::debug!(err = %e, "egress stream finish error (may be already closed)");
    }

    tracing::info!("egress stream closed");
}

/// Write one length-prefixed postcard frame to the stream.
///
/// Format: 4-byte big-endian u32 length, then `length` bytes of postcard payload.
///
/// # Errors
///
/// Returns an error on serialization failure or I/O write failure.
async fn send_framed(
    send: &mut quinn::SendStream,
    msg: &impl serde::Serialize,
) -> anyhow::Result<()> {
    let encoded = postcard::to_allocvec(msg)?;
    let len = (encoded.len() as u32).to_be_bytes();
    send.write_all(&len).await?;
    send.write_all(&encoded).await?;
    Ok(())
}
