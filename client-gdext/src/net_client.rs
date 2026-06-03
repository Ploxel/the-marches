//! Network client GodotClass — manages the QUIC connection to the server.
//!
//! # Architecture
//!
//! This node manages:
//! - A tokio runtime (created at `ready()`, destroyed at `exit_tree()`)
//! - A quinn QUIC client connection to the server
//! - `std::sync::mpsc` channels bridging tokio tasks ↔ Godot main thread
//!
//! # Auto-connect (Task 3a)
//!
//! `ready()` auto-connects to the server at `DEFAULT_SERVER_ADDR` (127.0.0.1:7777).
//! Override by setting the `server_address` exported property before the node enters
//! the tree. `connect_to_server(address)` remains callable from GDScript for explicit
//! reconnect or alternative addresses.
//!
//! # Tokio-inside-Godot pattern
//!
//! Godot's `process()` runs on the main thread. Quinn I/O runs on a separate
//! tokio runtime created at `ready()`. A bounded `std::sync::mpsc::channel`
//! (not tokio mpsc — cross-thread, not async) passes `TickFrame` events from
//! the tokio task into Godot's `process()` loop.
//!
//! # Security (T-02-11)
//!
//! The client uses `SkipServerVerification` — no TLS cert verification in P2.
//! This is intentional for localhost-only dev. Document: TODO P3+ replace with
//! CA-pinned cert for production. No PII at stake in P2 (dev localhost only).

use std::sync::mpsc;
use std::sync::Arc;

use godot::prelude::*;
use shared_types::wire_protocol::{ActionFrame, ClientAction, DeltaEvent, TickFrame};
// Note: quinn::SendStream and quinn::RecvStream provide write_all/read_exact as inherent
// methods — the AsyncWriteExt/AsyncReadExt extension traits are not needed at the use site.

/// Default server address for auto-connect (Task 3a).
const DEFAULT_SERVER_ADDR: &str = "127.0.0.1:7777";

/// Maximum TickFrame events drained per Godot frame.
const MAX_EVENTS_PER_FRAME: usize = 16;

/// Maximum frame payload bytes (T-02-13: mirrors server MAX_FRAME_LEN).
const MAX_FRAME_BYTES: usize = 4096;

/// Network client node — connects to the server and exchanges lockstep frames.
#[derive(GodotClass)]
#[class(base=Node)]
pub struct NetClient {
    base: Base<Node>,
    /// Tokio runtime for quinn I/O (created at ready, dropped at exit_tree).
    rt: Option<tokio::runtime::Runtime>,
    /// Receiver for TickFrame events forwarded from the tokio recv task.
    event_rx: Option<mpsc::Receiver<TickFrame>>,
    /// Sender for ActionFrames to forward from process() to the tokio send task.
    ///
    /// pub(crate) so MacroView's CameraPrefetcher can clone it for prefetch sends (WORLD-14).
    pub(crate) action_tx: Option<mpsc::SyncSender<ActionFrame>>,
    /// Accumulated delta events waiting for MacroView to poll.
    pub pending_events: Vec<DeltaEvent>,
    /// Monotonically increasing tick counter for outgoing ActionFrames.
    tick: u32,
    /// Whether the client is currently connected.
    pub connected: bool,
    /// The EntityId assigned to this client's player entity (set by EntityAssigned).
    /// u64 storage (GDScript int is i64, but entity ids are u64; MacroView casts).
    pub owned_entity_id: Option<u64>,
    /// Exported Godot property: override the server address before entering the tree.
    #[var]
    pub server_address: GString,
}

#[godot_api]
impl INode for NetClient {
    fn init(base: Base<Node>) -> Self {
        Self {
            base,
            rt: None,
            event_rx: None,
            action_tx: None,
            pending_events: Vec::new(),
            tick: 0,
            connected: false,
            owned_entity_id: None,
            server_address: GString::from(DEFAULT_SERVER_ADDR),
        }
    }

    fn ready(&mut self) {
        // Install the ring CryptoProvider before building any rustls config.
        // Idempotent (.ok() ignores "already installed").
        rustls::crypto::ring::default_provider()
            .install_default()
            .ok();

        // Create the tokio runtime for all async network I/O.
        match tokio::runtime::Runtime::new() {
            Ok(rt) => {
                self.rt = Some(rt);
                tracing::info!("NetClient tokio runtime created");
            }
            Err(e) => {
                tracing::error!(err = %e, "Failed to create tokio runtime in NetClient::ready");
                return;
            }
        }

        // Auto-connect to the server (Task 3a).
        // Uses server_address property (default: 127.0.0.1:7777).
        let addr = self.server_address.clone();
        tracing::info!(addr = %addr, "NetClient auto-connecting in ready()");
        self.connect_to_server(addr);
    }

    fn process(&mut self, _delta: f64) {
        // Drain up to MAX_EVENTS_PER_FRAME TickFrames per Godot frame.
        if let Some(rx) = &self.event_rx {
            for _ in 0..MAX_EVENTS_PER_FRAME {
                match rx.try_recv() {
                    Ok(tick_frame) => {
                        // Handle EntityAssigned before pushing to pending_events
                        // so owned_entity_id is populated before MacroView polls.
                        for event in &tick_frame.events {
                            if let DeltaEvent::EntityAssigned { entity_id } = event {
                                self.owned_entity_id = Some(entity_id.0);
                                tracing::info!(
                                    entity_id = entity_id.0,
                                    "NetClient: EntityAssigned — this is our entity"
                                );
                            }
                        }
                        self.pending_events.extend(tick_frame.events);
                    }
                    Err(mpsc::TryRecvError::Empty) => break,
                    Err(mpsc::TryRecvError::Disconnected) => {
                        tracing::warn!("NetClient event channel disconnected — server dropped");
                        self.connected = false;
                        self.event_rx = None;
                        break;
                    }
                }
            }
        }
    }

    fn exit_tree(&mut self) {
        // Shut down the tokio runtime — drops all tasks and closes connections.
        if let Some(rt) = self.rt.take() {
            rt.shutdown_background();
            tracing::info!("NetClient tokio runtime shut down");
        }
        self.connected = false;
    }
}

#[godot_api]
impl NetClient {
    /// Connect to the QUIC server at the given address (e.g., "127.0.0.1:7777").
    ///
    /// Spawns tokio tasks for the send and receive loops. The tasks communicate
    /// with Godot's main thread via std::sync::mpsc channels.
    ///
    /// Called automatically from `ready()`. Also callable from GDScript for explicit
    /// reconnect or alternative server address.
    #[func]
    pub fn connect_to_server(&mut self, address: GString) {
        let addr_str = address.to_string();
        tracing::info!(addr = %addr_str, "NetClient connecting to server");

        let rt = match &self.rt {
            Some(rt) => rt,
            None => {
                tracing::error!("connect_to_server called but tokio runtime not initialized");
                return;
            }
        };

        // Create std::sync::mpsc channels for cross-thread communication.
        // event_channel: tokio recv task → Godot main thread (TickFrames)
        let (event_tx, event_rx) = mpsc::channel::<TickFrame>();
        // action_channel: Godot main thread → tokio send task (ActionFrames)
        // Bounded SyncSender with capacity 64 — prevents unbounded buffering.
        let (action_tx, action_rx) = mpsc::sync_channel::<ActionFrame>(64);

        self.event_rx = Some(event_rx);
        self.action_tx = Some(action_tx);

        // Spawn the network task on the tokio runtime.
        rt.spawn(async move {
            if let Err(e) = run_net_tasks(addr_str, event_tx, action_rx).await {
                tracing::error!(err = %e, "NetClient network task exited with error");
            }
        });

        self.connected = true;
    }

    /// Send a MoveToken action frame to the server.
    ///
    /// Callable from GDScript. `entity_id_i64` is the u64 entity ID packed as i64
    /// (Godot's int type is i64; GDScript must cast with `int(entity_id)`).
    /// Builds an ActionFrame and sends it via the action channel to the tokio send task.
    #[func]
    pub fn send_move(&mut self, entity_id_i64: i64, from_cell: u32, to_cell: u32) {
        let entity_id = shared_types::entity_id::EntityId(entity_id_i64 as u64);
        let frame = ActionFrame {
            tick: self.tick,
            action: ClientAction::MoveToken {
                entity_id,
                from_cell,
                to_cell,
            },
        };
        self.tick = self.tick.wrapping_add(1);

        if let Some(tx) = &self.action_tx {
            if let Err(e) = tx.try_send(frame) {
                tracing::warn!(err = %e, "NetClient action channel full — MoveToken dropped");
            }
        } else {
            tracing::warn!("send_move called but not connected");
        }
    }

    /// Send a RegionManifestRequest via the existing action channel (CLIENT-06, 03-03).
    ///
    /// Wraps the request in a `ClientAction::ManifestRequest` ActionFrame.
    /// Server-side routing to the StreamingCoordinator is owned by 03-02 Task 4 (BLOCKER D).
    pub fn send_manifest_request(
        &mut self,
        req: shared_types::wire_protocol::RegionManifestRequest,
        tick: u32,
    ) {
        let frame = ActionFrame {
            tick,
            action: ClientAction::ManifestRequest(req),
        };
        if let Some(tx) = &self.action_tx {
            if let Err(e) = tx.try_send(frame) {
                tracing::warn!(err = %e, "NetClient action channel full — ManifestRequest dropped");
            }
        } else {
            tracing::warn!("send_manifest_request called but not connected");
        }
    }

    /// GDScript-readable connection status (true = connected to server).
    #[func]
    pub fn is_connected_to_server(&self) -> bool {
        self.connected
    }

    /// Return the owned entity ID as i64 (GDScript int), or -1 if not assigned yet.
    #[func]
    pub fn get_owned_entity_id(&self) -> i64 {
        match self.owned_entity_id {
            Some(id) => id as i64,
            None => -1,
        }
    }

    /// Take all pending DeltaEvents accumulated since the last call.
    ///
    /// Called by MacroView in process() to apply network events to the token display.
    /// Returns the events and clears the internal buffer.
    pub fn take_pending_events(&mut self) -> Vec<DeltaEvent> {
        std::mem::take(&mut self.pending_events)
    }
}

/// Main network task: connect via QUIC, then run send/recv loops concurrently.
///
/// # Stream visibility and ordering
///
/// QUIC unidirectional streams are not visible to the peer until bytes are written.
/// The server's `accept_uni()` therefore blocks until the client writes its first
/// ActionFrame.  Symmetrically, the client's `accept_uni()` blocks until the server
/// writes its first TickFrame.
///
/// To break the circular wait, `send_loop` must start forwarding queued ActionFrames
/// **before** `accept_uni` is called on the receive side.  We achieve this by placing
/// both `accept_uni` and the resulting `recv_loop` inside the `tokio::select!` arms,
/// letting `send_loop` run concurrently from the moment the send stream is open.
///
/// Flow with the fix:
///   1. Client opens send stream.
///   2. tokio::select! starts both arms concurrently:
///      - Arm A: send_loop — immediately starts forwarding queued ActionFrames.
///      - Arm B: accept_uni().await → recv_loop — waits for the server to write.
///   3. User selects a culture → RequestNameSuggestions queued in action_rx.
///   4. send_loop picks it up and writes to send_stream → server's accept_uni resolves.
///   5. Server processes the request, writes NameSuggestions TickFrame to egress stream.
///   6. Client's accept_uni resolves → recv_loop starts → NameSuggestions received.
///   7. User proceeds to step 5, sends CharacterCreate → server processes → CharacterCreated.
///
/// # Security (T-02-11, T-02-13)
///
/// - TLS cert verification is skipped via SkipServerVerification (P2 dev only).
///   TODO P3+: replace with CA-pinned cert.
/// - Incoming frames are bounded to MAX_FRAME_BYTES before allocation (T-02-13).
async fn run_net_tasks(
    addr: String,
    event_tx: mpsc::Sender<TickFrame>,
    action_rx: mpsc::Receiver<ActionFrame>,
) -> anyhow::Result<()> {
    let server_addr: std::net::SocketAddr = addr
        .parse()
        .map_err(|e| anyhow::anyhow!("invalid server address '{}': {}", addr, e))?;

    // Build a quinn client config that skips TLS cert verification (P2 dev).
    let client_config = build_client_config_skip_verify()?;

    // Bind client endpoint to an ephemeral port on 0.0.0.0.
    let mut endpoint = quinn::Endpoint::client("0.0.0.0:0".parse()?)?;
    endpoint.set_default_client_config(client_config);

    // Connect to the server QUIC endpoint.
    let conn = endpoint.connect(server_addr, "localhost")?.await?;
    tracing::info!(remote = %conn.remote_address(), "NetClient connected to server");

    // Open the client→server unidirectional send stream (ActionFrames).
    let mut send_stream = conn.open_uni().await?;

    // Run send and recv loops concurrently.
    //
    // IMPORTANT: accept_uni() is placed INSIDE the select arm (Arm B) rather than
    // being called before the select.  This ensures send_loop (Arm A) starts
    // immediately and can forward queued ActionFrames to the server, making the
    // client→server stream visible.  Without this, accept_uni blocks the entire
    // function, send_loop never starts, the server's accept_uni times out, and
    // the connection is closed before any frames are exchanged.
    //
    // If either arm exits, the other is cancelled (tokio::select!).
    tokio::select! {
        r = send_loop(&mut send_stream, action_rx) => r,
        r = async {
            // Accept the server→client unidirectional receive stream (TickFrames).
            // This resolves once the server writes its first byte (first TickFrame).
            let mut recv_stream = conn.accept_uni().await?;
            recv_loop(&mut recv_stream, event_tx).await
        } => r,
    }
}

/// Send ActionFrames from the mpsc channel to the QUIC stream.
async fn send_loop(
    send: &mut quinn::SendStream,
    action_rx: mpsc::Receiver<ActionFrame>,
) -> anyhow::Result<()> {
    loop {
        // Block-on-nothing: poll the sync channel without blocking the async task.
        match action_rx.try_recv() {
            Ok(frame) => {
                send_framed(send, &frame).await?;
            }
            Err(mpsc::TryRecvError::Empty) => {
                // Yield to other tasks; check again on the next poll.
                tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;
            }
            Err(mpsc::TryRecvError::Disconnected) => {
                tracing::info!("send_loop: action channel disconnected — shutting down");
                return Ok(());
            }
        }
    }
}

/// Receive TickFrames from the QUIC stream and forward to the Godot main thread.
async fn recv_loop(
    recv: &mut quinn::RecvStream,
    event_tx: mpsc::Sender<TickFrame>,
) -> anyhow::Result<()> {
    loop {
        match recv_framed(recv).await {
            Ok(tick_frame) => {
                if event_tx.send(tick_frame).is_err() {
                    tracing::info!("recv_loop: event channel disconnected — shutting down");
                    return Ok(());
                }
            }
            Err(e) => {
                tracing::info!(err = %e, "recv_loop: stream closed or error");
                return Ok(());
            }
        }
    }
}

/// Send a length-prefixed postcard frame on the QUIC send stream.
async fn send_framed<T: serde::Serialize>(
    send: &mut quinn::SendStream,
    msg: &T,
) -> anyhow::Result<()> {
    let encoded = postcard::to_allocvec(msg)
        .map_err(|e| anyhow::anyhow!("serialization error: {}", e))?;
    let len = (encoded.len() as u32).to_be_bytes();
    send.write_all(&len).await?;
    send.write_all(&encoded).await?;
    Ok(())
}

/// Receive one length-prefixed postcard frame from the QUIC receive stream.
///
/// T-02-13: Rejects frames with length prefix > MAX_FRAME_BYTES before allocation.
async fn recv_framed(recv: &mut quinn::RecvStream) -> anyhow::Result<TickFrame> {
    let mut len_buf = [0u8; 4];
    recv.read_exact(&mut len_buf).await?;
    let len = u32::from_be_bytes(len_buf) as usize;

    // WR-07: reject zero-length frames before allocating a 0-byte buffer and
    // feeding an empty slice to postcard.
    if len == 0 {
        return Err(anyhow::anyhow!("zero-length frame (WR-07)"));
    }

    // T-02-13: Bound check before allocation.
    if len > MAX_FRAME_BYTES {
        return Err(anyhow::anyhow!(
            "frame length {} exceeds MAX_FRAME_BYTES {} — rejecting (T-02-13)",
            len,
            MAX_FRAME_BYTES
        ));
    }

    let mut buf = vec![0u8; len];
    recv.read_exact(&mut buf).await?;
    let frame: TickFrame =
        postcard::from_bytes(&buf).map_err(|e| anyhow::anyhow!("deserialization error: {}", e))?;
    Ok(frame)
}

/// Build a quinn ClientConfig that skips TLS server certificate verification.
///
/// P2 ONLY. TODO P3+: Replace with CA-pinned cert verification.
/// T-02-11: Self-signed cert with no verification is P2-only dev setup.
/// No PII at stake in P2 — dev localhost only.
fn build_client_config_skip_verify() -> anyhow::Result<quinn::ClientConfig> {
    // Custom rustls verifier that accepts any certificate.
    #[derive(Debug)]
    struct SkipServerVerification(Arc<rustls::crypto::CryptoProvider>);

    impl SkipServerVerification {
        fn new() -> Self {
            Self(Arc::new(rustls::crypto::ring::default_provider()))
        }
    }

    impl rustls::client::danger::ServerCertVerifier for SkipServerVerification {
        fn verify_server_cert(
            &self,
            _end_entity: &rustls::pki_types::CertificateDer<'_>,
            _intermediates: &[rustls::pki_types::CertificateDer<'_>],
            _server_name: &rustls::pki_types::ServerName<'_>,
            _ocsp: &[u8],
            _now: rustls::pki_types::UnixTime,
        ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
            Ok(rustls::client::danger::ServerCertVerified::assertion())
        }

        fn verify_tls12_signature(
            &self,
            message: &[u8],
            cert: &rustls::pki_types::CertificateDer<'_>,
            dss: &rustls::DigitallySignedStruct,
        ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
            rustls::crypto::verify_tls12_signature(
                message,
                cert,
                dss,
                &self.0.signature_verification_algorithms,
            )
        }

        fn verify_tls13_signature(
            &self,
            message: &[u8],
            cert: &rustls::pki_types::CertificateDer<'_>,
            dss: &rustls::DigitallySignedStruct,
        ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
            rustls::crypto::verify_tls13_signature(
                message,
                cert,
                dss,
                &self.0.signature_verification_algorithms,
            )
        }

        fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
            self.0.signature_verification_algorithms.supported_schemes()
        }
    }

    let crypto = rustls::ClientConfig::builder()
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(SkipServerVerification::new()))
        .with_no_client_auth();

    let client_config = quinn::ClientConfig::new(Arc::new(
        quinn::crypto::rustls::QuicClientConfig::try_from(crypto)?,
    ));

    Ok(client_config)
}
