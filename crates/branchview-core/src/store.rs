//! Lista de repos guardada en un JSON y descubrimiento de repos dentro de una carpeta.
use std::fs;
use std::path::{Path, PathBuf};

use crate::domain::RepoEntry;
use crate::error::{Error, Result};

pub fn entry_for(path: &Path) -> RepoEntry {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string());
    RepoEntry { path: path.to_string_lossy().into_owned(), name }
}

pub fn load(file: &Path) -> Vec<RepoEntry> {
    fs::read_to_string(file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn save(file: &Path, repos: &[RepoEntry]) -> Result<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let json = serde_json::to_string_pretty(repos).map_err(|e| Error::Git(e.to_string()))?;
    // Escritura atómica: un corte a mitad no deja la lista corrupta.
    let tmp = file.with_extension("tmp");
    fs::write(&tmp, json)?;
    fs::rename(tmp, file)?;
    Ok(())
}

/// Añade un repo (ignora duplicados) y devuelve la lista ordenada por nombre.
pub fn add(file: &Path, path: &Path) -> Result<Vec<RepoEntry>> {
    crate::repo::open(path)?;
    let canon = fs::canonicalize(path)?;
    let mut list = load(file);
    let e = entry_for(&canon);
    if !list.iter().any(|r| r.path == e.path) {
        list.push(e);
    }
    list.sort_by_key(|r| r.name.to_lowercase());
    save(file, &list)?;
    Ok(list)
}

pub fn remove(file: &Path, path: &str) -> Result<Vec<RepoEntry>> {
    let mut list = load(file);
    list.retain(|r| r.path != path);
    save(file, &list)?;
    Ok(list)
}

/// Busca repos git dentro de `root` hasta `depth` niveles (sin entrar en repos ni en carpetas pesadas).
pub fn discover(root: &Path, depth: usize) -> Vec<PathBuf> {
    let mut found = Vec::new();
    walk(root, depth, &mut found);
    found
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if dir.join(".git").exists() {
        out.push(dir.to_path_buf());
        return;
    }
    if depth == 0 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let name = e.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') || name == "node_modules" || name == "target" {
            continue;
        }
        if e.file_type().is_ok_and(|t| t.is_dir()) {
            walk(&e.path(), depth - 1, out);
        }
    }
}

/// Comando de ejecución guardado por repo (ruta → comando).
pub fn load_commands(file: &Path) -> std::collections::BTreeMap<String, String> {
    fs::read_to_string(file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

/// Guarda el comando de un repo; uno vacío lo borra.
pub fn save_command(file: &Path, repo: &str, command: &str) -> Result<std::collections::BTreeMap<String, String>> {
    let mut map = load_commands(file);
    if command.trim().is_empty() {
        map.remove(repo);
    } else {
        map.insert(repo.to_owned(), command.trim().to_owned());
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = file.with_extension("tmp");
    fs::write(&tmp, serde_json::to_string_pretty(&map).map_err(|e| Error::Git(e.to_string()))?)?;
    fs::rename(tmp, file)?;
    Ok(map)
}
