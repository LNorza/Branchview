//! Capa fina de Tauri: comandos IPC, vigilancia de archivos y estado. La lógica vive en `branchview-core`.

#[tauri::command]
fn core_version() -> &'static str {
    branchview_core::VERSION
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![core_version])
        .run(tauri::generate_context!())
        .expect("error al arrancar Branchview");
}
