// Tipos espejo de `crates/branchview-core/src/domain.rs` (serde en camelCase / kebab-case).
export interface RepoEntry { path: string; name: string }

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed' | 'typechange' | 'conflicted' | 'untracked';
export interface FileChange { path: string; kind: ChangeKind }

export interface RepoStatus {
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  staged: FileChange[];
  unstaged: FileChange[];
  untracked: FileChange[];
  conflicts: FileChange[];
  /** Operación a medias: merge, rebase, cherry-pick, revert… */
  state: string | null;
}

export type RefKind = 'local' | 'remote' | 'tag';
export interface RefLabel { name: string; kind: RefKind; isHead: boolean }
export interface Seg { lane: number; color: number }

export interface GraphRow {
  id: string;
  short: string;
  summary: string;
  author: string;
  email: string;
  time: number;
  parents: string[];
  refs: RefLabel[];
  col: number;
  color: number;
  up: Seg[];
  down: Seg[];
  pass: Seg[];
}
export interface Graph { rows: GraphRow[]; lanes: number; truncated: boolean }

export type LineKind = 'context' | 'add' | 'del';
export interface DiffLine { kind: LineKind; oldNo: number | null; newNo: number | null; text: string }
export interface Hunk { header: string; lines: DiffLine[] }
export interface FileDiff {
  path: string;
  oldPath: string | null;
  kind: ChangeKind;
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: Hunk[];
  truncated: boolean;
}
export interface CommitDetail {
  id: string;
  summary: string;
  body: string;
  author: string;
  email: string;
  time: number;
  parents: string[];
  files: FileDiff[];
}
export type DiffSide = 'staged' | 'unstaged' | 'untracked';

export interface BranchInfo {
  name: string;
  remote: boolean;
  isHead: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  time: number;
  summary: string;
  hasLocal: boolean;
}

export interface StashEntry { index: number; message: string; time: number }

export type ErrorCode = 'not-a-repo' | 'io' | 'git' | 'cli' | 'invalid';
export interface ApiError { code: ErrorCode; message: string }

export interface RunInfo {
  running: boolean;
  stopping: boolean;
  pid: number | null;
  /** Milisegundos Unix. */
  startedAt: number | null;
  code: number | null;
  signal: number | null;
  runCommand: string | null;
  url: string | null;
}
export interface RunLine { id: number; s: 'out' | 'err' | 'sys'; t: string }
export interface RunLog { info: RunInfo; lines: RunLine[]; skipped: number; next: number }
export type RunEvent =
  | { kind: 'lines'; path: string; lines: RunLine[] }
  | { kind: 'state'; path: string; info: RunInfo };

export interface EnvFile { file: string; ignored: boolean }
export interface EnvContent { file: string; content: string; ignored: boolean }
