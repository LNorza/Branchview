use std::fs;
use std::path::Path;

use branchview_core::domain::*;
use branchview_core::{repo, store};
use git2::{Repository, Signature};
use tempfile::TempDir;

fn sig() -> Signature<'static> {
    Signature::new("Ana", "ana@x.dev", &git2::Time::new(1_700_000_000, 0)).unwrap()
}

fn commit_all(r: &Repository, msg: &str, parents: &[&git2::Commit]) -> git2::Oid {
    let mut idx = r.index().unwrap();
    idx.add_all(["*"], git2::IndexAddOption::DEFAULT, None).unwrap();
    idx.write().unwrap();
    let tree = r.find_tree(idx.write_tree().unwrap()).unwrap();
    r.commit(Some("HEAD"), &sig(), &sig(), msg, &tree, parents).unwrap()
}

fn write(dir: &Path, f: &str, c: &str) {
    fs::write(dir.join(f), c).unwrap();
}

fn init() -> (TempDir, Repository) {
    let d = TempDir::new().unwrap();
    let mut o = git2::RepositoryInitOptions::new();
    o.initial_head("main").unwrap();
    let r = Repository::init_opts(d.path(), &o).unwrap();
    (d, r)
}

#[test]
fn un_directorio_que_no_es_repo_da_error_tipado() {
    let d = TempDir::new().unwrap();
    let e = repo::status(d.path()).unwrap_err();
    assert_eq!(e.code(), branchview_core::error::ErrorCode::NotARepo);
}

#[test]
fn estado_separa_preparados_modificados_y_nuevos() {
    let (d, r) = init();
    write(d.path(), "a.txt", "uno\n");
    write(d.path(), "b.txt", "uno\n");
    commit_all(&r, "inicial", &[]);

    write(d.path(), "a.txt", "dos\n"); // modificado, sin preparar
    write(d.path(), "b.txt", "dos\n");
    let mut idx = r.index().unwrap();
    idx.add_path(Path::new("b.txt")).unwrap(); // modificado y preparado
    idx.write().unwrap();
    write(d.path(), "c.txt", "nuevo\n"); // sin seguimiento

    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.branch.as_deref(), Some("main"));
    assert_eq!(st.staged.len(), 1);
    assert_eq!(st.staged[0].path, "b.txt");
    assert_eq!(st.unstaged.len(), 1);
    assert_eq!(st.unstaged[0].path, "a.txt");
    assert_eq!(st.untracked.len(), 1);
    assert_eq!(st.untracked[0].kind, ChangeKind::Untracked);
}

#[test]
fn repo_sin_commits_no_falla() {
    let (d, _r) = init();
    write(d.path(), "a.txt", "x");
    let st = repo::status(d.path()).unwrap();
    assert_eq!(st.branch.as_deref(), Some("main"));
    assert_eq!(st.untracked.len(), 1);
    assert!(repo::graph(d.path(), 10).unwrap().rows.is_empty());
}

#[test]
fn grafo_con_rama_y_merge_pone_etiquetas_y_carriles() {
    let (d, r) = init();
    write(d.path(), "a.txt", "1\n");
    let base = commit_all(&r, "base", &[]);
    let base_c = r.find_commit(base).unwrap();

    r.branch("feature", &base_c, false).unwrap();
    write(d.path(), "m.txt", "main\n");
    let m1 = commit_all(&r, "en main", &[&base_c]);

    // commit en feature sin mover HEAD
    let tree = r.find_commit(base).unwrap().tree().unwrap();
    let f1 = r.commit(Some("refs/heads/feature"), &sig(), &sig(), "en feature", &tree, &[&base_c]).unwrap();

    let m1c = r.find_commit(m1).unwrap();
    let f1c = r.find_commit(f1).unwrap();
    let merge = r.commit(Some("HEAD"), &sig(), &sig(), "merge feature", &m1c.tree().unwrap(), &[&m1c, &f1c]).unwrap();
    r.tag_lightweight("v1", &r.find_object(base, None).unwrap(), false).unwrap();

    let g = repo::graph(d.path(), 50).unwrap();
    assert_eq!(g.rows.len(), 4);
    assert!(!g.truncated);
    assert!(g.lanes >= 2);
    assert_eq!(g.rows[0].id, merge.to_string());
    assert_eq!(g.rows[0].parents.len(), 2);
    assert_eq!(g.rows[0].down.len(), 2);
    assert!(g.rows[0].refs.iter().any(|l| l.name == "main" && l.is_head));
    let last = g.rows.last().unwrap();
    assert!(last.refs.iter().any(|l| l.name == "v1" && l.kind == RefKind::Tag));
    let feat = g.rows.iter().find(|row| row.summary == "en feature").unwrap();
    assert_ne!(feat.col, g.rows[0].col); // la rama vive en su propio carril
    assert_eq!(feat.down[0].lane, last.col); // y converge en la base
    assert!(feat.refs.iter().any(|l| l.name == "feature" && !l.is_head));
}

#[test]
fn el_limite_recorta_y_lo_indica() {
    let (d, r) = init();
    let mut parents: Vec<git2::Commit> = vec![];
    for i in 0..5 {
        write(d.path(), "a.txt", &format!("{i}\n"));
        let refs: Vec<&git2::Commit> = parents.iter().collect();
        let id = commit_all(&r, &format!("c{i}"), &refs);
        parents = vec![r.find_commit(id).unwrap()];
    }
    let g = repo::graph(d.path(), 3).unwrap();
    assert_eq!(g.rows.len(), 3);
    assert!(g.truncated);
    assert_eq!(g.rows[0].summary, "c4");
}

#[test]
fn diff_de_archivo_y_detalle_de_commit() {
    let (d, r) = init();
    write(d.path(), "a.txt", "uno\ndos\ntres\n");
    commit_all(&r, "inicial", &[]);
    let head = r.head().unwrap().peel_to_commit().unwrap();
    write(d.path(), "a.txt", "uno\nDOS\ntres\n");

    let fd = repo::file_diff(d.path(), "a.txt", DiffSide::Unstaged).unwrap();
    assert_eq!((fd.additions, fd.deletions), (1, 1));
    assert_eq!(fd.hunks.len(), 1);
    let kinds: Vec<_> = fd.hunks[0].lines.iter().map(|l| l.kind).collect();
    assert!(kinds.contains(&LineKind::Add) && kinds.contains(&LineKind::Del));

    write(d.path(), "nuevo.txt", "hola\n");
    let un = repo::file_diff(d.path(), "nuevo.txt", DiffSide::Untracked).unwrap();
    assert_eq!(un.additions, 1);

    let id = commit_all(&r, "segundo", &[&head]);
    let det = repo::commit_detail(d.path(), &id.to_string()).unwrap();
    assert_eq!(det.summary, "segundo");
    assert_eq!(det.author, "Ana");
    assert_eq!(det.files.len(), 2);
    assert_eq!(det.parents.len(), 1);
}

#[test]
fn id_de_commit_invalido_es_error() {
    let (d, r) = init();
    write(d.path(), "a", "x");
    commit_all(&r, "x", &[]);
    assert!(repo::commit_detail(d.path(), "no-es-un-id").is_err());
}

#[test]
fn la_huella_cambia_al_mover_una_rama() {
    let (d, r) = init();
    write(d.path(), "a", "1");
    commit_all(&r, "1", &[]);
    let f1 = repo::fingerprint(d.path()).unwrap();
    let head = r.head().unwrap().peel_to_commit().unwrap();
    write(d.path(), "a", "2");
    commit_all(&r, "2", &[&head]);
    assert_ne!(f1, repo::fingerprint(d.path()).unwrap());
}

#[test]
fn la_lista_de_repos_se_guarda_sin_duplicados_y_se_descubre() {
    let root = TempDir::new().unwrap();
    for n in ["zeta", "alfa"] {
        let p = root.path().join(n);
        fs::create_dir(&p).unwrap();
        Repository::init(&p).unwrap();
    }
    fs::create_dir_all(root.path().join("node_modules/dep")).unwrap();
    Repository::init(root.path().join("node_modules/dep")).unwrap();

    let found = store::discover(root.path(), 2);
    assert_eq!(found.len(), 2);

    let cfg = root.path().join("cfg/repos.json");
    store::add(&cfg, &root.path().join("zeta")).unwrap();
    let list = store::add(&cfg, &root.path().join("alfa")).unwrap();
    let list2 = store::add(&cfg, &root.path().join("alfa")).unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list2.len(), 2);
    assert_eq!(list[0].name, "alfa"); // ordenada por nombre
    assert_eq!(store::remove(&cfg, &list[0].path).unwrap().len(), 1);
    assert_eq!(store::load(&cfg).len(), 1);
    assert!(store::add(&cfg, root.path()).is_err()); // no es un repo
}
