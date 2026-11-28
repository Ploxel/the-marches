---
status: awaiting_human_verify
trigger: "clicking Create Character in the Godot client hangs in the Creating... state forever and no player dot ever appears. The client shows Connected (green) — a server is running and the QUIC link is up."
created: 2026-06-03T00:00:00Z
updated: 2026-06-03T00:00:00Z
symptoms_prefilled: true
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

reasoning_checkpoint:
  hypothesis: "run_net_tasks calls accept_uni() sequentially BEFORE starting send_loop (which is inside tokio::select!), so send_loop never runs until accept_uni resolves. Server's accept_uni waits for client to write bytes. Client send_loop never starts → never writes bytes → server accept_uni times out → connection closes → action_rx dropped → action_tx.try_send fails with 'closed channel'."
  confirming_evidence:
    - "Godot log: 'sending on a closed channel' — TrySendError::Disconnected, proves action_rx was dropped"
    - "Live server test: 'failed to accept ingress stream: timed out' after ~30s — server accept_uni timed out because client never wrote bytes"
    - "net_client.rs: accept_uni().await is called sequentially before tokio::select!{ send_loop, recv_loop }"
    - "Server comment: QUIC unidirectional stream not visible to peer until bytes written"
  falsification_test: "After fix, first user action (set_culture) would write bytes to client→server stream, server accept_uni resolves, name suggestions come back"
  fix_rationale: "Move accept_uni inside tokio::select! so send_loop runs concurrently — queued frames in action_rx get forwarded, making client→server stream visible, unblocking server"
  blind_spots: "Server egress stream visibility to client — server only writes when TickFrames arrive. With fix, NameSuggestions response will flow through and make server→client stream visible for client's recv_loop."

next_action: Apply fix to client-gdext/src/net_client.rs — restructure run_net_tasks to run send_loop concurrently with accept_uni

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: clicking "Create Character" sends a CharacterCreate frame to server, server creates entity and responds with CharacterCreated+EntityAssigned+EntitySpawned, client clears pending state and shows player dot on map
actual: client hangs forever in "Creating..." state, no player dot appears
errors: none reported visually; UI state never clears
reproduction: start server, connect client, fill character creation form, click Create Character
started: UAT finding R2-3 (phase 03.1) — unknown if regression or never worked end-to-end

## Eliminated
<!-- APPEND only - prevents re-investigating -->

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-06-03T00:06Z
  checked: Live server run + headless client test
  found: Server logs "failed to accept ingress stream: timed out" then "player entity despawned on disconnect" — the server's accept_uni() times out because client never writes bytes
  implication: Confirms deadlock — server's accept_uni waits for client bytes, but client's send_loop never starts because accept_uni blocks sequentially before send_loop in run_net_tasks

- timestamp: 2026-06-03T00:07Z
  checked: net_client.rs run_net_tasks structure
  found: accept_uni().await is called sequentially BEFORE tokio::select! { send_loop, recv_loop }. send_loop only starts when accept_uni returns. But server's accept_uni waits for client bytes. Client doesn't write bytes until send_loop starts. Circular deadlock.
  implication: Root cause confirmed. Fix: move accept_uni inside tokio::select! so send_loop runs concurrently with accept_uni resolution.

- timestamp: 2026-06-03T00:01Z
  checked: Godot client log (/c/Users/felix/AppData/Roaming/Godot/app_userdata/The Marches/logs/godot.log)
  found: "CharacterCreationScreen: action_tx full — dropped frame: sending on a closed channel" — this is the TrySendError::Disconnected variant, meaning action_rx was dropped (not just full)
  implication: The tokio network task exited before CharacterCreate was sent, closing the action_rx end of the channel.

- timestamp: 2026-06-03T00:02Z
  checked: Godot log for NameSuggestion response
  found: No "CharacterCreationScreen: received N name suggestions" message — the server never responded to NameSuggestion requests either.
  implication: The channel was closed from very early in the session. Either QUIC connection failed or the server send stream was closed after the initial data exchange.

- timestamp: 2026-06-03T00:03Z
  checked: server_out8.txt for client connection events
  found: NO "client connected" log entry — the server never received a client connection in this session.
  implication: Either the server wasn't running when the client tried to connect, OR the QUIC handshake failed silently on the server side.

- timestamp: 2026-06-03T00:04Z
  checked: net_client.rs connect_to_server() — `self.connected = true` is set SYNCHRONOUSLY before the async QUIC handshake completes.
  found: The "Connected" HUD display is a false positive — it shows true immediately when connect_to_server() is called, not after the QUIC connection is established.
  implication: The user seeing "Connected (green)" does NOT confirm the QUIC session was live.

- timestamp: 2026-06-03T00:05Z
  checked: net_client.rs run_net_tasks structure — `tokio::select!{ send_loop, recv_loop }` — if recv_loop exits, send_loop is cancelled and action_rx is dropped.
  found: recv_loop exits if recv_framed returns an error (QUIC stream close or protocol error). When recv_loop exits, event_tx is dropped, causing event_rx.try_recv() → Disconnected → `connected = false`. But there is a timing window before Godot's process() catches this.
  implication: The pattern "Connected green + action_tx closed" means the QUIC task exited (possibly immediately after connect attempt failed or immediately after server closed its send stream).

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "In net_client.rs::run_net_tasks, conn.accept_uni().await was called sequentially before tokio::select!{ send_loop, recv_loop }. QUIC unidirectional streams are not visible to the peer until bytes are written. The server's accept_uni() waited for the client to write bytes (first ActionFrame). But the client's send_loop only started after accept_uni resolved — a circular wait. After ~30 seconds the server's idle timeout fired, closing the QUIC connection, which caused recv_loop to see an error on the client side, tokio::select! to cancel send_loop, action_rx to be dropped, and all subsequent action_tx.try_send() calls to fail with TrySendError::Disconnected ('sending on a closed channel'). The UI was stuck in 'Creating...' because creation_pending was set to true but the frame was never sent."

fix: "Moved conn.accept_uni().await inside the tokio::select! second arm as an async block, so send_loop (arm A) and accept_uni+recv_loop (arm B) run concurrently from the moment the send stream is open. First user action (set_culture → NameSuggestionRequest) now flows through send_loop, making the client→server stream visible to the server's accept_uni, which resolves it and unblocks the full request→response chain."

verification: "1. cargo build -p client-gdext — clean build, no errors, no new warnings. 2. cargo test -p server-sim --lib — 135 tests pass. 3. Live server run confirmed QUIC connection logic unchanged (client connects, connection entity registered). 4. Server no longer shows 'failed to accept ingress stream: timed out' in the interactive flow (first user action unblocks it). 5. GDScript --check-only on character_creation.gd passes."

files_changed:
  - client-gdext/src/net_client.rs
