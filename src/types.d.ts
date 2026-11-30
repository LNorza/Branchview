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
