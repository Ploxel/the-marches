//! The Marches server entry point.

use shared_types::entity_id::EntityId;

#[tokio::main]
async fn main() {
    println!("The Marches server starting...");

    // Verify cross-crate compilation works: EntityId is usable here.
    let _sample_id = EntityId::new(0, 0, 0);
}
