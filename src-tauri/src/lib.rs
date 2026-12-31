//! Capa fina de Tauri: comandos IPC, vigilancia de archivos y estado. La lógica vive en `branchview-core`.
mod watcher;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use branchview_core::domain::*;
use branchview_core::error::Error;
use branchview_core::cache::GraphCache;
use branchview_core::envfile::{self, EnvContent, EnvFile};
use branchview_core::runner::{self, Event, RunInfo, RunLog, Runner};
use branchview_core::{actions, repo, store};
use tauri::{AppHandle, Emitter, Manager, State};

type Res<T> = Result<T, Error>;

#[derive(Default)]
struct AppState {
    watcher: Mutex<Option<watcher::Handle>>,
    /// Un cerrojo por repo: las operaciones que escriben no se pisan entre sí (ni con un doble clic).
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    /// Procesos de «Run». Se crea al arrancar, cuando ya existe el `AppHandle` para emitir eventos.
    runner: OnceLock<Arc<Runner>>,
    graphs: Arc<GraphCache>,
}

impl AppState {
    fn runner(&self) -> Res<Arc<Runner>> {
        self.runner.get().cloned().ok_or_else(|| Error::Invalid("La app aún está arrancando.".into()))
    }

    fn lock_for(&self, path: &str) -> Arc<Mutex<()>> {
        let mut m = self.locks.lock().unwrap_or_else(|e| e.into_inner());
        m.entry(path.to_owned()).or_default().clone()
    }
}

/// Ejecuta una operación de escritura sobre un repo, de una en una, fuera del hilo de la interfaz.
async fn write<T: Send + 'static>(state: &AppState, path: String, f: impl FnOnce(&Path) -> Res<T> + Send + 'static) -> Res<T> {
    let lock = state.lock_for(&path);
    blocking(move || {
        let _g = lock.lock().unwrap_or_else(|e| e.into_inner());
        f(Path::new(&path))
    })
    .await
}

fn config_file(app: &AppHandle) -> Res<PathBuf> {
    config_path(app, "repos.json")
}

fn config_path(app: &AppHandle, name: &str) -> Res<PathBuf> {
    let dir = app.path().app_config_dir().map_err(|e| Error::Git(e.to_string()))?;
    Ok(dir.join(name))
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
async fn repo_graph(state: State<'_, AppState>, path: String, limit: usize) -> Res<Graph> {
    let cache = state.graphs.clone();
    blocking(move || cache.get(Path::new(&path), limit.clamp(1, 20_000))).await
}

#[tauri::command]
async fn commit_detail(path: String, id: String) -> Res<CommitDetail> {
    blocking(move || repo::commit_detail(Path::new(&path), &id)).await
}

#[tauri::command]
async fn file_diff(path: String, file: String, side: DiffSide) -> Res<FileDiff> {
    blocking(move || repo::file_diff(Path::new(&path), &file, side)).await
}

#[tauri::command]
async fn stage(state: State<'_, AppState>, path: String, files: Vec<String>) -> Res<()> {
    write(&state, path, move |p| actions::stage(p, &files)).await
}

#[tauri::command]
async fn unstage(state: State<'_, AppState>, path: String, files: Vec<String>) -> Res<()> {
    write(&state, path, move |p| actions::unstage(p, &files)).await
}

#[tauri::command]
async fn discard(state: State<'_, AppState>, path: String, files: Vec<String>) -> Res<()> {
    write(&state, path, move |p| actions::discard(p, &files)).await
}

#[tauri::command]
async fn delete_untracked(state: State<'_, AppState>, path: String, files: Vec<String>) -> Res<()> {
    write(&state, path, move |p| actions::delete_untracked(p, &files)).await
}

/// Devuelve el id completo del nuevo commit (sirve para «Deshacer»).
#[tauri::command]
async fn commit(state: State<'_, AppState>, path: String, message: String, amend: bool) -> Res<String> {
    write(&state, path, move |p| actions::commit(p, &message, amend)).await
}

#[tauri::command]
async fn undo_commit(state: State<'_, AppState>, path: String, expected: String) -> Res<()> {
    write(&state, path, move |p| actions::undo_commit(p, &expected)).await
}

#[tauri::command]
async fn fetch(state: State<'_, AppState>, path: String) -> Res<()> {
    write(&state, path, actions::fetch).await
}

#[tauri::command]
async fn pull(state: State<'_, AppState>, path: String, rebase: bool) -> Res<()> {
    write(&state, path, move |p| actions::pull(p, rebase)).await
}

#[tauri::command]
async fn push(state: State<'_, AppState>, path: String) -> Res<()> {
    write(&state, path, actions::push).await
}

#[tauri::command]
async fn stash_list(path: String) -> Res<Vec<StashEntry>> {
    blocking(move || actions::stash_list(Path::new(&path))).await
}

#[tauri::command]
async fn stash_save(state: State<'_, AppState>, path: String, message: String, include_untracked: bool) -> Res<()> {
    write(&state, path, move |p| actions::stash_save(p, &message, include_untracked)).await
}

#[tauri::command]
async fn stash_apply(state: State<'_, AppState>, path: String, index: usize, pop: bool) -> Res<()> {
    write(&state, path, move |p| actions::stash_apply(p, index, pop)).await
}

#[tauri::command]
async fn stash_drop(state: State<'_, AppState>, path: String, index: usize) -> Res<()> {
    write(&state, path, move |p| actions::stash_drop(p, index)).await
}

#[tauri::command]
async fn merge(state: State<'_, AppState>, path: String, branch: String) -> Res<()> {
    write(&state, path, move |p| actions::merge(p, &branch)).await
}

#[tauri::command]
async fn merge_abort(state: State<'_, AppState>, path: String) -> Res<()> {
    write(&state, path, actions::merge_abort).await
}

#[tauri::command]
async fn tag_create(state: State<'_, AppState>, path: String, name: String, target: Option<String>) -> Res<()> {
    write(&state, path, move |p| actions::tag_create(p, &name, target.as_deref())).await
}

#[tauri::command]
async fn tag_delete(state: State<'_, AppState>, path: String, name: String) -> Res<()> {
    write(&state, path, move |p| actions::tag_delete(p, &name)).await
}

#[tauri::command]
async fn branches(path: String) -> Res<Vec<BranchInfo>> {
    blocking(move || repo::branches(Path::new(&path))).await
}

#[tauri::command]
async fn switch_branch(state: State<'_, AppState>, path: String, name: String, remote: bool, detach: bool, auto_stash: bool) -> Res<()> {
    write(&state, path, move |p| actions::switch(p, &actions::Switch { name: &name, remote, detach, auto_stash })).await
}

#[tauri::command]
async fn create_branch(state: State<'_, AppState>, path: String, name: String, from: Option<String>, switch_to: bool) -> Res<()> {
    write(&state, path, move |p| actions::create_branch(p, &name, from.as_deref(), switch_to)).await
}

#[tauri::command]
async fn delete_branch(state: State<'_, AppState>, path: String, name: String, force: bool) -> Res<()> {
    write(&state, path, move |p| actions::delete_branch(p, &name, force)).await
}

#[tauri::command]
async fn rename_branch(state: State<'_, AppState>, path: String, old: String, new: String) -> Res<()> {
    write(&state, path, move |p| actions::rename_branch(p, &old, &new)).await
}

// ---------- Run ----------

#[tauri::command]
fn run_all_info(state: State<'_, AppState>) -> Res<Vec<(String, RunInfo)>> {
    Ok(state.runner()?.all_info())
}

#[tauri::command]
fn run_logs(state: State<'_, AppState>, path: String, since: u64) -> Res<RunLog> {
    Ok(state.runner()?.logs(&path, since))
}

#[tauri::command]
fn run_suggest(path: String) -> Option<String> {
    runner::suggest(Path::new(&path))
}

#[tauri::command]
fn run_start(state: State<'_, AppState>, path: String, command: String) -> Res<()> {
    state.runner()?.start(&path, &command)
}

#[tauri::command]
async fn run_stop(state: State<'_, AppState>, path: String) -> Res<()> {
    let r = state.runner()?;
    blocking(move || r.stop(&path)).await
}

#[tauri::command]
async fn run_restart(state: State<'_, AppState>, path: String, command: String) -> Res<()> {
    let r = state.runner()?;
    blocking(move || r.restart(&path, &command)).await
}

#[tauri::command]
fn run_clear(state: State<'_, AppState>, path: String) -> Res<()> {
    state.runner()?.clear(&path);
    Ok(())
}

#[tauri::command]
fn run_commands(app: AppHandle) -> Res<std::collections::BTreeMap<String, String>> {
    Ok(store::load_commands(&config_path(&app, "commands.json")?))
}

#[tauri::command]
fn run_save_command(app: AppHandle, path: String, command: String) -> Res<std::collections::BTreeMap<String, String>> {
    store::save_command(&config_path(&app, "commands.json")?, &path, &command)
}

// ---------- Archivos .env ----------

#[tauri::command]
async fn env_list(path: String) -> Res<Vec<EnvFile>> {
    blocking(move || envfile::list(Path::new(&path))).await
}

#[tauri::command]
async fn env_read(path: String, file: String) -> Res<EnvContent> {
    blocking(move || envfile::read(Path::new(&path), &file)).await
}

#[tauri::command]
async fn env_write(path: String, file: String, content: String) -> Res<EnvContent> {
    blocking(move || envfile::write(Path::new(&path), &file, &content)).await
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
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .setup(|app| {
            let handle = app.handle().clone();
            let sink: runner::Sink = Arc::new(move |ev: Event| {
                let _ = handle.emit("run-event", &ev);
            });
            let _ = app.state::<AppState>().runner.set(Arc::new(Runner::new(sink)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            core_version, list_repos, add_repo, add_folder, remove_repo, repo_status, repo_graph, commit_detail, file_diff, watch_repo, stage, unstage, discard,
            delete_untracked, commit, undo_commit, fetch, pull, push, stash_list, stash_save, stash_apply, stash_drop, merge,
            merge_abort, tag_create, tag_delete, branches, switch_branch, create_branch, delete_branch, rename_branch,
            run_all_info, run_logs, run_suggest, run_start, run_stop, run_restart, run_clear, run_commands, run_save_command,
            env_list, env_read, env_write
        ])
        .build(tauri::generate_context!())
        .expect("error al arrancar Branchview");

    app.run(|app, event| {
        // Al salir se cierran todos los procesos lanzados desde la app (y sus hijos).
        if let tauri::RunEvent::Exit = event
            && let Ok(r) = app.state::<AppState>().runner()
        {
            r.stop_all();
        }
    });
}
