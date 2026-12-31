//! Núcleo de Branchview: lógica de git, grafo y ejecución de proyectos, sin dependencia de Tauri.

pub mod actions;
pub mod cache;
pub mod cli;
pub mod domain;
pub mod error;
pub mod lanes;
pub mod repo;
pub mod envfile;
pub mod runner;
pub mod shellenv;
pub mod store;

/// Versión del núcleo (la del workspace).
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
