use std::fs;
use std::path::Path;
use std::process::Command;

use branchview_core::error::{Error, ErrorCode};
use branchview_core::{actions, repo};
use tempfile::TempDir;

fn git(dir: &Path, args: &[&str]) {
    let o = Command::new("git").args(args).current_dir(dir).env("LC_ALL", "C").output().unwrap();
    assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr));
}

fn init(dir: &Path) {
    git(dir, &["init", "-q", "-b", "main"]);
    for (k, v) in [("user.name", "Ana"), ("user.email", "ana@x.dev"), ("commit.gpgsign", "false")] {
        git(dir, &["config", k, v]);
    }
}

fn write(dir: &Path, f: &str, c: &str) {
    fs::write(dir.join(f), c).unwrap();
}

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| x.to_string()).collect()
}

fn repo_con_commit() -> TempDir {
    let d = TempDir::new().unwrap();
    init(d.path());
    write(d.path(), "a.txt", "uno\n");
    git(d.path(), &["add", "."]);
    git(d.path(), &["commit", "-q", "-m", "inicial"]);
    d
}

#[test]
fn preparar_y_quitar_de_lo_preparado() {
    let d = repo_con_commit();
    write(d.path(), "a.txt", "dos\n");
    write(d.path(), "b.txt", "nuevo\n");

    actions::stage(d.path(), &s(&["a.txt"])).unwrap();
    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.staged.len(), 1);
    assert_eq!(st.untracked.len(), 1);

    actions::stage(d.path(), &[]).unwrap(); // todo
    assert_eq!(repo::status(d.path()).unwrap().staged.len(), 2);

    actions::unstage(d.path(), &s(&["b.txt"])).unwrap();
    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.staged.len(), 1);
    assert_eq!(st.untracked[0].path, "b.txt");

    actions::unstage(d.path(), &[]).unwrap();
    assert!(repo::status(d.path()).unwrap().staged.is_empty());
}

#[test]
fn preparar_funciona_en_repo_sin_commits() {
    let d = TempDir::new().unwrap();
    init(d.path());
    write(d.path(), "a.txt", "x");
    actions::stage(d.path(), &[]).unwrap();
    assert_eq!(repo::status(d.path()).unwrap().staged.len(), 1);
    actions::unstage(d.path(), &s(&["a.txt"])).unwrap();
    assert!(repo::status(d.path()).unwrap().staged.is_empty());
}

#[test]
fn commit_valida_mensaje_y_devuelve_el_id() {
    let d = repo_con_commit();
    write(d.path(), "a.txt", "dos\n");
    actions::stage(d.path(), &[]).unwrap();
    let e = actions::commit(d.path(), "   ", false).unwrap_err();
    assert_eq!(e.code(), ErrorCode::Invalid);

    let id = actions::commit(d.path(), "segundo", false).unwrap();
    assert_eq!(id.len(), 40);
    let g = repo::graph(d.path(), 10).unwrap();
    assert_eq!(g.rows[0].summary, "segundo");
    assert!(repo::status(d.path()).unwrap().staged.is_empty());
}

#[test]
fn commit_sin_nada_preparado_falla_con_texto_de_git() {
    let d = repo_con_commit();
    let e = actions::commit(d.path(), "vacío", false).unwrap_err();
    assert!(matches!(e, Error::Cli(ref m) if m.contains("nothing to commit") || m.contains("no changes added")), "{e}");
}

#[test]
fn deshacer_commit_conserva_los_cambios_y_comprueba_el_head() {
    let d = repo_con_commit();
    write(d.path(), "a.txt", "dos\n");
    actions::stage(d.path(), &[]).unwrap();
    let id = actions::commit(d.path(), "segundo", false).unwrap();

    assert!(actions::undo_commit(d.path(), "0000000000000000000000000000000000000000").is_err());
    actions::undo_commit(d.path(), &id).unwrap();
    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.staged.len(), 1); // el cambio sigue preparado
    assert_eq!(repo::graph(d.path(), 10).unwrap().rows.len(), 1);

    // el primer commit no se puede deshacer
    let first = repo::graph(d.path(), 1).unwrap().rows[0].id.clone();
    assert!(actions::undo_commit(d.path(), &first).is_err());
}

#[test]
fn descartar_y_borrar_sin_seguimiento() {
    let d = repo_con_commit();
    write(d.path(), "a.txt", "cambiado\n");
    write(d.path(), "nuevo.txt", "x");
    actions::discard(d.path(), &s(&["a.txt"])).unwrap();
    assert_eq!(fs::read_to_string(d.path().join("a.txt")).unwrap(), "uno\n");
    actions::delete_untracked(d.path(), &s(&["nuevo.txt"])).unwrap();
    assert!(!d.path().join("nuevo.txt").exists());
    assert!(actions::discard(d.path(), &[]).is_err());
}

#[test]
fn stash_guardar_listar_aplicar_y_borrar() {
    let d = repo_con_commit();
    write(d.path(), "a.txt", "wip\n");
    write(d.path(), "u.txt", "sin seguimiento\n");

    actions::stash_save(d.path(), "trabajo a medias", true).unwrap();
    assert!(repo::status(d.path()).unwrap().unstaged.is_empty());
    assert!(!d.path().join("u.txt").exists()); // -u también guardó el archivo nuevo

    let list = actions::stash_list(d.path()).unwrap();
    assert_eq!(list.len(), 1);
    assert!(list[0].message.contains("trabajo a medias"));

    actions::stash_apply(d.path(), 0, false).unwrap(); // apply conserva
    assert_eq!(actions::stash_list(d.path()).unwrap().len(), 1);
    actions::stash_drop(d.path(), 0).unwrap();
    assert!(actions::stash_list(d.path()).unwrap().is_empty());
}

#[test]
fn merge_fusiona_y_los_conflictos_dejan_el_repo_en_estado_merge() {
    let d = repo_con_commit();
    git(d.path(), &["checkout", "-q", "-b", "otra"]);
    write(d.path(), "a.txt", "desde otra\n");
    git(d.path(), &["commit", "-qam", "en otra"]);
    git(d.path(), &["checkout", "-q", "main"]);
    write(d.path(), "b.txt", "main\n");
    git(d.path(), &["add", "."]);
    git(d.path(), &["commit", "-qm", "en main"]);

    actions::merge(d.path(), "otra").unwrap(); // sin conflicto
    assert!(repo::graph(d.path(), 10).unwrap().rows[0].parents.len() == 2);

    // conflicto real
    git(d.path(), &["checkout", "-q", "-b", "x", "HEAD~1"]);
    write(d.path(), "a.txt", "versión x\n");
    git(d.path(), &["commit", "-qam", "x"]);
    git(d.path(), &["checkout", "-q", "main"]);
    write(d.path(), "a.txt", "versión main\n");
    git(d.path(), &["commit", "-qam", "m"]);
    let e = actions::merge(d.path(), "x").unwrap_err();
    assert!(matches!(e, Error::Cli(ref m) if m.contains("CONFLICT")), "{e}");
    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.state.as_deref(), Some("merge"));
    assert_eq!(st.conflicts.len(), 1);

    actions::merge_abort(d.path()).unwrap();
    assert!(repo::status(d.path()).unwrap().state.is_none());
}

#[test]
fn los_nombres_peligrosos_se_rechazan() {
    let d = repo_con_commit();
    for bad in ["", "  ", "--delete", "con espacio"] {
        assert!(actions::merge(d.path(), bad).is_err(), "{bad:?}");
        assert!(actions::tag_create(d.path(), bad, None).is_err(), "{bad:?}");
    }
    actions::tag_create(d.path(), "v1", None).unwrap();
    actions::tag_delete(d.path(), "v1").unwrap();
}

#[test]
fn push_publica_la_rama_y_pull_trae_lo_nuevo() {
    let root = TempDir::new().unwrap();
    let bare = root.path().join("server.git");
    fs::create_dir(&bare).unwrap();
    git(&bare, &["init", "-q", "--bare", "-b", "main"]);

    let a = root.path().join("a");
    fs::create_dir(&a).unwrap();
    init(&a);
    git(&a, &["remote", "add", "origin", bare.to_str().unwrap()]);
    write(&a, "f.txt", "1\n");
    git(&a, &["add", "."]);
    git(&a, &["commit", "-qm", "uno"]);

    assert!(repo::status(&a).unwrap().upstream.is_none());
    actions::push(&a).unwrap(); // publica con -u
    let st = repo::status(&a).unwrap();
    assert_eq!(st.upstream.as_deref(), Some("origin/main"));
    assert_eq!((st.ahead, st.behind), (0, 0));

    let b = root.path().join("b");
    git(root.path(), &["clone", "-q", bare.to_str().unwrap(), "b"]);
    init(&b);
    write(&b, "f.txt", "2\n");
    git(&b, &["commit", "-qam", "dos"]);
    actions::push(&b).unwrap();

    actions::fetch(&a).unwrap();
    assert_eq!(repo::status(&a).unwrap().behind, 1);
    actions::pull(&a, false).unwrap();
    let st = repo::status(&a).unwrap();
    assert_eq!((st.ahead, st.behind), (0, 0));
    assert_eq!(fs::read_to_string(a.join("f.txt")).unwrap(), "2\n");
}

#[test]
fn push_sin_remoto_explica_el_problema() {
    let d = repo_con_commit();
    let e = actions::push(d.path()).unwrap_err();
    assert_eq!(e.code(), ErrorCode::Invalid);
}

#[test]
fn un_proceso_que_se_pasa_del_limite_se_cancela() {
    use std::time::Duration;
    let d = repo_con_commit();
    // un hook que duerme más que el límite
    let hook = d.path().join(".git/hooks/pre-commit");
    fs::write(&hook, "#!/bin/sh\nsleep 5\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        write(d.path(), "a.txt", "x\n");
        git(d.path(), &["add", "."]);
        let e = branchview_core::cli::run(d.path(), &["commit", "-m", "lento"], Duration::from_millis(500)).unwrap_err();
        assert!(matches!(e, Error::Cli(ref m) if m.contains("superó el límite")), "{e}");
    }
}

fn dos_ramas() -> TempDir {
    let d = repo_con_commit();
    git(d.path(), &["branch", "otra"]);
    d
}

#[test]
fn lista_de_ramas_marca_la_actual_y_las_remotas() {
    let root = TempDir::new().unwrap();
    let bare = root.path().join("s.git");
    fs::create_dir(&bare).unwrap();
    git(&bare, &["init", "-q", "--bare", "-b", "main"]);
    let a = root.path().join("a");
    fs::create_dir(&a).unwrap();
    init(&a);
    git(&a, &["remote", "add", "origin", bare.to_str().unwrap()]);
    write(&a, "f", "1");
    git(&a, &["add", "."]);
    git(&a, &["commit", "-qm", "uno"]);
    git(&a, &["push", "-q", "-u", "origin", "main"]);
    git(&a, &["branch", "solo-local"]);
    git(&a, &["push", "-q", "origin", "main:remota"]);
    git(&a, &["fetch", "-q"]);

    let bs = repo::branches(&a).unwrap();
    assert!(bs[0].is_head && bs[0].name == "main" && !bs[0].remote);
    assert_eq!(bs[0].upstream.as_deref(), Some("origin/main"));
    assert!(bs.iter().any(|b| b.name == "solo-local" && !b.remote));
    let r = bs.iter().find(|b| b.name == "origin/remota").unwrap();
    assert!(r.remote && !r.has_local);
    assert!(bs.iter().find(|b| b.name == "origin/main").unwrap().has_local);
    assert!(!bs.iter().any(|b| b.name.ends_with("/HEAD")));

    // cambiar a una remota crea la local que la sigue
    actions::switch(&a, &actions::Switch { name: "origin/remota", remote: true, detach: false, auto_stash: false }).unwrap();
    let st = repo::status(&a).unwrap();
    assert_eq!(st.branch.as_deref(), Some("remota"));
    assert_eq!(st.upstream.as_deref(), Some("origin/remota"));
}

#[test]
fn cambiar_de_rama_lleva_los_cambios_si_no_chocan() {
    let d = dos_ramas();
    write(d.path(), "nuevo.txt", "wip\n");
    actions::switch(d.path(), &actions::Switch { name: "otra", remote: false, detach: false, auto_stash: false }).unwrap();
    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.branch.as_deref(), Some("otra"));
    assert_eq!(st.untracked.len(), 1); // el archivo viajó con nosotros
}

#[test]
fn auto_stash_guarda_cambios_y_deja_el_arbol_limpio() {
    let d = dos_ramas();
    write(d.path(), "a.txt", "wip\n");
    write(d.path(), "nuevo.txt", "x\n");
    actions::switch(d.path(), &actions::Switch { name: "otra", remote: false, detach: false, auto_stash: true }).unwrap();
    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.branch.as_deref(), Some("otra"));
    assert!(st.unstaged.is_empty() && st.untracked.is_empty());
    let list = actions::stash_list(d.path()).unwrap();
    assert_eq!(list.len(), 1);
    assert!(list[0].message.contains(&format!("{}main", actions::AUTO_STASH)));
}

#[test]
fn si_el_cambio_falla_el_auto_stash_se_restaura() {
    let d = dos_ramas();
    write(d.path(), "a.txt", "wip\n");
    let e = actions::switch(d.path(), &actions::Switch { name: "no-existe", remote: false, detach: false, auto_stash: true }).unwrap_err();
    assert!(matches!(e, Error::Cli(_)));
    assert!(actions::stash_list(d.path()).unwrap().is_empty());
    assert_eq!(repo::status(d.path()).unwrap().unstaged.len(), 1); // el cambio sigue en su sitio
}

#[test]
fn sin_cambios_el_auto_stash_no_crea_nada() {
    let d = dos_ramas();
    actions::switch(d.path(), &actions::Switch { name: "otra", remote: false, detach: false, auto_stash: true }).unwrap();
    assert!(actions::stash_list(d.path()).unwrap().is_empty());
}

#[test]
fn crear_cambiar_renombrar_y_borrar_ramas() {
    let d = repo_con_commit();
    actions::create_branch(d.path(), "feat", None, true).unwrap();
    assert_eq!(repo::status(d.path()).unwrap().branch.as_deref(), Some("feat"));
    actions::create_branch(d.path(), "aparte", Some("main"), false).unwrap();
    actions::rename_branch(d.path(), "aparte", "otra").unwrap();
    assert!(repo::branches(d.path()).unwrap().iter().any(|b| b.name == "otra"));

    // una rama con commits propios exige force
    write(d.path(), "z.txt", "z");
    git(d.path(), &["add", "."]);
    git(d.path(), &["commit", "-qm", "solo en feat"]);
    git(d.path(), &["switch", "-q", "main"]);
    assert!(actions::delete_branch(d.path(), "feat", false).is_err());
    actions::delete_branch(d.path(), "feat", true).unwrap();
    actions::delete_branch(d.path(), "otra", false).unwrap();
    assert_eq!(repo::branches(d.path()).unwrap().len(), 1);
    assert!(actions::create_branch(d.path(), "--mala", None, false).is_err());
}

#[test]
fn ir_a_un_commit_deja_head_desacoplado() {
    let d = repo_con_commit();
    let id = repo::graph(d.path(), 1).unwrap().rows[0].id.clone();
    actions::switch(d.path(), &actions::Switch { name: &id, remote: false, detach: true, auto_stash: false }).unwrap();
    assert!(repo::status(d.path()).unwrap().branch.is_none());
}

#[test]
fn comandos_de_ejecucion_se_guardan_por_repo_y_vacio_borra() {
    let d = TempDir::new().unwrap();
    let f = d.path().join("c/commands.json");
    assert!(branchview_core::store::load_commands(&f).is_empty());
    branchview_core::store::save_command(&f, "/r1", "  npm run dev ").unwrap();
    let m = branchview_core::store::save_command(&f, "/r2", "cargo run").unwrap();
    assert_eq!(m["/r1"], "npm run dev");
    let m = branchview_core::store::save_command(&f, "/r1", "").unwrap();
    assert!(!m.contains_key("/r1") && m.len() == 1);
}

#[test]
fn la_cache_del_grafo_se_reutiliza_hasta_que_se_mueve_una_referencia() {
    use branchview_core::cache::GraphCache;
    let d = repo_con_commit();
    let c = GraphCache::default();
    let g1 = c.get(d.path(), 100).unwrap();
    assert_eq!(c.hits(), 0);

    // cambios en archivos no tocan el grafo: se sirve de la caché
    write(d.path(), "a.txt", "otro\n");
    write(d.path(), "nuevo.txt", "x");
    let g2 = c.get(d.path(), 100).unwrap();
    assert_eq!(c.hits(), 1);
    assert_eq!(g1.rows.len(), g2.rows.len());

    // otro límite, otra consulta
    c.get(d.path(), 50).unwrap();
    assert_eq!(c.hits(), 1);

    // un commit nuevo invalida
    git(d.path(), &["add", "."]);
    git(d.path(), &["commit", "-qm", "segundo"]);
    let g3 = c.get(d.path(), 50).unwrap();
    assert_eq!(g3.rows.len(), 2);
    assert_eq!(c.hits(), 1);

    // una etiqueta nueva también (cambia lo que se dibuja)
    git(d.path(), &["tag", "v1"]);
    let g4 = c.get(d.path(), 50).unwrap();
    assert!(g4.rows[0].refs.iter().any(|l| l.name == "v1"));
}
