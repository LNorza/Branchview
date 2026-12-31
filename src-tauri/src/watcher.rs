//! Vigila un repo y avisa a la interfaz cuando cambia algo (archivos, índice, ramas).
//! No se observa el árbol entero con recursión del sistema: en proyectos con `node_modules`
//! o `target` agotaría los vigilantes de inotify, así que se recorren las carpetas y se omiten las pesadas.
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, Debouncer};
use tauri::{AppHandle, Emitter};

const SKIP: [&str; 7] = ["node_modules", "target", "dist", "build", ".next", ".venv", "__pycache__"];
const MAX_DIRS: usize = 4000;

pub type Handle = Debouncer<notify::RecommendedWatcher>;

fn dirs(root: &Path, out: &mut Vec<PathBuf>) {
    if out.len() >= MAX_DIRS {
        return;
    }
    out.push(root.to_path_buf());
    let Ok(rd) = fs::read_dir(root) else { return };
    for e in rd.flatten() {
        let name = e.file_name();
        let name = name.to_string_lossy();
        if name == ".git" || SKIP.contains(&name.as_ref()) {
            continue;
        }
        if e.file_type().is_ok_and(|t| t.is_dir()) {
            dirs(&e.path(), out);
        }
    }
}

/// Un evento que solo toca objetos internos de git no cambia nada visible.
fn relevant(p: &Path) -> bool {
    let s = p.to_string_lossy();
    !(s.contains("/.git/objects") || s.contains("\\.git\\objects") || s.ends_with(".lock"))
}

pub fn start(app: AppHandle, repo: PathBuf) -> notify::Result<Handle> {
    let emit_path = repo.to_string_lossy().into_owned();
    let mut deb = new_debouncer(Duration::from_millis(350), move |res: notify_debouncer_mini::DebounceEventResult| {
        if let Ok(events) = res
            && events.iter().any(|e| relevant(&e.path))
        {
            let _ = app.emit("repo-changed", &emit_path);
        }
    })?;
    let w = deb.watcher();
    let mut list = Vec::new();
    dirs(&repo, &mut list);
    for d in list {
        let _ = w.watch(&d, RecursiveMode::NonRecursive);
    }
    let git = repo.join(".git");
    let _ = w.watch(&git, RecursiveMode::NonRecursive); // HEAD, index
    let _ = w.watch(&git.join("refs"), RecursiveMode::Recursive); // ramas y etiquetas
    Ok(deb)
}
