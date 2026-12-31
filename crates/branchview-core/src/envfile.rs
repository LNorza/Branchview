//! Archivos `.env` de un repo: listar, leer y guardar. Solo toca archivos llamados `.env` / `.env.*`
//! dentro del repo; rechaza rutas fuera de él, otros nombres y enlaces simbólicos.
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::cli::{self, SHORT};
use crate::error::{Error, Result};

/// Tamaño máximo editable en la interfaz.
pub const MAX_BYTES: u64 = 256 * 1024;
const SKIP: [&str; 9] = ["node_modules", ".git", "dist", "build", "vendor", ".next", ".venv", "venv", "target"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvFile {
    /// Ruta relativa al repo, con «/».
    pub file: String,
    /// Está en .gitignore (si no, podrías subir secretos por accidente).
    pub ignored: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvContent {
    pub file: String,
    pub content: String,
    pub ignored: bool,
}

fn is_env_name(n: &str) -> bool {
    n == ".env" || (n.starts_with(".env.") && n.len() > 5 && n[5..].split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')))
}

fn invalid(m: &str) -> Error {
    Error::Invalid(m.to_owned())
}

/// Valida una ruta relativa de `.env` y la resuelve dentro del repo.
fn resolve(repo: &Path, raw: &str) -> Result<(String, PathBuf)> {
    let input = raw.trim().replace('\\', "/");
    let p = Path::new(&input);
    let bytes = input.as_bytes();
    if input.is_empty() || input.contains('\0') || p.is_absolute() || (bytes.len() > 1 && bytes[1] == b':') {
        return Err(invalid("Ruta de archivo inválida"));
    }
    let mut parts: Vec<&str> = Vec::new();
    for c in p.components() {
        match c {
            Component::Normal(s) => parts.push(s.to_str().ok_or_else(|| invalid("Ruta de archivo inválida"))?),
            Component::CurDir => {}
            _ => return Err(invalid("El archivo está fuera del repo")),
        }
    }
    let name = parts.last().ok_or_else(|| invalid("Ruta de archivo inválida"))?;
    if !is_env_name(name) {
        return Err(invalid("Solo se pueden editar archivos .env (.env, .env.local, .env.production…)"));
    }
    if parts.iter().any(|s| *s == ".git" || *s == "node_modules") {
        return Err(invalid("Ruta no permitida"));
    }
    let rel = parts.join("/");
    let abs = parts.iter().fold(repo.to_path_buf(), |a, s| a.join(s));
    let real_repo = fs::canonicalize(repo)?;
    let real_dir = fs::canonicalize(abs.parent().unwrap_or(repo)).map_err(|_| invalid("La carpeta no existe"))?;
    if !real_dir.starts_with(&real_repo) {
        return Err(invalid("El archivo está fuera del repo"));
    }
    if let Ok(md) = fs::symlink_metadata(&abs)
        && (md.file_type().is_symlink() || !md.is_file())
    {
        return Err(invalid("No es un archivo normal (los enlaces simbólicos no están permitidos)"));
    }
    Ok((rel, abs))
}

fn is_ignored(repo: &Path, rel: &str) -> bool {
    // `check-ignore` sale con 1 cuando NO está ignorado: eso llega como error.
    cli::run(repo, &["check-ignore", "-q", "--", rel], SHORT).is_ok()
}

/// Busca archivos .env en la raíz y hasta 3 niveles de subcarpetas.
pub fn list(repo: &Path) -> Result<Vec<EnvFile>> {
    fn walk(dir: &Path, rel: &str, depth: usize, out: &mut Vec<String>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let Ok(t) = e.file_type() else { continue };
            let child = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
            if t.is_file() && is_env_name(&name) {
                out.push(child);
            } else if t.is_dir() && depth < 3 && !SKIP.contains(&name.as_str()) {
                walk(&e.path(), &child, depth + 1, out);
            }
        }
    }
    let mut found = Vec::new();
    walk(repo, "", 0, &mut found);
    found.sort_by(|a, b| a.matches('/').count().cmp(&b.matches('/').count()).then_with(|| a.cmp(b)));
    found.truncate(100);
    Ok(found.into_iter().map(|file| EnvFile { ignored: is_ignored(repo, &file), file }).collect())
}

pub fn read(repo: &Path, file: &str) -> Result<EnvContent> {
    let (rel, abs) = resolve(repo, file)?;
    let md = fs::metadata(&abs).map_err(|_| invalid("El archivo no existe"))?;
    if md.len() > MAX_BYTES {
        return Err(Error::Invalid(format!("El archivo es demasiado grande para editarlo aquí ({} KB)", md.len() / 1024)));
    }
    let content = fs::read_to_string(&abs).map_err(|_| invalid("El archivo no es texto UTF-8"))?;
    Ok(EnvContent { ignored: is_ignored(repo, &rel), file: rel, content })
}

/// Guarda (o crea) un .env de forma atómica, conservando los permisos del existente (0600 si es nuevo).
pub fn write(repo: &Path, file: &str, content: &str) -> Result<EnvContent> {
    if content.contains('\0') {
        return Err(invalid("El contenido tiene caracteres no válidos"));
    }
    if content.len() as u64 > MAX_BYTES {
        return Err(invalid("El contenido es demasiado grande"));
    }
    let (rel, abs) = resolve(repo, file)?;
    let tmp = abs.with_file_name(format!(".env-tmp-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)));
    let res = (|| -> std::io::Result<()> {
        let mut f = fs::OpenOptions::new();
        f.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
            let mode = fs::metadata(&abs).map(|m| m.permissions().mode() & 0o777).unwrap_or(0o600);
            f.mode(mode);
        }
        let mut f = f.open(&tmp)?;
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, &abs)
    })();
    if let Err(e) = res {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(EnvContent { ignored: is_ignored(repo, &rel), file: rel, content: content.to_owned() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solo_acepta_nombres_env() {
        for ok in [".env", ".env.local", ".env.production", ".env.dev-1"] {
            assert!(is_env_name(ok), "{ok}");
        }
        for bad in ["env", ".envrc", ".env.", ".env..x", "x.env", ".env.a b", ".environment"] {
            assert!(!is_env_name(bad), "{bad}");
        }
    }
}
