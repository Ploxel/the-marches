//! The Marches server entry point.

use server_sim::observability::init_observability;
use shared_types::entity_id::EntityId;

#[tokio::main]
async fn main() {
    // Initialize tracing / tokio-console before anything else.
    // TOKIO_CONSOLE=1 → console_subscriber on :6669; otherwise tracing_subscriber::fmt.
    init_observability();

    tracing::info!("The Marches server starting...");

    // Verify cross-crate compilation works: EntityId is usable here.
    let _sample_id = EntityId::new(0, 0, 0);

    // Demonstrate ECS World bootstrap compiles (tick loop wired in plan 07).
    {
        use flecs_ecs::prelude::*;
        use server_sim::ecs_components::CellId;

        let world = World::new();
        // Demonstrate component registration and a single tick.
        let entity = world.entity();
        entity.set(CellId(0));
        world.progress();
        tracing::info!("ECS World boot: OK (1 test entity, 1 tick)");
    }

    tracing::info!("Server init complete — tick loop not started (wires in plan 07)");
}
