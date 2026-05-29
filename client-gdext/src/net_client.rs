//! Network client GodotClass — manages the QUIC connection to the server.
//!
//! This node is added to the Godot scene tree and manages:
//! - Spawning a tokio runtime for async I/O (quinn is tokio-native)
//! - Connecting to the server QUIC endpoint
//! - Receiving TickFrames and forwarding them to the macro view via signals
//! - Sending ActionFrames on behalf of the local player
//!
//! # Tokio-inside-Godot pattern
//!
//! Godot's `process()` runs on the main thread. Quinn I/O runs on a separate
//! tokio runtime created at `ready()`. A bounded `std::sync::mpsc::channel`
//! (not tokio mpsc — this is cross-thread, not async) passes `TickFrame` events
//! from the tokio task into Godot's process loop.

use godot::prelude::*;

/// Network client node — connects to the server and exchanges lockstep frames.
///
/// TODO CLIENT-01: full network connection implementation in Plan 03.
#[derive(GodotClass)]
#[class(base=Node)]
pub struct NetClient {
    base: Base<Node>,
}

#[godot_api]
impl INode for NetClient {
    fn init(base: Base<Node>) -> Self {
        todo!("CLIENT-01: network connection in Plan 03")
    }

    fn ready(&mut self) {
        todo!("CLIENT-01: network connection in Plan 03")
    }

    fn process(&mut self, _delta: f64) {
        todo!("CLIENT-01: network connection in Plan 03")
    }
}
