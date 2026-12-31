//! Núcleo de Branchview: lógica de git, grafo y ejecución de proyectos, sin dependencia de Tauri.
//! Las fases 0.7 en adelante añaden aquí los módulos de dominio y servicios.

pub mod error;

/// Versión del núcleo (la del workspace).
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
