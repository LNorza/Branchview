//! Capa fina de Tauri: comandos IPC, vigilancia de archivos y estado. La lógica vive en `branchview-core`.
mod watcher;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use branchview_core::domain::*;
use branchview_core::error::Error;
use branchview_core::{repo, store};
use tauri::{AppHandle, Manager, State};

type Res<T> = Result<T, Error>;

#[derive(Default)]
struct AppState {
    watcher: Mutex<Option<watcher::Handle>>,
}

fn config_file(app: &AppHandle) -> Res<PathBuf> {
    let dir = app.path().app_config_dir().map_err(|e| Error::Git(e.to_string()))?;
    Ok(dir.join("repos.json"))
}

/// Las operaciones de git bloquean: se ejecutan fuera del hilo de la interfaz.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Res<T> + Send + 'static) -> Res<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| Error::Git(e.to_string()))?
}

#[tauri::command]
fn core_version() -> &'static str {
    branchview_core::VERSION
}

#[tauri::command]
fn list_repos(app: AppHandle) -> Res<Vec<RepoEntry>> {
    Ok(store::load(&config_file(&app)?))
}

#[tauri::command]
fn add_repo(app: AppHandle, path: String) -> Res<Vec<RepoEntry>> {
    store::add(&config_file(&app)?, Path::new(&path))
}

/// Añade todos los repos que haya dentro de una carpeta. Devuelve la lista y cuántos eran nuevos.
#[tauri::command]
fn add_folder(app: AppHandle, path: String) -> Res<Vec<RepoEntry>> {
    let file = config_file(&app)?;
    let mut list = store::load(&file);
    for p in store::discover(Path::new(&path), 3) {
        list = store::add(&file, &p)?;
    }
    if list.is_empty() {
        return Err(Error::NotARepo);
    }
    Ok(list)
}

#[tauri::command]
fn remove_repo(app: AppHandle, path: String) -> Res<Vec<RepoEntry>> {
    store::remove(&config_file(&app)?, &path)
}

#[tauri::command]
async fn repo_status(path: String) -> Res<RepoStatus> {
    blocking(move || repo::status(Path::new(&path))).await
}

#[tauri::command]
async fn repo_graph(path: String, limit: usize) -> Res<Graph> {
    blocking(move || repo::graph(Path::new(&path), limit.clamp(1, 20_000))).await
}

#[tauri::command]
async fn commit_detail(path: String, id: String) -> Res<CommitDetail> {
    blocking(move || repo::commit_detail(Path::new(&path), &id)).await
}

#[tauri::command]
async fn file_diff(path: String, file: String, side: DiffSide) -> Res<FileDiff> {
    blocking(move || repo::file_diff(Path::new(&path), &file, side)).await
}

/// Vigila un único repo a la vez (el que está abierto). `None` deja de vigilar.
#[tauri::command]
fn watch_repo(app: AppHandle, state: State<'_, AppState>, path: Option<String>) -> Res<()> {
    let mut slot = state.watcher.lock().map_err(|_| Error::Git("estado bloqueado".into()))?;
    *slot = None; // soltar el anterior lo detiene
    if let Some(p) = path {
        repo::open(Path::new(&p))?;
        *slot = Some(watcher::start(app, PathBuf::from(p)).map_err(|e| Error::Git(e.to_string()))?);
    }
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            core_version, list_repos, add_repo, add_folder, remove_repo, repo_status, repo_graph, commit_detail, file_diff, watch_repo
        ])
        .run(tauri::generate_context!())
        .expect("error al arrancar Branchview");
}
