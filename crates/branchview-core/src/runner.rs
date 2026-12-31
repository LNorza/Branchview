//! Ejecuta el comando de un proyecto (p. ej. `npm run dev`) y conserva su salida.
//! Un proceso por repo. Al detener se mata el árbol completo: si no, `npm run dev` deja hijos ocupando el puerto.
//! El núcleo no conoce Tauri: avisa de lo que ocurre mediante un `sink` (líneas nuevas por lotes y cambios de estado).
use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use regex::Regex;
use serde::Serialize;

use crate::error::{Error, Result};

const MAX_LINES: usize = 5000;
const TRIM_SLACK: usize = 500; // se recorta por lotes: quitar de a una línea con salida muy rápida sería caro
const MAX_LINE_CHARS: usize = 20_000;
const POLL_LIMIT: usize = 500;
const FIRST_LIMIT: usize = 2000;
const FLUSH_EVERY: Duration = Duration::from_millis(60);
const KILL_GRACE: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Stream {
    Out,
    Err,
    /// Mensajes de la app (comando lanzado, proceso terminado…).
    Sys,
}

#[derive(Debug, Clone, Serialize)]
pub struct RunLine {
    pub id: u64,
    pub s: Stream,
    pub t: String,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RunInfo {
    pub running: bool,
    pub stopping: bool,
    pub pid: Option<u32>,
    /// Milisegundos Unix.
    pub started_at: Option<u64>,
    pub code: Option<i32>,
    pub signal: Option<i32>,
    /// Comando con el que se lanzó.
    pub run_command: Option<String>,
    /// Primera dirección local que imprimió el proceso (para abrirla con un clic).
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunLog {
    pub info: RunInfo,
    pub lines: Vec<RunLine>,
    /// Líneas omitidas por ser demasiadas de golpe.
    pub skipped: usize,
    /// Id de la última línea (usar como `since` en la siguiente lectura).
    pub next: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Event {
    Lines { path: String, lines: Vec<RunLine> },
    State { path: String, info: RunInfo },
}

pub type Sink = Arc<dyn Fn(Event) + Send + Sync>;

struct State {
    lines: VecDeque<RunLine>,
    next_id: u64,
    emitted: u64,
    running: bool,
    stopping: bool,
    code: Option<i32>,
    signal: Option<i32>,
    url: Option<String>,
}

struct Proc {
    command: String,
    pid: Option<u32>,
    started_at: u64,
    st: Mutex<State>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn ansi() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b.").expect("regex ansi"))
}

fn local_url() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r#"\b(?:https?://)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d{2,5}(?:/[^\s"'<>`]*)?"#).expect("regex url"))
}

/// Primera dirección local de una línea, lista para abrir (con esquema, sin «/» final, 0.0.0.0 → localhost).
pub fn local_url_in(line: &str) -> Option<String> {
    let clean = ansi().replace_all(line, "");
    let m = local_url().find(&clean)?;
    let text = m.as_str().trim_end_matches(['.', ',', ';', ':', '!', '?', ')', ']', '}', '\'', '"']);
    let with_scheme = if text.starts_with("http://") || text.starts_with("https://") { text.to_owned() } else { format!("http://{text}") };
    let url = with_scheme.replacen("://0.0.0.0", "://localhost", 1);
    Some(url.strip_suffix('/').map(str::to_owned).unwrap_or(url))
}

/// Comando sugerido a partir de los archivos del proyecto.
pub fn suggest(repo: &Path) -> Option<String> {
    if let Ok(txt) = std::fs::read_to_string(repo.join("package.json"))
        && let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt)
    {
        let pm = if repo.join("pnpm-lock.yaml").exists() {
            "pnpm"
        } else if repo.join("yarn.lock").exists() {
            "yarn"
        } else if repo.join("bun.lockb").exists() || repo.join("bun.lock").exists() {
            "bun"
        } else {
            "npm"
        };
        let has = |n: &str| v.get("scripts").and_then(|s| s.get(n)).is_some_and(|x| x.is_string());
        if has("dev") {
            return Some(format!("{pm} run dev"));
        }
        if has("start") {
            return Some(if pm == "npm" { "npm start".into() } else { format!("{pm} start") });
        }
    }
    if repo.join("Cargo.toml").exists() {
        return Some("cargo run".into());
    }
    if repo.join("go.mod").exists() {
        return Some("go run .".into());
    }
    None
}

impl Proc {
    fn info(&self) -> RunInfo {
        let s = lock(&self.st);
        RunInfo {
            running: s.running,
            stopping: s.stopping,
            pid: if s.running { self.pid } else { None },
            started_at: Some(self.started_at),
            code: if s.running { None } else { s.code },
            signal: if s.running { None } else { s.signal },
            run_command: Some(self.command.clone()),
            url: s.url.clone(),
        }
    }

    fn push(&self, s: Stream, text: &str) {
        let mut st = lock(&self.st);
        if st.url.is_none() && s != Stream::Sys {
            st.url = local_url_in(text);
        }
        let t = if text.chars().count() > MAX_LINE_CHARS { format!("{}…", text.chars().take(MAX_LINE_CHARS).collect::<String>()) } else { text.to_owned() };
        let id = st.next_id;
        st.next_id += 1;
        st.lines.push_back(RunLine { id, s, t });
        if st.lines.len() > MAX_LINES + TRIM_SLACK {
            let drop = st.lines.len() - MAX_LINES;
            st.lines.drain(..drop);
        }
    }

    /// Líneas que aún no se han enviado.
    fn take_unsent(&self) -> Vec<RunLine> {
        let mut st = lock(&self.st);
        let from = st.emitted;
        st.emitted = st.next_id - 1;
        st.lines.iter().filter(|l| l.id > from).cloned().collect()
    }
}

pub struct Runner {
    procs: Mutex<HashMap<String, Arc<Proc>>>,
    sink: Sink,
}

fn read_lines(proc: Arc<Proc>, stream: Stream, src: impl Read) {
    let mut r = BufReader::new(src);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match r.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let line = String::from_utf8_lossy(&buf);
                proc.push(stream, line.trim_end_matches(['\n', '\r']));
            }
        }
    }
}

#[cfg(unix)]
fn signal_tree(pid: u32, force: bool) {
    // `kill` con PID negativo señala el grupo de procesos entero (el proceso se lanza en su propio grupo).
    let _ = Command::new("kill").args(["-s", if force { "KILL" } else { "TERM" }, "--", &format!("-{pid}")]).stdout(Stdio::null()).stderr(Stdio::null()).status();
}

#[cfg(windows)]
fn signal_tree(pid: u32, _force: bool) {
    use std::os::windows::process::CommandExt;
    let _ = Command::new("taskkill").args(["/pid", &pid.to_string(), "/T", "/F"]).creation_flags(0x0800_0000).stdout(Stdio::null()).stderr(Stdio::null()).status();
}

impl Runner {
    pub fn new(sink: Sink) -> Self {
        Self { procs: Mutex::new(HashMap::new()), sink }
    }

    fn get(&self, path: &str) -> Option<Arc<Proc>> {
        lock(&self.procs).get(path).cloned()
    }

    pub fn is_running(&self, path: &str) -> bool {
        self.get(path).is_some_and(|p| lock(&p.st).running)
    }

    pub fn info(&self, path: &str) -> RunInfo {
        self.get(path).map(|p| p.info()).unwrap_or_default()
    }

    pub fn all_info(&self) -> Vec<(String, RunInfo)> {
        lock(&self.procs).iter().map(|(k, p)| (k.clone(), p.info())).collect()
    }

    /// Líneas con id mayor que `since` (las más recientes si son demasiadas).
    pub fn logs(&self, path: &str, since: u64) -> RunLog {
        let Some(p) = self.get(path) else {
            return RunLog { info: RunInfo::default(), lines: vec![], skipped: 0, next: 0 };
        };
        let st = lock(&p.st);
        let mut lines: Vec<RunLine> = st.lines.iter().filter(|l| l.id > since).cloned().collect();
        let limit = if since == 0 { FIRST_LIMIT } else { POLL_LIMIT };
        let mut skipped = 0;
        if lines.len() > limit {
            skipped = lines.len() - limit;
            lines.drain(..skipped);
        }
        let next = st.next_id.saturating_sub(1);
        drop(st);
        RunLog { info: p.info(), lines, skipped, next }
    }

    pub fn clear(&self, path: &str) {
        if let Some(p) = self.get(path) {
            lock(&p.st).lines.clear();
        }
    }

    fn emit_state(&self, path: &str, p: &Proc) {
        (self.sink)(Event::State { path: path.to_owned(), info: p.info() });
    }

    pub fn start(self: &Arc<Self>, path: &str, command: &str) -> Result<()> {
        let command = command.trim();
        if command.is_empty() {
            return Err(Error::Invalid("Configura primero el comando a ejecutar.".into()));
        }
        if self.is_running(path) {
            return Err(Error::Invalid("Ya hay un proceso en ejecución en este repo.".into()));
        }

        #[cfg(windows)]
        let mut cmd = {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("cmd");
            c.args(["/C", command]).creation_flags(0x0800_0000 | 0x0000_0200); // sin consola + grupo propio
            c
        };
        #[cfg(not(windows))]
        let mut cmd = {
            use std::os::unix::process::CommandExt;
            let mut c = Command::new("sh");
            c.args(["-c", command]).process_group(0); // grupo propio: se puede matar a todos los hijos
            c
        };
        cmd.current_dir(path)
            .env("PATH", crate::shellenv::path())
            .env("FORCE_COLOR", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = cmd.spawn().map_err(|e| Error::Invalid(format!("No se pudo ejecutar el comando: {e}")))?;

        let proc = Arc::new(Proc {
            command: command.to_owned(),
            pid: Some(child.id()),
            started_at: now_ms(),
            st: Mutex::new(State { lines: VecDeque::new(), next_id: 1, emitted: 0, running: true, stopping: false, code: None, signal: None, url: None }),
        });
        lock(&self.procs).insert(path.to_owned(), proc.clone());
        proc.push(Stream::Sys, &format!("$ {command}"));
        self.emit_state(path, &proc);

        let out = child.stdout.take().expect("stdout");
        let err = child.stderr.take().expect("stderr");
        let (p1, p2) = (proc.clone(), proc.clone());
        let t_out = thread::spawn(move || read_lines(p1, Stream::Out, out));
        let t_err = thread::spawn(move || read_lines(p2, Stream::Err, err));

        // Envía las líneas nuevas por lotes mientras el proceso corre.
        let (pe, me, pathe) = (proc.clone(), self.clone(), path.to_owned());
        let emitter = thread::spawn(move || {
            loop {
                thread::sleep(FLUSH_EVERY);
                let lines = pe.take_unsent();
                if !lines.is_empty() {
                    (me.sink)(Event::Lines { path: pathe.clone(), lines });
                }
                if !lock(&pe.st).running {
                    let rest = pe.take_unsent();
                    if !rest.is_empty() {
                        (me.sink)(Event::Lines { path: pathe.clone(), lines: rest });
                    }
                    break;
                }
            }
        });

        let (pw, mw, pathw) = (proc.clone(), self.clone(), path.to_owned());
        thread::spawn(move || {
            let status = child.wait();
            let _ = t_out.join();
            let _ = t_err.join(); // toda la salida pendiente entra antes del mensaje final
            #[cfg(unix)]
            let signal = status.as_ref().ok().and_then(std::os::unix::process::ExitStatusExt::signal);
            #[cfg(not(unix))]
            let signal: Option<i32> = None;
            let code = status.as_ref().ok().and_then(|s| s.code());
            pw.push(
                Stream::Sys,
                &match (signal, code) {
                    (Some(sg), _) => format!("[proceso terminado por la señal {sg}]"),
                    (None, Some(c)) => format!("[proceso terminado con código {c}]"),
                    _ => "[proceso terminado]".into(),
                },
            );
            {
                let mut st = lock(&pw.st);
                st.running = false;
                st.code = code;
                st.signal = signal;
            }
            let _ = emitter.join();
            mw.emit_state(&pathw, &pw);
        });
        Ok(())
    }

    /// Detiene el proceso y sus hijos: señal de terminar y, si no cede en unos segundos, de matar.
    pub fn stop(&self, path: &str) -> Result<()> {
        let Some(p) = self.get(path) else { return Ok(()) };
        let Some(pid) = p.pid else { return Ok(()) };
        {
            let mut st = lock(&p.st);
            if !st.running {
                return Ok(());
            }
            if !st.stopping {
                st.stopping = true;
                drop(st);
                p.push(Stream::Sys, "[deteniendo…]");
                self.emit_state(path, &p);
                signal_tree(pid, false);
                let pk = p.clone();
                thread::spawn(move || {
                    thread::sleep(KILL_GRACE);
                    if lock(&pk.st).running {
                        signal_tree(pid, true);
                    }
                });
            }
        }
        let start = Instant::now();
        while start.elapsed() < KILL_GRACE + Duration::from_secs(3) {
            if !lock(&p.st).running {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(40));
        }
        Err(Error::Invalid("El proceso no se pudo detener.".into()))
    }

    pub fn restart(self: &Arc<Self>, path: &str, command: &str) -> Result<()> {
        self.stop(path)?;
        self.start(path, command)
    }

    /// Cierra todos los procesos al salir de la app.
    pub fn stop_all(&self) {
        let running: Vec<(u32, Arc<Proc>)> = lock(&self.procs).values().filter_map(|p| p.pid.filter(|_| lock(&p.st).running).map(|pid| (pid, p.clone()))).collect();
        for (pid, _) in &running {
            signal_tree(*pid, false);
        }
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(2) && running.iter().any(|(_, p)| lock(&p.st).running) {
            thread::sleep(Duration::from_millis(40));
        }
        for (pid, p) in &running {
            if lock(&p.st).running {
                signal_tree(*pid, true);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detecta_direcciones_locales() {
        let cases = [
            ("  ➜  Local:   http://localhost:5173/", Some("http://localhost:5173")),
            ("Server listening on 0.0.0.0:8080.", Some("http://localhost:8080")),
            ("ready - started server on 127.0.0.1:3000, url: http://127.0.0.1:3000", Some("http://127.0.0.1:3000")),
            ("\x1b[32mlocalhost:4000/app\x1b[0m", Some("http://localhost:4000/app")),
            ("https://example.com:443 no es local", None),
            ("nada que ver", None),
        ];
        for (line, want) in cases {
            assert_eq!(local_url_in(line).as_deref(), want, "{line}");
        }
    }
}
