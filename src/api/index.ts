import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import type { ApiError, CommitDetail, DiffSide, FileDiff, Graph, RepoEntry, RepoStatus } from './types';

/** Mensaje legible de cualquier error de la IPC (los del núcleo llegan como `{ code, message }`). */
export function errorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as ApiError).message);
  return typeof e === 'string' ? e : 'Error desconocido';
}

/** Única puerta a la IPC: el resto de la app no llama a `invoke` directamente. */
export const api = {
  listRepos: () => invoke<RepoEntry[]>('list_repos'),
  addRepo: (path: string) => invoke<RepoEntry[]>('add_repo', { path }),
  addFolder: (path: string) => invoke<RepoEntry[]>('add_folder', { path }),
  removeRepo: (path: string) => invoke<RepoEntry[]>('remove_repo', { path }),
  status: (path: string) => invoke<RepoStatus>('repo_status', { path }),
  graph: (path: string, limit: number) => invoke<Graph>('repo_graph', { path, limit }),
  commitDetail: (path: string, id: string) => invoke<CommitDetail>('commit_detail', { path, id }),
  fileDiff: (path: string, file: string, side: DiffSide) => invoke<FileDiff>('file_diff', { path, file, side }),
  watch: (path: string | null) => invoke<void>('watch_repo', { path }),
  /** Abre el selector de carpetas del sistema. */
  pickFolder: async (): Promise<string | null> => {
    const r = await open({ directory: true, multiple: false });
    return typeof r === 'string' ? r : null;
  },
  onRepoChanged: (cb: (path: string) => void) => listen<string>('repo-changed', (e) => cb(e.payload)),
};
