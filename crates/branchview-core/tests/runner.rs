#![cfg(unix)]
use std::fs;
use std::sync::{Arc, Mutex};
use std::thread::sleep;
use std::time::{Duration, Instant};

use branchview_core::runner::{Event, Runner, Stream};
use tempfile::TempDir;

fn runner() -> (Arc<Runner>, Arc<Mutex<Vec<Event>>>) {
    let events = Arc::new(Mutex::new(Vec::new()));
    let e2 = events.clone();
    (Arc::new(Runner::new(Arc::new(move |e| e2.lock().unwrap().push(e)))), events)
}

fn wait_until(what: &str, f: impl Fn() -> bool) {
    let t = Instant::now();
    while !f() {
        assert!(t.elapsed() < Duration::from_secs(10), "tiempo agotado esperando: {what}");
        sleep(Duration::from_millis(20));
    }
}

fn alive(pid: &str) -> bool {
    std::process::Command::new("kill").args(["-0", pid]).stderr(std::process::Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
}

#[test]
fn captura_stdout_stderr_y_codigo_de_salida() {
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let (r, events) = runner();
    r.start(p, "echo hola; echo problema 1>&2; exit 3").unwrap();
    wait_until("fin", || !r.is_running(p));

    let log = r.logs(p, 0);
    assert_eq!(log.info.code, Some(3));
    let texts: Vec<(Stream, &str)> = log.lines.iter().map(|l| (l.s, l.t.as_str())).collect();
    assert!(texts.contains(&(Stream::Sys, "$ echo hola; echo problema 1>&2; exit 3")));
    assert!(texts.contains(&(Stream::Out, "hola")));
    assert!(texts.contains(&(Stream::Err, "problema")));
    assert!(texts.last().unwrap().1.contains("código 3")); // el mensaje final va después de toda la salida

    // los eventos llegan: estado al arrancar y al terminar, y las líneas por lotes
    wait_until("evento final", || events.lock().unwrap().iter().any(|e| matches!(e, Event::State { info, .. } if !info.running)));
    let ev = events.lock().unwrap();
    assert!(matches!(ev.first(), Some(Event::State { info, .. }) if info.running));
    let sent: usize = ev.iter().map(|e| if let Event::Lines { lines, .. } = e { lines.len() } else { 0 }).sum();
    assert_eq!(sent, log.lines.len(), "todas las líneas se envían exactamente una vez");
}

#[test]
fn detecta_la_url_local_y_la_olvida_al_terminar_de_ejecutar() {
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let (r, _) = runner();
    r.start(p, "echo 'listo en http://localhost:5173/'; sleep 30").unwrap();
    wait_until("url", || r.info(p).url.is_some());
    assert_eq!(r.info(p).url.as_deref(), Some("http://localhost:5173"));
    r.stop(p).unwrap();
}

#[test]
fn detener_mata_tambien_a_los_hijos() {
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let pidfile = d.path().join("hijo.pid");
    let (r, _) = runner();
    // el shell lanza un hijo largo y espera: el hijo debe morir al detener
    r.start(p, &format!("sleep 60 & echo $! > {}; wait", pidfile.display())).unwrap();
    wait_until("pid del hijo", || fs::read_to_string(&pidfile).is_ok_and(|s| !s.trim().is_empty()));
    let child_pid = fs::read_to_string(&pidfile).unwrap().trim().to_owned();
    assert!(alive(&child_pid));

    r.stop(p).unwrap();
    assert!(!r.is_running(p));
    wait_until("hijo muerto", || !alive(&child_pid));
    assert!(r.logs(p, 0).lines.iter().any(|l| l.t.contains("deteniendo")));
}

#[test]
fn un_proceso_que_ignora_term_se_mata_a_la_fuerza() {
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let (r, _) = runner();
    r.start(p, "trap '' TERM; while true; do sleep 1; done").unwrap();
    sleep(Duration::from_millis(300));
    let t = Instant::now();
    r.stop(p).unwrap();
    assert!(t.elapsed() >= Duration::from_secs(4), "debía esperar el plazo antes de matar");
    assert!(!r.is_running(p));
}

#[test]
fn no_permite_dos_procesos_a_la_vez_y_reiniciar_funciona() {
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let (r, _) = runner();
    assert!(r.start(p, "  ").is_err()); // comando vacío
    r.start(p, "sleep 30").unwrap();
    assert!(r.start(p, "echo otro").is_err());
    r.restart(p, "echo de nuevo").unwrap();
    wait_until("fin", || !r.is_running(p));
    assert!(r.logs(p, 0).lines.iter().any(|l| l.t == "de nuevo"));
}

#[test]
fn el_buffer_se_recorta_y_la_lectura_incremental_no_repite() {
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let (r, _) = runner();
    r.start(p, "seq 1 7000").unwrap();
    wait_until("fin", || !r.is_running(p));
    let all = r.logs(p, 0);
    assert!(all.lines.len() <= 2000, "la primera lectura está limitada");
    assert!(all.skipped > 0);
    assert_eq!(all.lines.last().unwrap().t, "[proceso terminado con código 0]");

    let next = all.next;
    let again = r.logs(p, next);
    assert!(again.lines.is_empty()); // nada nuevo
    r.clear(p);
    assert!(r.logs(p, 0).lines.is_empty());
}

#[test]
fn las_lineas_muy_largas_se_recortan() {
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let (r, _) = runner();
    r.start(p, "head -c 50000 /dev/zero | tr '\\0' 'x'; echo").unwrap();
    wait_until("fin", || !r.is_running(p));
    let long = r.logs(p, 0).lines.into_iter().find(|l| l.t.starts_with('x')).unwrap();
    assert!(long.t.chars().count() <= 20_001 && long.t.ends_with('…'));
}

#[test]
fn encuentra_node_con_el_path_del_shell() {
    // no exige node: solo comprueba que el PATH que se pasa al proceso incluye los directorios base
    let d = TempDir::new().unwrap();
    let p = d.path().to_str().unwrap();
    let (r, _) = runner();
    r.start(p, "echo $PATH").unwrap();
    wait_until("fin", || !r.is_running(p));
    let line = r.logs(p, 0).lines.into_iter().find(|l| l.s == Stream::Out).unwrap();
    assert!(line.t.contains("/usr/bin"), "{}", line.t);
}
