//! Caché del grafo: recalcularlo recorre todo el historial, y el vigilante avisa con cada archivo que cambia.
//! Mientras ninguna rama, etiqueta ni HEAD se mueva, el grafo es el mismo.
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use crate::domain::Graph;
use crate::error::Result;
use crate::repo;

struct Entry {
    fingerprint: String,
    limit: usize,
    graph: Graph,
}

#[derive(Default)]
pub struct GraphCache {
    map: Mutex<HashMap<String, Entry>>,
    hits: std::sync::atomic::AtomicUsize,
}

impl GraphCache {
    /// Devuelve el grafo, reutilizando el guardado si las referencias no cambiaron y el límite es el mismo.
    pub fn get(&self, path: &Path, limit: usize) -> Result<Graph> {
        let key = path.to_string_lossy().into_owned();
        let fp = repo::fingerprint(path)?;
        {
            let map = self.map.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(e) = map.get(&key)
                && e.fingerprint == fp
                && e.limit == limit
            {
                self.hits.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                return Ok(e.graph.clone());
            }
        }
        let graph = repo::graph(path, limit)?;
        self.map.lock().unwrap_or_else(|e| e.into_inner()).insert(key, Entry { fingerprint: fp, limit, graph: graph.clone() });
        Ok(graph)
    }

    /// Cuántas veces se sirvió desde la caché (para pruebas y diagnóstico).
    pub fn hits(&self) -> usize {
        self.hits.load(std::sync::atomic::Ordering::Relaxed)
    }
}
