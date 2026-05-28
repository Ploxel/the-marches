//! Observability setup — tracing + tokio-console (OPS-02).
//!
//! # Usage
//!
//! Call `init_observability()` once at the very start of `main()` before any other
//! async code runs. The subscriber is selected based on the `TOKIO_CONSOLE` env var:
//!
//! - `TOKIO_CONSOLE=1` → `console_subscriber::init()` — starts gRPC listener on :6669
//!   and enables the full tokio-console async task dashboard.
//! - Unset (default) → `tracing_subscriber::fmt` with `RUST_LOG` env filter.
//!
//! # Security
//!
//! T-02-02: The tokio-console gRPC listener exposes internal async task state on
//! :6669. It is gated behind the `TOKIO_CONSOLE` env var to prevent accidental
//! exposure in production builds. Never set `TOKIO_CONSOLE=1` on a public-facing
//! server node.

use tracing_subscriber::{fmt, EnvFilter};

/// Initialize the tracing subscriber.
///
/// Must be called once at the very start of `main()`, before any `tracing::info!` or
/// `tracing::span!` calls. Calling this function more than once will panic (the global
/// subscriber is set exactly once via `tracing::subscriber::set_global_default`).
///
/// # Behavior
///
/// - If `TOKIO_CONSOLE` is set to any non-empty value: installs `console_subscriber`
///   which opens a gRPC listener on `:6669` for tokio-console tool integration.
/// - Otherwise: installs `tracing_subscriber::fmt` with `RUST_LOG` env filter
///   (defaults to `info` if `RUST_LOG` is unset).
pub fn init_observability() {
    let use_console = std::env::var("TOKIO_CONSOLE")
        .map(|v| !v.is_empty())
        .unwrap_or(false);

    if use_console {
        // T-02-02: gates console_subscriber on TOKIO_CONSOLE env var.
        console_subscriber::init();
    } else {
        let filter = EnvFilter::try_from_default_env()
            .unwrap_or_else(|_| EnvFilter::new("info"));

        fmt().with_env_filter(filter).init();
    }
}

/// Initialize Prometheus metrics endpoint (feature-gated; stub for P1).
///
/// Enabled only when the `prometheus` cargo feature is active. The endpoint wiring
/// (binding address, exporter configuration) is deferred to P3 when Prometheus is
/// integrated into the observability stack.
#[cfg(feature = "prometheus")]
pub fn init_prometheus() {
    // P3 stub: wire metrics-exporter-prometheus here.
    // For now this compiles clean under --features prometheus but does nothing.
}
