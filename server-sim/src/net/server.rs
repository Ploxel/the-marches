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
//! - Client→Server: unidirectional receive stream (ActionFrames / ManifestRequests)
//! - Server→Client: unidirectional send stream (TickFrames + RegionManifest responses)
//!
//! This avoids the complexity of bidirectional stream half-close semantics.
//!
//! # ManifestRequest routing (03-02 Task 4, SC-1)
//!
//! `ClientAction::ManifestRequest` frames are intercepted in the ingress routing task
//! and routed to the `StreamingCoordinator` via `coordinator_tx`. The response
//! `RegionManifest` is serialized with postcard and written back to the client's egress
//! stream. Regular `ActionFrame`s (MoveToken, Ping, etc.) continue to the tick loop queue.

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};

use crossbeam_queue::ArrayQueue;
use quinn::{Endpoint, ServerConfig};
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use shared_types::wire_protocol::{ActionFrame, RegionManifest, TickFrame};
use tokio::sync::mpsc;

use crate::net::egress::run_egress;
use crate::streaming::coordinator::ManifestRequest;

/// A character-creation request routed from the async ingress path to the tick loop.
///
/// The tick loop processes these requests synchronously (same thread as ECS), avoiding the
/// `World: !Sync` barrier that prevents sharing an `Arc<World>` with async tokio tasks.
///
/// `egress_tx` is the per-client egress sender; the tick loop uses it to push the
/// CharacterCreated or CharacterCreationFailed response back to the requesting client.
pub type CharacterCreationRequest_ = (
    u16,                                             // client_id
    shared_types::character_creation::CharacterCreationRequest, // the request
    tokio::sync::mpsc::Sender<shared_types::wire_protocol::TickFrame>, // egress for response
);

/// A name suggestion request routed from the async ingress path to the tick loop.
pub type NameSuggestionRequest_ = (
    u16,                                            // client_id
    shared_types::character_creation::NameSuggestionRequest,
    tokio::sync::mpsc::Sender<shared_types::wire_protocol::TickFrame>,
);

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

/// Channel capacity for character creation + name suggestion request queues.
pub const CHAR_CREATION_CHANNEL_CAPACITY: usize = 32;

/// Start the QUIC server and accept client connections indefinitely.
///
/// Each accepted connection is handled in a spawned tokio task. On connect, a
/// bounded ingress queue is created and registered in `ingress_registry` under the
/// connection's `client_id`; the tick loop drains all registered queues in
/// `BTreeMap` key order for determinism (D-07) (CR-04).
///
/// `coordinator_tx` is the sender side of the StreamingCoordinator's request channel.
/// ManifestRequest frames from clients are routed here (SC-1, 03-02 Task 4).
///
/// `char_creation_tx` / `name_suggestion_tx` are optional senders for routing
/// character creation and name suggestion requests to the tick loop (Phase 3.1, Plan 03).
/// When None, those frames pass to the tick loop's ingress queue and are silently dropped.
///
/// # Errors
///
/// Returns an error if TLS cert generation or endpoint creation fails. A failed
/// per-connection handshake does NOT terminate the accept loop (CR-03).
#[allow(clippy::too_many_arguments)]
pub async fn run_server(
    ingress_registry: IngressRegistry,
    egress_registry: EgressRegistry,
    connect_events: Arc<Mutex<Vec<u16>>>,
    disconnect_events: Arc<Mutex<Vec<u16>>>,
    queue_capacity: usize,
    coordinator_tx: mpsc::Sender<ManifestRequest>,
    char_creation_tx: Option<mpsc::Sender<CharacterCreationRequest_>>,
    name_suggestion_tx: Option<mpsc::Sender<NameSuggestionRequest_>>,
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
            coordinator_tx.clone(),
            char_creation_tx.clone(),
            name_suggestion_tx.clone(),
        ));
    }

    tracing::info!("QUIC endpoint accept loop exited");
    Ok(())
}

/// Handle a single client connection: open egress stream, accept ingress stream,
/// spawn ingress and egress tasks. On teardown, deregister the client's ingress
/// queue from the shared registry.
///
/// ManifestRequest frames from this connection are routed to `coordinator_tx`
/// rather than the tick loop's ingress queue (SC-1, 03-02 Task 4).
///
/// Character creation / name suggestion frames are routed to char_creation_tx /
/// name_suggestion_tx when Some (Phase 3.1, Plan 03). The tick loop drains those
/// channels and processes the requests with ECS access.
#[allow(clippy::too_many_arguments)]
async fn handle_connection(
    conn: quinn::Connection,
    client_id: ClientId,
    ingress_queue: Arc<ArrayQueue<ActionFrame>>,
    ingress_registry: IngressRegistry,
    egress_registry: EgressRegistry,
    egress_rx: mpsc::Receiver<TickFrame>,
    disconnect_events: Arc<Mutex<Vec<u16>>>,
    coordinator_tx: mpsc::Sender<ManifestRequest>,
    char_creation_tx: Option<mpsc::Sender<CharacterCreationRequest_>>,
    name_suggestion_tx: Option<mpsc::Sender<NameSuggestionRequest_>>,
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

    // Obtain a clone of this client's egress mpsc sender for character-creation responses.
    // The sender was registered in egress_registry by the accept loop just before spawning
    // this task. Clone it now so character creation responses can be pushed directly to
    // the requesting client (never broadcast — T-03.1-08 / design intent).
    let egress_sender_for_char: Option<mpsc::Sender<TickFrame>> = {
        egress_registry
            .lock()
            .ok()
            .and_then(|reg| reg.get(&client_id.0).cloned())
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

    // Run ingress with ManifestRequest routing (SC-1, 03-02 Task 4) and
    // character creation dispatch (Phase 3.1, Plan 03).
    // Runs inline (not detached) so we know when the stream ends (CR-04 cleanup).
    run_ingress_with_routing(
        recv,
        ingress_queue,
        client_id.0,
        coordinator_tx,
        conn,
        char_creation_tx,
        name_suggestion_tx,
        egress_sender_for_char,
    )
    .await;

    // Client stream closed — deregister and push disconnect event.
    deregister_ingress(&ingress_registry, client_id.0);
    deregister_egress(&egress_registry, client_id.0);
    push_disconnect(&disconnect_events, client_id.0);
    egress_handle.abort();

    tracing::info!(client_id = client_id.0, "client disconnected");
}

/// Ingress loop with ManifestRequest routing (SC-1, 03-02 Task 4) and
/// character creation dispatch (Phase 3.1, Plan 03).
///
/// Reads ActionFrames from the client's receive stream. For each frame:
/// - `ClientAction::ManifestRequest`: route to StreamingCoordinator.
/// - `ClientAction::CharacterCreate`: route to char_creation_tx channel (tick loop processes it).
/// - `ClientAction::RequestNameSuggestions`: route to name_suggestion_tx channel.
/// - All other variants: push to `ingress_queue` for the ECS tick loop.
///
/// The function returns when the client stream closes, enabling CR-04 cleanup in the caller.
#[allow(clippy::too_many_arguments)]
async fn run_ingress_with_routing(
    mut recv: quinn::RecvStream,
    ingress_queue: Arc<ArrayQueue<ActionFrame>>,
    client_id: u16,
    coordinator_tx: mpsc::Sender<ManifestRequest>,
    conn: quinn::Connection,
    char_creation_tx: Option<mpsc::Sender<CharacterCreationRequest_>>,
    name_suggestion_tx: Option<mpsc::Sender<NameSuggestionRequest_>>,
    egress_sender: Option<mpsc::Sender<TickFrame>>,
) {
    use crate::net::ingress::MAX_FRAME_LEN;
    use shared_types::wire_protocol::ClientAction;

    loop {
        // Read 4-byte big-endian length prefix.
        let mut len_buf = [0u8; 4];
        if recv.read_exact(&mut len_buf).await.is_err() {
            tracing::info!(client_id, "ingress stream closed");
            break;
        }
        let len = u32::from_be_bytes(len_buf) as usize;

        // WR-07: reject zero-length frames.
        if len == 0 {
            tracing::warn!(client_id, "zero-length frame — skipping (WR-07)");
            continue;
        }

        // T-02-02: bound check before allocation.
        if len > MAX_FRAME_LEN {
            tracing::warn!(
                client_id,
                frame_len = len,
                max = MAX_FRAME_LEN,
                "frame too large — closing ingress (T-02-02)"
            );
            break;
        }

        // Read payload.
        let mut buf = vec![0u8; len];
        if recv.read_exact(&mut buf).await.is_err() {
            tracing::info!(client_id, "ingress stream closed during payload read");
            break;
        }

        // Deserialize.
        let frame: ActionFrame = match postcard::from_bytes(&buf) {
            Ok(f) => f,
            Err(e) => {
                tracing::warn!(client_id, err = %e, "failed to deserialize ActionFrame — skipping");
                continue;
            }
        };

        match frame.action {
            ClientAction::ManifestRequest(req) => {
                // SC-1: route ManifestRequest to StreamingCoordinator (not the tick loop).
                tracing::debug!(
                    client_id,
                    cell_id = req.cell_id,
                    "ManifestRequest received — routing to StreamingCoordinator"
                );

                // Create a one-shot response channel.
                let (resp_tx, mut resp_rx) = mpsc::channel::<RegionManifest>(1);
                let tick = 0u32; // TODO: pass real server_tick via Arc<AtomicU32> in Wave 2

                // Clone what we need for the spawned task.
                let coord_tx = coordinator_tx.clone();
                let conn_clone = conn.clone();

                // Spawn non-blocking task: send → await response → write to new uni stream.
                // This does NOT block the ingress loop (D-02 principle: ingress stays responsive).
                tokio::spawn(async move {
                    // Send to coordinator (non-blocking try_send first).
                    if let Err(e) = coord_tx.send((req, tick, resp_tx)).await {
                        tracing::warn!(
                            client_id,
                            err = %e,
                            "ManifestRequest: coordinator channel closed — dropping"
                        );
                        return;
                    }

                    // Await RegionManifest response with 500 ms timeout.
                    let manifest =
                        match tokio::time::timeout(
                            tokio::time::Duration::from_millis(500),
                            resp_rx.recv(),
                        )
                        .await
                        {
                            Ok(Some(m)) => m,
                            Ok(None) => {
                                tracing::warn!(client_id, "ManifestRequest: coordinator dropped response channel");
                                return;
                            }
                            Err(_elapsed) => {
                                tracing::warn!(client_id, "ManifestRequest: coordinator timed out (500 ms) — dropping response");
                                return;
                            }
                        };

                    // Serialize with postcard.
                    let encoded = match postcard::to_allocvec(&manifest) {
                        Ok(b) => b,
                        Err(e) => {
                            tracing::warn!(client_id, err = %e, "ManifestRequest: postcard serialization failed");
                            return;
                        }
                    };

                    // Open a new server→client unidirectional stream for this manifest response.
                    // The client reads this stream separately from the TickFrame stream.
                    let mut send = match conn_clone.open_uni().await {
                        Ok(s) => s,
                        Err(e) => {
                            tracing::warn!(client_id, err = %e, "ManifestRequest: failed to open response stream");
                            return;
                        }
                    };

                    // Write length-prefixed postcard frame (same format as TickFrame egress).
                    let len_prefix = (encoded.len() as u32).to_be_bytes();
                    if let Err(e) = send.write_all(&len_prefix).await {
                        tracing::warn!(client_id, err = %e, "ManifestRequest: failed to write length prefix");
                        return;
                    }
                    if let Err(e) = send.write_all(&encoded).await {
                        tracing::warn!(client_id, err = %e, "ManifestRequest: failed to write manifest payload");
                        return;
                    }
                    if let Err(e) = send.finish() {
                        tracing::debug!(client_id, err = %e, "ManifestRequest: stream finish error (may be already closed)");
                    }

                    tracing::debug!(
                        client_id,
                        bytes = encoded.len(),
                        "RegionManifest sent to client"
                    );
                });
            }

            ClientAction::CharacterCreate(req) => {
                // Phase 3.1: route CharacterCreate to the tick loop via channel.
                // The tick loop has synchronous ECS access — no World: !Sync issue.
                if let (Some(tx), Some(sender)) = (&char_creation_tx, &egress_sender) {
                    let msg = (client_id, req, sender.clone());
                    if let Err(e) = tx.try_send(msg) {
                        tracing::warn!(
                            client_id,
                            err = %e,
                            "CharacterCreate: creation channel full or closed — dropping"
                        );
                    }
                } else {
                    // No creation channel — fall through to tick loop (silently dropped there).
                    let action_frame = ActionFrame {
                        tick: frame.tick,
                        action: ClientAction::CharacterCreate(req),
                    };
                    if ingress_queue.push(action_frame).is_err() {
                        tracing::warn!(client_id, "ingress queue full — dropping ActionFrame (T-02-03)");
                    }
                }
            }

            ClientAction::RequestNameSuggestions(req) => {
                // Phase 3.1: route RequestNameSuggestions to the tick loop.
                // T-03.1-09: cap count at 8 before sending to avoid DoS.
                let capped_req = shared_types::character_creation::NameSuggestionRequest {
                    culture_id: req.culture_id,
                    count: req.count.min(8),
                };
                if let (Some(tx), Some(sender)) = (&name_suggestion_tx, &egress_sender) {
                    let msg = (client_id, capped_req, sender.clone());
                    if let Err(e) = tx.try_send(msg) {
                        tracing::warn!(
                            client_id,
                            err = %e,
                            "RequestNameSuggestions: channel full or closed — dropping"
                        );
                    }
                } else {
                    let action_frame = ActionFrame {
                        tick: frame.tick,
                        action: ClientAction::RequestNameSuggestions(capped_req),
                    };
                    if ingress_queue.push(action_frame).is_err() {
                        tracing::warn!(client_id, "ingress queue full — dropping ActionFrame (T-02-03)");
                    }
                }
            }

            _ => {
                // Regular ActionFrame → tick loop ingress queue (T-02-03 bounded).
                let action_frame = ActionFrame {
                    tick: frame.tick,
                    action: frame.action,
                };
                if ingress_queue.push(action_frame).is_err() {
                    tracing::warn!(client_id, "ingress queue full — dropping ActionFrame (T-02-03)");
                }
            }
        }
    }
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
    #[allow(clippy::useless_conversion)] // pre-existing: rcgen API changed between versions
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
