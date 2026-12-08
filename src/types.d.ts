// Tipos compartidos entre servidor y cliente (solo tipos: no generan código).

export interface FileChange { file: string; status: string; orig?: string }

export interface RepoStatus {
  branch: string | null;
  oid: string | null;
  upstream: string | null;
  hasUpstream: boolean;
  ahead: number;
  behind: number;
  staged: FileChange[];
  unstaged: FileChange[];
  untracked: FileChange[];
  conflicts: FileChange[];
  /** Hay un merge sin terminar (conflictos o a la espera del commit). */
  merging: boolean;
  mergeMessage: string | null;
  /** Hay un rebase sin terminar (conflictos o a la espera de continuar). */
  rebasing: boolean;
  /** Última vez que se consultó el remoto (fecha de FETCH_HEAD, ms) o null si nunca. */
  fetchedAt: number | null;
  /** Cambia cuando cambia algo del estado (archivos, rama, commits): sirve para refrescar solo si hace falta. */
  fingerprint: string;
}

export interface RepoSummary {
  path: string;
  name: string;
  branch: string | null;
  upstream: string | null;
  hasUpstream: boolean;
  ahead: number;
  behind: number;
  changes: number;
  conflicts: number;
  version: string;
  /** Hay un proceso ejecutándose desde la pestaña Run. */
  running?: boolean;
  /** Dirección local del proceso en ejecución, si la imprimió. */
  url?: string | null;
  /** Comando de ejecución guardado para este repo ('' si no hay). */
  command?: string;
}
export interface RepoError { path: string; name: string; error: string }
export type RepoEntry = RepoSummary | RepoError;

export type CommitState = 'synced' | 'unpushed' | 'unpulled';
export interface Ref { type: 'branch' | 'head' | 'tag' | 'remote'; name: string; current?: boolean }
export interface Commit {
  hash: string;
  parents: string[];
  author: string;
  time: number;
  refs: Ref[];
  subject: string;
  state: CommitState;
}
export interface Edge { t: 'pass' | 'in' | 'out'; from: number; to: number; color: number }
export interface GraphRow extends Commit { col: number; color: number; edges: Edge[] }
export interface GraphData {
  rows: GraphRow[];
  maxCols: number;
  hasMore: boolean;
  remotes: string[];
  counts: { unpushed: number; unpulled: number };
}

export type DiffKind = 'staged' | 'unstaged' | 'untracked';
export interface DiffResult { diff: string; truncated: boolean }

export interface ScanResult { path: string; name: string; added: boolean }

export interface CommitFile { file: string; status: string; orig?: string }
export interface CommitDetail {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  time: number;
  message: string;
  /** Archivos frente al primer padre (en merges, lo que trae la rama fusionada). */
  files: CommitFile[];
  filesTruncated: boolean;
}

export interface Branch {
  /** Nombre corto: `main` (local) u `origin/main` (remota). */
  name: string;
  kind: 'local' | 'remote';
  current: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  /** El upstream configurado ya no existe en el remoto. */
  gone: boolean;
  hash: string;
  subject: string;
  time: number;
}

export interface Stash { hash: string; message: string; time: number }

export interface MergeResult { ok: true; conflicts: boolean; message: string }

export interface RebaseResult { ok: true; conflicts: boolean; message: string }

export interface SearchHit { hash: string; author: string; time: number; subject: string; refs: Ref[] }

export interface UpdateInfo { enabled: boolean; available: boolean; current: string; latest?: string; url?: string }
export interface Settings { checkUpdates: boolean }

export interface EnvFile { file: string; /** git lo ignora (no se subirá por accidente). */ ignored: boolean }
export interface EnvContent { file: string; content: string; ignored: boolean }

export interface RunLine { id: number; s: 'out' | 'err' | 'sys'; t: string }
export interface RunInfo {
  running: boolean;
  stopping: boolean;
  pid: number | null;
  startedAt: number | null;
  /** Código de salida del último proceso (null si sigue vivo, nunca corrió o murió por señal). */
  code: number | null;
  signal: string | null;
  /** Comando con el que se lanzó el último proceso. */
  runCommand: string | null;
  /** Dirección local que imprimió el proceso en ejecución (p. ej. http://localhost:3000), o null. */
  url: string | null;
  /** Comando guardado para este repo. */
  command: string;
  suggested: string | null;
}
export interface RunLog extends RunInfo {
  lines: RunLine[];
  /** Líneas anteriores que no se enviaron por ser demasiadas de golpe. */
  skipped: number;
  next: number;
}
