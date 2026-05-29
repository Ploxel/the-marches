//! QUIC server accept loop (INFRA-06).
//!
//! # Security note (T-02-01)
//!
//! This server uses a self-signed TLS certificate generated at startup via `rcgen`.
//! This prevents passive eavesdropping but does NOT prevent connection spoofing —
//! clients cannot verify the server's identity in P2. Production deployments require
//! client certificate pinning or a JWT-based auth layer (planned for P3+).
//! Unauthenticated QUIC is intentional and documented P2-only.
//!
//! # Stream topology
//!
//! Two unidirectional quinn streams per client connection:
//! - Client→Server: unidirectional receive stream (ActionFrames)
//! - Server→Client: unidirectional send stream (TickFrames)
//!
//! This avoids the complexity of bidirectional stream half-close semantics.

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::Arc;

use crossbeam_queue::ArrayQueue;
use quinn::{Endpoint, ServerConfig};
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use shared_types::wire_protocol::ActionFrame;
use tokio::sync::mpsc;

use crate::net::egress::run_egress;
use crate::net::ingress::run_ingress;
use shared_types::wire_protocol::TickFrame;

/// Newtype for client connection IDs.
///
/// Uses u16 to match `ReplayFrame.client_id` in the wire protocol.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ClientId(pub u16);

/// Maximum number of queued ActionFrames per client before frames are dropped.
///
/// T-02-03: Caps memory per connection to prevent OOM from a slow-consuming tick loop.
pub const INGRESS_QUEUE_CAPACITY: usize = 64;

/// Bind address for the QUIC endpoint.
pub const BIND_ADDR: &str = "0.0.0.0:7777";

/// Start the QUIC server and accept client connections indefinitely.
///
/// Each accepted connection is handled in a spawned tokio task. Ingress frames
/// from all clients share the same `ingress_queue` — the tick loop drains them in
/// `BTreeMap<ClientId, Vec<ActionFrame>>` order for determinism (D-07).
///
/// # Errors
///
/// Returns an error if TLS cert generation, endpoint creation, or the accept loop
/// itself fails with a non-connection error.
pub async fn run_server(
    ingress_queue: Arc<ArrayQueue<ActionFrame>>,
) -> anyhow::Result<()> {
    let server_config = build_server_config()?;
    let addr: SocketAddr = BIND_ADDR.parse()?;
    let endpoint = Endpoint::server(server_config, addr)?;

    tracing::info!(addr = BIND_ADDR, "QUIC endpoint listening");

    let mut next_client_id: u16 = 0;

    while let Some(incoming) = endpoint.accept().await {
        let conn = incoming.await?;
        let client_id = ClientId(next_client_id);
        next_client_id = next_client_id.wrapping_add(1);

        tracing::info!(
            remote = %conn.remote_address(),
            client_id = client_id.0,
            "client connected"
        );

        tokio::spawn(handle_connection(
            conn,
            client_id,
            ingress_queue.clone(),
        ));
    }

    tracing::info!("QUIC endpoint accept loop exited");
    Ok(())
}

/// Handle a single client connection: open egress stream, accept ingress stream,
/// spawn ingress and egress tasks.
async fn handle_connection(
    conn: quinn::Connection,
    client_id: ClientId,
    ingress_queue: Arc<ArrayQueue<ActionFrame>>,
) {
    // Server→Client: open a unidirectional send stream.
    let send = match conn.open_uni().await {
        Ok(s) => s,
        Err(e) => {
            tracing::warn!(client_id = client_id.0, err = %e, "failed to open egress stream");
            return;
        }
    };

    // Client→Server: accept a unidirectional receive stream.
    let recv = match conn.accept_uni().await {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(client_id = client_id.0, err = %e, "failed to accept ingress stream");
            return;
        }
    };

    // Bounded mpsc channel for tick frames destined for this client.
    // Capacity 16: the egress task should drain faster than ticks arrive (5 Hz).
    let (egress_tx, egress_rx) = mpsc::channel::<TickFrame>(16);

    // Spawn ingress and egress tasks for this connection.
    // No replay recorder in the server accept path by default (OPS-03 recording
    // is enabled when the server is configured with a replay path).
    tokio::spawn(run_ingress(recv, ingress_queue, client_id.0, None));
    tokio::spawn(run_egress(send, egress_rx));

    // TODO CLIENT-01: register (client_id, egress_tx) in the server's client table
    // so the tick loop can broadcast TickFrames. This wiring happens in Plan 02
    // when the tick loop integration is added. For now, the channel sender is dropped
    // immediately, which will close the egress channel and terminate run_egress.
    let _ = egress_tx; // suppress unused warning until Plan 02 wires this up
    let _client_map: BTreeMap<ClientId, mpsc::Sender<TickFrame>> = BTreeMap::new();
}

/// Build a quinn `ServerConfig` with a self-signed rcgen certificate.
///
/// The certificate is ephemeral (generated at startup) and uses "localhost" as the
/// subject alternative name. This is sufficient for P2 dev/test but must be replaced
/// with a proper CA-signed cert or client-pinning in production (T-02-01).
fn build_server_config() -> anyhow::Result<ServerConfig> {
    // Generate a self-signed certificate for localhost.
    let cert = rcgen::generate_simple_self_signed(vec!["localhost".to_string()])?;
    let cert_der = CertificateDer::from(cert.cert.der().clone());
    let key_der = PrivateKeyDer::try_from(cert.key_pair.serialize_der())
        .map_err(|e| anyhow::anyhow!("private key error: {}", e))?;

    let server_crypto = rustls::ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(vec![cert_der], key_der)?;

    let server_config = ServerConfig::with_crypto(Arc::new(
        quinn::crypto::rustls::QuicServerConfig::try_from(server_crypto)?,
    ));

    Ok(server_config)
}
