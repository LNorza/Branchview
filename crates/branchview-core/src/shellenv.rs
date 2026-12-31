//! PATH del shell de login. Las apps lanzadas desde el menú (macOS/Linux) no heredan el PATH de la terminal:
//! sin esto no se ven `node`, `npm`, `pnpm` (nvm, volta…), el `git` de Homebrew, `cargo`, etc.
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

const MARK: &str = "__BV__";

/// Extrae el PATH impreso entre marcadores (el rc del shell puede imprimir ruido antes y después).
pub fn parse_marked(out: &str) -> Option<String> {
    let start = out.find(MARK)? + MARK.len();
    let end = out[start..].find(MARK)? + start;
    let p = &out[start..end];
    (!p.is_empty()).then(|| p.to_owned())
}

/// Une los directorios de `current`, los de `login` y algunos fijos, sin repetir y conservando el orden.
pub fn merge_paths(current: &str, login: Option<&str>, extra: &[&str]) -> String {
    let sep = if cfg!(windows) { ';' } else { ':' };
    let mut seen = Vec::<&str>::new();
    for d in current.split(sep).chain(login.unwrap_or("").split(sep)).chain(extra.iter().copied()) {
        if !d.is_empty() && !seen.contains(&d) {
            seen.push(d);
        }
    }
    seen.join(&sep.to_string())
}

#[cfg(not(windows))]
fn from_login_shell() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    // Interactivo y de login: es donde nvm y similares se inicializan.
    let mut child = Command::new(shell)
        .args(["-ilc", &format!("printf '{MARK}%s{MARK}' \"$PATH\"")])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let start = Instant::now();
    loop {
        if child.try_wait().ok()?.is_some() {
            break;
        }
        if start.elapsed() > Duration::from_secs(5) {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        thread::sleep(Duration::from_millis(20));
    }
    let mut out = String::new();
    std::io::Read::read_to_string(&mut child.stdout.take()?, &mut out).ok()?;
    parse_marked(&out)
}

#[cfg(windows)]
fn from_login_shell() -> Option<String> {
    None
}

/// PATH que deben usar los procesos hijos. Se calcula una sola vez.
pub fn path() -> &'static str {
    static PATH: OnceLock<String> = OnceLock::new();
    PATH.get_or_init(|| {
        let current = std::env::var("PATH").unwrap_or_default();
        let login = from_login_shell();
        let extra: &[&str] = if cfg!(windows) { &[] } else { &["/usr/local/bin", "/opt/homebrew/bin", "/opt/local/bin", "/usr/bin", "/bin"] };
        let home_bins: Vec<PathBuf> = std::env::var_os("HOME").map(|h| vec![PathBuf::from(h).join(".cargo/bin")]).unwrap_or_default();
        let hb: Vec<String> = home_bins.iter().map(|p| p.to_string_lossy().into_owned()).collect();
        let mut ex: Vec<&str> = extra.to_vec();
        ex.extend(hb.iter().map(String::as_str));
        merge_paths(&current, login.as_deref(), &ex)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extrae_el_path_entre_marcadores_ignorando_el_ruido() {
        assert_eq!(parse_marked("bienvenido\n__BV__/a:/b__BV__\nadiós").as_deref(), Some("/a:/b"));
        assert_eq!(parse_marked("sin marcadores"), None);
        assert_eq!(parse_marked("__BV____BV__"), None);
    }

    #[test]
    fn el_path_final_incluye_el_actual_y_no_esta_vacio() {
        let cur = std::env::var("PATH").unwrap_or_default();
        let first = cur.split(if cfg!(windows) { ';' } else { ':' }).next().unwrap_or("");
        assert!(!path().is_empty());
        assert!(path().contains(first));
    }

    #[cfg(not(windows))]
    #[test]
    fn une_sin_repetir_y_conserva_el_orden() {
        assert_eq!(merge_paths("/a:/b", Some("/b:/c"), &["/a", "/d"]), "/a:/b:/c:/d");
        assert_eq!(merge_paths("", None, &[]), "");
    }
}
