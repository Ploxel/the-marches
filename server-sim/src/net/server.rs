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
use std::sync::{Arc, Mutex};

use crossbeam_queue::ArrayQueue;
use quinn::{Endpoint, ServerConfig};
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use shared_types::wire_protocol::{ActionFrame, TickFrame};
use tokio::sync::mpsc;

use crate::net::egress::run_egress;
use crate::net::ingress::run_ingress;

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

/// Shared registry mapping `client_id` → that client's bounded ingress queue.
///
/// The accept loop registers a queue per connection (CR-04); the simulation tick
/// loop (`NetworkState.ingress_queues`) drains them every lockstep tick. Wrapped
/// in a `Mutex` because the accept loop mutates it while the tick loop reads it.
pub type IngressRegistry = Arc<Mutex<BTreeMap<u16, Arc<ArrayQueue<ActionFrame>>>>>;

/// Shared egress sender map: client_id → mpsc::Sender<TickFrame>.
///
/// Populated by the accept loop on connect; drained by the tick loop fanout.
pub type EgressRegistry = Arc<Mutex<BTreeMap<u16, mpsc::Sender<TickFrame>>>>;

/// Start the QUIC server and accept client connections indefinitely.
///
/// Each accepted connection is handled in a spawned tokio task. On connect, a
/// bounded ingress queue is created and registered in `ingress_registry` under the
/// connection's `client_id`; the tick loop drains all registered queues in
/// `BTreeMap` key order for determinism (D-07) (CR-04).
///
/// # Errors
///
/// Returns an error if TLS cert generation or endpoint creation fails. A failed
/// per-connection handshake does NOT terminate the accept loop (CR-03).
pub async fn run_server(
    ingress_registry: IngressRegistry,
    egress_registry: EgressRegistry,
    connect_events: Arc<Mutex<Vec<u16>>>,
    disconnect_events: Arc<Mutex<Vec<u16>>>,
    queue_capacity: usize,
) -> anyhow::Result<()> {
    let server_config = build_server_config()?;
    let addr: SocketAddr = BIND_ADDR.parse()?;
    let endpoint = Endpoint::server(server_config, addr)?;

    tracing::info!(addr = BIND_ADDR, "QUIC endpoint listening");

    // WR-08: use a u32 counter so we can detect u16 wire-id exhaustion instead of
    // silently wrapping into a live client_id. A free-list of released ids is a
    // P3 concern; for now we refuse new connections once the u16 space is full.
    let mut next_client_id: u32 = 0;

    while let Some(incoming) = endpoint.accept().await {
        // CR-03: a per-connection handshake failure must NOT kill the accept loop.
        let conn = match incoming.await {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!(err = %e, "incoming connection failed handshake — skipping");
                continue;
            }
        };

        // WR-08: refuse to wrap the u16 wire id into an already-used value.
        if next_client_id > u16::MAX as u32 {
            tracing::error!(
                remote = %conn.remote_address(),
                "client_id space (u16) exhausted — refusing new connection to avoid id collision"
            );
            // Drop the connection by not handling it; close explicitly for clarity.
            conn.close(0u32.into(), b"server full: client id space exhausted");
            continue;
        }
        let client_id = ClientId(next_client_id as u16);
        next_client_id += 1;

        tracing::info!(
            remote = %conn.remote_address(),
            client_id = client_id.0,
            "client connected"
        );

        // CR-04: create + register this client's ingress queue so the tick loop
        // actually drains the frames this connection produces.
        let queue = Arc::new(ArrayQueue::<ActionFrame>::new(queue_capacity));
        match ingress_registry.lock() {
            Ok(mut reg) => {
                reg.insert(client_id.0, queue.clone());
            }
            Err(e) => {
                tracing::error!(client_id = client_id.0, err = %e, "ingress registry poisoned — dropping connection");
                continue;
            }
        }

        // Create the egress mpsc channel for this client and register the sender.
        let (egress_tx, egress_rx) = mpsc::channel::<TickFrame>(16);
        match egress_registry.lock() {
            Ok(mut reg) => {
                reg.insert(client_id.0, egress_tx);
            }
            Err(e) => {
                tracing::error!(client_id = client_id.0, err = %e, "egress registry poisoned — dropping connection");
                deregister_ingress(&ingress_registry, client_id.0);
                continue;
            }
        }

        // Push a connect event so the tick loop spawns the player entity.
        if let Ok(mut events) = connect_events.lock() {
            events.push(client_id.0);
        }

        tokio::spawn(handle_connection(
            conn,
            client_id,
            queue,
            ingress_registry.clone(),
            egress_registry.clone(),
            egress_rx,
            disconnect_events.clone(),
        ));
    }

    tracing::info!("QUIC endpoint accept loop exited");
    Ok(())
}

/// Handle a single client connection: open egress stream, accept ingress stream,
/// spawn ingress and egress tasks. On teardown, deregister the client's ingress
/// queue from the shared registry.
async fn handle_connection(
    conn: quinn::Connection,
    client_id: ClientId,
    ingress_queue: Arc<ArrayQueue<ActionFrame>>,
    ingress_registry: IngressRegistry,
    egress_registry: EgressRegistry,
    egress_rx: mpsc::Receiver<TickFrame>,
    disconnect_events: Arc<Mutex<Vec<u16>>>,
) {
    // Server→Client: open a unidirectional send stream.
    let send = match conn.open_uni().await {
        Ok(s) => s,
        Err(e) => {
            tracing::warn!(client_id = client_id.0, err = %e, "failed to open egress stream");
            deregister_ingress(&ingress_registry, client_id.0);
            deregister_egress(&egress_registry, client_id.0);
            push_disconnect(&disconnect_events, client_id.0);
            return;
        }
    };

    // Start egress FIRST, before accepting the ingress stream. A QUIC unidirectional
    // stream is not visible to the peer until bytes are written to it; run_egress writes
    // the buffered TickFrames (EntityAssigned + EntitySpawned) as soon as the tick loop
    // produces them, which makes the client's `accept_uni()` resolve. Previously this was
    // spawned AFTER `accept_uni().await` below, which deadlocked: the server waited for the
    // client to write (ingress) while the client waited for the server to write (egress),
    // and neither side wrote first — so nothing ever rendered despite "Connected".
    let egress_handle = tokio::spawn(run_egress(send, egress_rx));

    // Client→Server: accept a unidirectional receive stream. This may stay pending until
    // the client sends its first action — that's fine, it no longer blocks egress.
    let recv = match conn.accept_uni().await {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(client_id = client_id.0, err = %e, "failed to accept ingress stream");
            egress_handle.abort();
            deregister_ingress(&ingress_registry, client_id.0);
            deregister_egress(&egress_registry, client_id.0);
            push_disconnect(&disconnect_events, client_id.0);
            return;
        }
    };

    // Run ingress inline (not detached) so we know when the stream ends and can
    // remove the client's queue from the registry — otherwise the tick loop would
    // keep draining a dead client's queue forever (CR-04 cleanup).
    // server_tick = None and recorder = None here: the accept path does not record
    // replays by default, so arrived_at_tick is unused. When OPS-03 recording is
    // enabled, pass the NetworkState.server_tick handle (WR-01).
    run_ingress(recv, ingress_queue, client_id.0, None, None).await;

    // Client stream closed — deregister and push disconnect event.
    deregister_ingress(&ingress_registry, client_id.0);
    deregister_egress(&egress_registry, client_id.0);
    push_disconnect(&disconnect_events, client_id.0);
    egress_handle.abort();

    tracing::info!(client_id = client_id.0, "client disconnected");
}

/// Remove a client's ingress queue from the shared registry on disconnect.
fn deregister_ingress(registry: &IngressRegistry, client_id: u16) {
    match registry.lock() {
        Ok(mut reg) => {
            reg.remove(&client_id);
        }
        Err(e) => {
            tracing::error!(client_id, err = %e, "ingress registry poisoned during deregister");
        }
    }
}

/// Remove a client's egress sender from the shared registry on disconnect.
fn deregister_egress(registry: &EgressRegistry, client_id: u16) {
    match registry.lock() {
        Ok(mut reg) => {
            reg.remove(&client_id);
        }
        Err(e) => {
            tracing::error!(client_id, err = %e, "egress registry poisoned during deregister");
        }
    }
}

/// Push a disconnect event into the shared queue for the tick loop to process.
fn push_disconnect(disconnect_events: &Arc<Mutex<Vec<u16>>>, client_id: u16) {
    if let Ok(mut events) = disconnect_events.lock() {
        events.push(client_id);
    }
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
