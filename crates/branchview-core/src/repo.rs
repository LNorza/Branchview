//! Lectura de un repositorio con libgit2: estado, grafo, diffs y detalle de commit.
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;

use git2::{BranchType, Delta, Diff, DiffOptions, ErrorCode, Oid, Repository, Sort, Status, StatusOptions};

use crate::domain::*;
use crate::error::{Error, Result};
use crate::lanes::LaneLayout;

/// Líneas máximas por archivo en un diff; más allá se recorta.
const MAX_DIFF_LINES: usize = 3000;

pub fn open(path: &Path) -> Result<Repository> {
    Repository::open(path).map_err(|e| match e.code() {
        ErrorCode::NotFound => Error::NotARepo,
        _ => Error::from(e),
    })
}

fn short(id: Oid) -> String {
    id.to_string()[..7].to_string()
}

pub fn status(path: &Path) -> Result<RepoStatus> {
    let repo = open(path)?;
    let mut st = RepoStatus::default();

    if let Ok(head) = repo.head() {
        st.head = head.target().map(short);
        if head.is_branch() {
            st.branch = head.shorthand().ok().map(str::to_owned);
            if let Ok(name) = head.shorthand()
                && let Ok(b) = repo.find_branch(name, BranchType::Local)
                && let Ok(up) = b.upstream()
            {
                st.upstream = up.name().ok().map(str::to_owned);
                if let (Some(l), Some(u)) = (head.target(), up.get().target())
                    && let Ok((a, b)) = repo.graph_ahead_behind(l, u)
                {
                    st.ahead = a;
                    st.behind = b;
                }
            }
        }
    }
    // Repo sin commits: la rama existe aunque HEAD no apunte a nada todavía.
    if st.branch.is_none() && repo.head_detached().ok() != Some(true) {
        st.branch = repo.find_reference("HEAD").ok().and_then(|r| r.symbolic_target().ok().flatten().map(|s| s.trim_start_matches("refs/heads/").to_owned()));
    }

    st.state = match repo.state() {
        git2::RepositoryState::Clean => None,
        git2::RepositoryState::Merge => Some("merge"),
        git2::RepositoryState::Rebase | git2::RepositoryState::RebaseInteractive | git2::RepositoryState::RebaseMerge => Some("rebase"),
        git2::RepositoryState::CherryPick | git2::RepositoryState::CherryPickSequence => Some("cherry-pick"),
        git2::RepositoryState::Revert | git2::RepositoryState::RevertSequence => Some("revert"),
        _ => Some("otro"),
    }
    .map(str::to_owned);

    let mut o = StatusOptions::new();
    o.include_untracked(true).recurse_untracked_dirs(true).renames_head_to_index(true).renames_index_to_workdir(true);
    let statuses = repo.statuses(Some(&mut o))?;
    for e in statuses.iter() {
        let Ok(p) = e.path() else { continue };
        let f = e.status();
        let mk = |kind| FileChange { path: p.to_owned(), kind };
        if f.contains(Status::CONFLICTED) {
            st.conflicts.push(mk(ChangeKind::Conflicted));
            continue;
        }
        if f.contains(Status::WT_NEW) {
            st.untracked.push(mk(ChangeKind::Untracked));
        }
        if let Some(k) = index_kind(f) {
            st.staged.push(mk(k));
        }
        if let Some(k) = worktree_kind(f) {
            st.unstaged.push(mk(k));
        }
    }
    Ok(st)
}

fn index_kind(f: Status) -> Option<ChangeKind> {
    if f.contains(Status::INDEX_NEW) {
        Some(ChangeKind::Added)
    } else if f.contains(Status::INDEX_MODIFIED) {
        Some(ChangeKind::Modified)
    } else if f.contains(Status::INDEX_DELETED) {
        Some(ChangeKind::Deleted)
    } else if f.contains(Status::INDEX_RENAMED) {
        Some(ChangeKind::Renamed)
    } else if f.contains(Status::INDEX_TYPECHANGE) {
        Some(ChangeKind::Typechange)
    } else {
        None
    }
}

fn worktree_kind(f: Status) -> Option<ChangeKind> {
    if f.contains(Status::WT_MODIFIED) {
        Some(ChangeKind::Modified)
    } else if f.contains(Status::WT_DELETED) {
        Some(ChangeKind::Deleted)
    } else if f.contains(Status::WT_RENAMED) {
        Some(ChangeKind::Renamed)
    } else if f.contains(Status::WT_TYPECHANGE) {
        Some(ChangeKind::Typechange)
    } else {
        None
    }
}

/// Huella barata de las referencias: cambia cuando se mueve cualquier rama, etiqueta o HEAD.
pub fn fingerprint(path: &Path) -> Result<String> {
    let repo = open(path)?;
    let mut acc = String::new();
    for r in repo.references()?.flatten() {
        if let (Ok(n), Some(t)) = (r.name(), r.target()) {
            acc.push_str(n);
            acc.push_str(&t.to_string());
        }
    }
    if let Ok(h) = repo.find_reference("HEAD") {
        acc.push_str(h.symbolic_target().ok().flatten().unwrap_or(""));
    }
    Ok(acc)
}

fn ref_labels(repo: &Repository) -> Result<HashMap<Oid, Vec<RefLabel>>> {
    let head = repo.head().ok();
    let head_name = head.as_ref().filter(|h| h.is_branch()).and_then(|h| h.name().ok().map(str::to_owned));
    let detached = repo.head_detached().unwrap_or(false);
    let head_oid = head.as_ref().and_then(|h| h.target());
    let mut map: HashMap<Oid, Vec<RefLabel>> = HashMap::new();
    for r in repo.references()?.flatten() {
        let (Ok(name), Ok(full)) = (r.shorthand(), r.name()) else { continue };
        let kind = if full.starts_with("refs/heads/") {
            RefKind::Local
        } else if full.starts_with("refs/remotes/") {
            if full.ends_with("/HEAD") {
                continue;
            }
            RefKind::Remote
        } else if full.starts_with("refs/tags/") {
            RefKind::Tag
        } else {
            continue;
        };
        // Las etiquetas anotadas apuntan a un objeto tag: se pelan hasta el commit.
        let Ok(commit) = r.peel_to_commit() else { continue };
        let is_head = kind == RefKind::Local && head_name.as_deref() == Some(full);
        map.entry(commit.id()).or_default().push(RefLabel { name: name.to_owned(), kind, is_head });
    }
    if detached && let Some(o) = head_oid {
        map.entry(o).or_default().push(RefLabel { name: "HEAD".into(), kind: RefKind::Local, is_head: true });
    }
    for v in map.values_mut() {
        // HEAD primero, luego locales, remotas y etiquetas.
        v.sort_by_key(|l| (!l.is_head, l.kind as u8, l.name.clone()));
    }
    Ok(map)
}

/// Grafo de los `limit` commits más recientes de todas las ramas.
pub fn graph(path: &Path, limit: usize) -> Result<Graph> {
    let repo = open(path)?;
    let labels = ref_labels(&repo)?;
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    let mut any = false;
    for r in repo.references()?.flatten() {
        let Ok(n) = r.name() else { continue };
        let wanted = n.starts_with("refs/heads/") || n.starts_with("refs/remotes/") || n.starts_with("refs/tags/");
        if wanted && let Ok(c) = r.peel_to_commit() {
            walk.push(c.id())?;
            any = true;
        }
    }
    if repo.head_detached().unwrap_or(false)
        && let Ok(h) = repo.head()
        && let Some(t) = h.target()
    {
        walk.push(t)?;
        any = true;
    }
    if !any {
        return Ok(Graph { rows: vec![], lanes: 0, truncated: false });
    }

    let mut layout = LaneLayout::<Oid>::new();
    let mut rows = Vec::new();
    let mut lanes = 1u16;
    let mut truncated = false;
    for oid in walk {
        if rows.len() >= limit {
            truncated = true;
            break;
        }
        let c = repo.find_commit(oid?)?;
        let parents: Vec<Oid> = c.parent_ids().collect();
        let lr = layout.push(&c.id(), &parents);
        lanes = lanes.max(layout.width()).max(lr.col + 1);
        let a = c.author();
        rows.push(GraphRow {
            id: c.id().to_string(),
            short: short(c.id()),
            summary: c.summary().ok().flatten().unwrap_or("").to_owned(),
            author: a.name().unwrap_or("").to_owned(),
            email: a.email().unwrap_or("").to_owned(),
            time: c.time().seconds(),
            parents: parents.iter().map(Oid::to_string).collect(),
            refs: labels.get(&c.id()).cloned().unwrap_or_default(),
            col: lr.col,
            color: lr.color,
            up: lr.up,
            down: lr.down,
            pass: lr.pass,
        });
    }
    Ok(Graph { rows, lanes, truncated })
}

fn kind_of(d: Delta) -> ChangeKind {
    match d {
        Delta::Added => ChangeKind::Added,
        Delta::Deleted => ChangeKind::Deleted,
        Delta::Renamed | Delta::Copied => ChangeKind::Renamed,
        Delta::Typechange => ChangeKind::Typechange,
        Delta::Conflicted => ChangeKind::Conflicted,
        Delta::Untracked => ChangeKind::Untracked,
        _ => ChangeKind::Modified,
    }
}

/// Recorre un `Diff` y arma los archivos con sus bloques y líneas.
fn collect(diff: &Diff) -> Result<Vec<FileDiff>> {
    let mut files: Vec<FileDiff> = Vec::new();
    let mut line_count: Vec<usize> = Vec::new();
    for i in 0..diff.deltas().len() {
        let d = diff.get_delta(i).ok_or_else(|| Error::Git("delta ausente".into()))?;
        let new = d.new_file().path().map(|p| p.to_string_lossy().into_owned());
        let old = d.old_file().path().map(|p| p.to_string_lossy().into_owned());
        files.push(FileDiff {
            path: new.clone().or_else(|| old.clone()).unwrap_or_default(),
            old_path: if d.status() == Delta::Renamed { old } else { None },
            kind: kind_of(d.status()),
            binary: d.flags().is_binary(),
            additions: 0,
            deletions: 0,
            hunks: vec![],
            truncated: false,
        });
        line_count.push(0);
    }

    // Los tres callbacks comparten el estado: `foreach` entrega los deltas en orden.
    struct Acc {
        files: Vec<FileDiff>,
        lines: Vec<usize>,
        cur: usize,
        seen: usize,
    }
    let acc = RefCell::new(Acc { files, lines: line_count, cur: 0, seen: 0 });
    diff.foreach(
        &mut |_, _| {
            let mut a = acc.borrow_mut();
            a.cur = a.seen;
            a.seen += 1;
            true
        },
        None,
        Some(&mut |_, h| {
            let mut a = acc.borrow_mut();
            let cur = a.cur;
            a.files[cur].hunks.push(Hunk { header: String::from_utf8_lossy(h.header()).trim_end().to_owned(), lines: vec![] });
            true
        }),
        Some(&mut |_, _, l| {
            let kind = match l.origin() {
                '+' => LineKind::Add,
                '-' => LineKind::Del,
                ' ' => LineKind::Context,
                _ => return true, // cabeceras y marcas de «sin salto de línea»
            };
            let mut a = acc.borrow_mut();
            let cur = a.cur;
            if a.lines[cur] >= MAX_DIFF_LINES {
                a.files[cur].truncated = true;
                return true;
            }
            a.lines[cur] += 1;
            let f = &mut a.files[cur];
            match kind {
                LineKind::Add => f.additions += 1,
                LineKind::Del => f.deletions += 1,
                LineKind::Context => {}
            }
            let text = String::from_utf8_lossy(l.content()).trim_end_matches(['\n', '\r']).to_owned();
            if let Some(h) = f.hunks.last_mut() {
                h.lines.push(DiffLine { kind, old_no: l.old_lineno(), new_no: l.new_lineno(), text });
            }
            true
        }),
    )?;
    let files = acc.into_inner().files;
    Ok(files)
}

/// Diff de un archivo del árbol de trabajo (preparado, sin preparar o sin seguimiento).
pub fn file_diff(path: &Path, file: &str, side: DiffSide) -> Result<FileDiff> {
    let repo = open(path)?;
    let mut o = DiffOptions::new();
    o.pathspec(file)?;
    o.context_lines(3);
    let diff = match side {
        DiffSide::Staged => {
            let tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
            repo.diff_tree_to_index(tree.as_ref(), None, Some(&mut o))?
        }
        DiffSide::Unstaged => repo.diff_index_to_workdir(None, Some(&mut o))?,
        DiffSide::Untracked => {
            o.include_untracked(true).show_untracked_content(true).recurse_untracked_dirs(true);
            repo.diff_index_to_workdir(None, Some(&mut o))?
        }
    };
    let mut files = collect(&diff)?;
    Ok(files.pop().unwrap_or(FileDiff {
        path: file.to_owned(),
        old_path: None,
        kind: ChangeKind::Modified,
        binary: false,
        additions: 0,
        deletions: 0,
        hunks: vec![],
        truncated: false,
    }))
}

/// Metadatos de un commit y los archivos que cambió respecto a su primer padre.
pub fn commit_detail(path: &Path, id: &str) -> Result<CommitDetail> {
    let repo = open(path)?;
    let c = repo.find_commit(Oid::from_str(id).map_err(|_| Error::Git(format!("id de commit inválido: {id}")))?)?;
    let tree = c.tree()?;
    let parent_tree = c.parent(0).ok().and_then(|p| p.tree().ok());
    let mut diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), None)?;
    diff.find_similar(None)?;
    let a = c.author();
    Ok(CommitDetail {
        id: c.id().to_string(),
        summary: c.summary().ok().flatten().unwrap_or("").to_owned(),
        body: c.body().ok().flatten().unwrap_or("").trim().to_owned(),
        author: a.name().unwrap_or("").to_owned(),
        email: a.email().unwrap_or("").to_owned(),
        time: c.time().seconds(),
        parents: c.parent_ids().map(|p| p.to_string()).collect(),
        files: collect(&diff)?,
    })
}

/// Ramas locales y remotas, la actual primero y luego por actividad reciente.
pub fn branches(path: &Path) -> Result<Vec<BranchInfo>> {
    let repo = open(path)?;
    let mut out = Vec::new();
    let mut locals: Vec<String> = Vec::new();
    for b in repo.branches(Some(BranchType::Local))?.flatten() {
        if let Ok(name) = b.0.name() {
            locals.push(name.to_owned());
        }
    }
    for kind in [BranchType::Local, BranchType::Remote] {
        for (b, _) in repo.branches(Some(kind))?.flatten() {
            let Ok(name) = b.name() else { continue };
            if name.ends_with("/HEAD") {
                continue;
            }
            let Ok(commit) = b.get().peel_to_commit() else { continue };
            let (mut upstream, mut ahead, mut behind) = (None, 0, 0);
            if kind == BranchType::Local
                && let Ok(up) = b.upstream()
            {
                upstream = up.name().ok().map(str::to_owned);
                if let Some(u) = up.get().target()
                    && let Ok((a, bh)) = repo.graph_ahead_behind(commit.id(), u)
                {
                    ahead = a;
                    behind = bh;
                }
            }
            let remote = kind == BranchType::Remote;
            out.push(BranchInfo {
                name: name.to_owned(),
                remote,
                is_head: !remote && b.is_head(),
                upstream,
                ahead,
                behind,
                time: commit.time().seconds(),
                summary: commit.summary().ok().flatten().unwrap_or("").to_owned(),
                has_local: remote && name.split_once('/').is_some_and(|(_, short)| locals.iter().any(|l| l == short)),
            });
        }
    }
    out.sort_by_key(|b| (b.remote, !b.is_head, -b.time));
    Ok(out)
}
