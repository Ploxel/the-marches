// Persistence connection stubs — real implementation in P3. INFRA-03 (sqlx/PostgreSQL) and INFRA-04 (fred/Redis).

/// Connect to PostgreSQL using sqlx. Stub — wired in P3.
///
/// INFRA-03: The real implementation will create a `sqlx::PgPool` from the DATABASE_URL
/// environment variable and run migrations at startup.
pub async fn connect_postgres() -> anyhow::Result<()> {
    todo!("INFRA-03: wire sqlx PgPool in P3")
}

/// Connect to Redis using fred. Stub — wired in P3.
///
/// INFRA-04: The real implementation will create a `fred::RedisClient` with cluster
/// support enabled (fred 10 supports native Redis cluster rebalancing).
pub async fn connect_redis() -> anyhow::Result<()> {
    todo!("INFRA-04: wire fred RedisClient in P3")
}
