//! Operaciones que modifican el repo. Cada una valida sus entradas y delega en el binario `git`.
use std::path::Path;

use crate::cli::{self, HOOKS, SHORT};
use crate::domain::StashEntry;
use crate::error::{Error, Result};
use crate::repo;

fn pathspec_args<'a>(base: &[&'a str], files: &'a [String]) -> Vec<&'a str> {
    let mut v = base.to_vec();
    v.push("--");
    v.extend(files.iter().map(String::as_str));
    v
}

/// Prepara archivos (nuevos, editados o borrados). Lista vacía = todo.
pub fn stage(path: &Path, files: &[String]) -> Result<()> {
    if files.is_empty() {
        cli::run(path, &["add", "-A"], SHORT)?;
    } else {
        cli::run(path, &pathspec_args(&["add", "-A"], files), SHORT)?;
    }
    Ok(())
}

/// Quita archivos de lo preparado. Lista vacía = todo.
pub fn unstage(path: &Path, files: &[String]) -> Result<()> {
    let has_head = repo::open(path)?.head().is_ok();
    let base: &[&str] = if has_head { &["restore", "--staged"] } else { &["rm", "--cached", "-r", "-q"] };
    if files.is_empty() {
        let mut v = base.to_vec();
        v.extend(["--", "."]);
        cli::run(path, &v, SHORT)?;
    } else {
        cli::run(path, &pathspec_args(base, files), SHORT)?;
    }
    Ok(())
}

/// Descarta los cambios sin preparar de archivos con seguimiento. No se puede deshacer.
pub fn discard(path: &Path, files: &[String]) -> Result<()> {
    if files.is_empty() {
        return Err(Error::Invalid("No hay archivos que descartar.".into()));
    }
    cli::run(path, &pathspec_args(&["restore"], files), SHORT)?;
    Ok(())
}

/// Borra archivos sin seguimiento. No se puede deshacer.
pub fn delete_untracked(path: &Path, files: &[String]) -> Result<()> {
    if files.is_empty() {
        return Err(Error::Invalid("No hay archivos que borrar.".into()));
    }
    cli::run(path, &pathspec_args(&["clean", "-f"], files), SHORT)?;
    Ok(())
}

/// Hace commit de lo preparado y devuelve el id corto del nuevo HEAD. Los hooks del proyecto se ejecutan.
pub fn commit(path: &Path, message: &str, amend: bool) -> Result<String> {
    let message = message.trim();
    if message.is_empty() && !amend {
        return Err(Error::Invalid("Escribe un mensaje para el commit.".into()));
    }
    let mut args = vec!["commit"];
    if amend {
        args.push("--amend");
    }
    if message.is_empty() {
        args.push("--no-edit");
    } else {
        args.extend(["-m", message]);
    }
    cli::run(path, &args, HOOKS)?;
    Ok(cli::run(path, &["rev-parse", "HEAD"], SHORT)?.trim().to_owned())
}

/// Deshace el último commit conservando los cambios preparados. Solo si HEAD sigue siendo `expected`.
pub fn undo_commit(path: &Path, expected: &str) -> Result<()> {
    let head = cli::run(path, &["rev-parse", "HEAD"], SHORT)?;
    if head.trim() != expected {
        return Err(Error::Invalid("Ya hay commits más nuevos: no se puede deshacer automáticamente.".into()));
    }
    if cli::run(path, &["rev-parse", "--verify", "-q", "HEAD~1"], SHORT).is_err() {
        return Err(Error::Invalid("Es el primer commit del repo: no hay nada anterior a lo que volver.".into()));
    }
    cli::run(path, &["reset", "--soft", "HEAD~1"], SHORT)?;
    Ok(())
}

pub fn fetch(path: &Path) -> Result<()> {
    cli::run(path, &["fetch", "--all", "--prune"], HOOKS)?;
    Ok(())
}

/// Trae los cambios del servidor. Sin `rebase` solo avanza si no hay divergencia.
pub fn pull(path: &Path, rebase: bool) -> Result<()> {
    cli::run(path, &["pull", if rebase { "--rebase" } else { "--ff-only" }], HOOKS)?;
    Ok(())
}

/// Sube la rama actual; si no tiene servidor asociado, la publica en `origin` (o el primer remoto).
pub fn push(path: &Path) -> Result<()> {
    let r = repo::open(path)?;
    let st = repo::status(path)?;
    if st.upstream.is_some() {
        cli::run(path, &["push"], HOOKS)?;
        return Ok(());
    }
    let remotes = r.remotes()?;
    let remote = remotes.iter().flatten().find(|n| *n == "origin").or_else(|| remotes.iter().flatten().next());
    let Some(remote) = remote else {
        return Err(Error::Invalid("Este repo no tiene ningún servidor (remoto) configurado.".into()));
    };
    cli::run(path, &["push", "-u", remote, "HEAD"], HOOKS)?;
    Ok(())
}

pub fn stash_list(path: &Path) -> Result<Vec<StashEntry>> {
    let out = cli::run(path, &["stash", "list", "--format=%gd%x1f%s%x1f%ct"], SHORT)?;
    Ok(out
        .lines()
        .enumerate()
        .filter_map(|(i, l)| {
            let mut p = l.split('\x1f');
            let _ref = p.next()?;
            Some(StashEntry { index: i, message: p.next()?.to_owned(), time: p.next()?.parse().ok()? })
        })
        .collect())
}

pub fn stash_save(path: &Path, message: &str, include_untracked: bool) -> Result<()> {
    let mut args = vec!["stash", "push"];
    if include_untracked {
        args.push("-u");
    }
    let m = message.trim();
    if !m.is_empty() {
        args.extend(["-m", m]);
    }
    cli::run(path, &args, SHORT)?;
    Ok(())
}

fn stash_ref(index: usize) -> String {
    format!("stash@{{{index}}}")
}

/// `apply` conserva el stash; `pop` lo elimina si se aplicó bien.
pub fn stash_apply(path: &Path, index: usize, pop: bool) -> Result<()> {
    cli::run(path, &["stash", if pop { "pop" } else { "apply" }, &stash_ref(index)], SHORT)?;
    Ok(())
}

pub fn stash_drop(path: &Path, index: usize) -> Result<()> {
    cli::run(path, &["stash", "drop", &stash_ref(index)], SHORT)?;
    Ok(())
}

/// Un nombre de rama o etiqueta no puede empezar por «-» (se confundiría con una opción de git).
fn valid_name(name: &str) -> Result<&str> {
    let n = name.trim();
    if n.is_empty() || n.starts_with('-') || n.contains(char::is_whitespace) {
        return Err(Error::Invalid("El nombre no puede estar vacío, tener espacios ni empezar con «-».".into()));
    }
    Ok(n)
}

/// Qué cambiar y cómo.
pub struct Switch<'a> {
    pub name: &'a str,
    /// Es una rama remota (`origin/x`): se crea una local que la sigue.
    pub remote: bool,
    /// Ir a un commit sin rama (HEAD desacoplado).
    pub detach: bool,
    /// Guardar antes los cambios en un stash y dejar el árbol limpio.
    pub auto_stash: bool,
}

/// Prefijo de los stash que crea la app al cambiar de rama; permite ofrecer recuperarlos al volver.
pub const AUTO_STASH: &str = "branchview: cambios en ";

/// Cambia de rama. Con `auto_stash`, si el cambio falla los cambios guardados se restauran.
pub fn switch(path: &Path, sw: &Switch) -> Result<()> {
    let name = valid_name(sw.name)?;
    let mut args = vec!["switch"];
    if sw.detach {
        args.push("--detach");
    } else if sw.remote {
        args.push("--track");
    }
    args.push(name);

    let stashed = if sw.auto_stash {
        let st = repo::status(path)?;
        let label = st.branch.or(st.head).unwrap_or_else(|| "HEAD".into());
        let before = stash_list(path)?.len();
        cli::run(path, &["stash", "push", "-u", "-m", &format!("{AUTO_STASH}{label}")], SHORT)?;
        stash_list(path)?.len() > before // si no había nada que guardar, no se creó stash
    } else {
        false
    };

    match cli::run(path, &args, SHORT) {
        Ok(_) => Ok(()),
        Err(e) => {
            if stashed {
                let _ = cli::run(path, &["stash", "pop"], SHORT); // volver a como estaba
            }
            Err(e)
        }
    }
}

/// Crea una rama (opcionalmente desde otro punto) y, si se pide, cambia a ella.
pub fn create_branch(path: &Path, name: &str, from: Option<&str>, switch_to: bool) -> Result<()> {
    let n = valid_name(name)?;
    let mut args = vec![if switch_to { "switch" } else { "branch" }];
    if switch_to {
        args.push("-c");
    }
    args.push(n);
    if let Some(f) = from {
        args.push(valid_name(f)?);
    }
    cli::run(path, &args, SHORT)?;
    Ok(())
}

/// Elimina una rama local. Sin `force`, git se niega si tiene commits que no están en otra rama.
pub fn delete_branch(path: &Path, name: &str, force: bool) -> Result<()> {
    cli::run(path, &["branch", if force { "-D" } else { "-d" }, valid_name(name)?], SHORT)?;
    Ok(())
}

pub fn rename_branch(path: &Path, old: &str, new: &str) -> Result<()> {
    cli::run(path, &["branch", "-m", valid_name(old)?, valid_name(new)?], SHORT)?;
    Ok(())
}

pub fn merge(path: &Path, branch: &str) -> Result<()> {
    let b = valid_name(branch)?;
    cli::run(path, &["merge", "--no-edit", b], HOOKS)?;
    Ok(())
}

pub fn merge_abort(path: &Path) -> Result<()> {
    cli::run(path, &["merge", "--abort"], SHORT)?;
    Ok(())
}

pub fn tag_create(path: &Path, name: &str, target: Option<&str>) -> Result<()> {
    let n = valid_name(name)?;
    let mut args = vec!["tag", n];
    if let Some(t) = target {
        args.push(valid_name(t)?);
    }
    cli::run(path, &args, SHORT)?;
    Ok(())
}

pub fn tag_delete(path: &Path, name: &str) -> Result<()> {
    cli::run(path, &["tag", "-d", valid_name(name)?], SHORT)?;
    Ok(())
}
