//! Ejecución del binario `git`. Se usa para lo que libgit2 no hace bien (red, hooks, stash, merge):
//! respeta tu configuración, credenciales, SSH y los hooks del proyecto.
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use crate::error::{Error, Result};

/// Límite por defecto para operaciones locales rápidas.
pub const SHORT: Duration = Duration::from_secs(60);
/// Commit y push pueden ejecutar hooks que corren pruebas o builds.
pub const HOOKS: Duration = Duration::from_secs(15 * 60);

/// Ejecuta `git <args>` en `repo` y devuelve la salida estándar. Si falla, el error lleva el texto de git.
pub fn run(repo: &Path, args: &[&str], timeout: Duration) -> Result<String> {
    let mut cmd = Command::new("git");
    cmd.args(args)
        .current_dir(repo)
        // Nunca pedir nada por la terminal: no hay terminal, se quedaría colgado.
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("GIT_SEQUENCE_EDITOR", "true")
        // Mensajes en inglés: la interfaz los reconoce para explicarlos en español.
        .env("LC_ALL", "C")
        .env("PATH", crate::shellenv::path())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // sin ventana de consola
    }
    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound { Error::Invalid("No se encontró git. Instálalo y vuelve a intentarlo.".into()) } else { Error::Io(e) }
    })?;

    // Se leen las dos salidas en hilos para que un buffer lleno no bloquee al proceso.
    let mut out = child.stdout.take().expect("stdout");
    let mut err = child.stderr.take().expect("stderr");
    let t_out = thread::spawn(move || { let mut s = String::new(); let _ = out.read_to_string(&mut s); s });
    let t_err = thread::spawn(move || { let mut s = String::new(); let _ = err.read_to_string(&mut s); s });

    let start = Instant::now();
    let status = loop {
        if let Some(st) = child.try_wait()? {
            break Some(st);
        }
        if start.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        thread::sleep(Duration::from_millis(25));
    };
    let stdout = t_out.join().unwrap_or_default();
    let stderr = t_err.join().unwrap_or_default();

    match status {
        Some(st) if st.success() => Ok(stdout),
        Some(_) => {
            let text = [stderr.trim(), stdout.trim()].iter().filter(|s| !s.is_empty()).copied().collect::<Vec<_>>().join("\n");
            Err(Error::Cli(if text.is_empty() { format!("git {} falló sin mensaje", args.first().unwrap_or(&"")) } else { text }))
        }
        None => {
            let tail: String = stderr.lines().rev().take(8).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
            Err(Error::Cli(format!("git {} se canceló: superó el límite de {} s.\n\nÚltima salida:\n{}", args.first().unwrap_or(&""), timeout.as_secs(), tail)))
        }
    }
}
