import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { ApiError, CommitDetail, DiffSide, FileDiff, Graph, RepoEntry, RepoStatus, StashEntry, BranchInfo, RunInfo, RunLog, RunEvent, EnvFile, EnvContent } from './types';

/** Mensaje legible de cualquier error de la IPC (los del núcleo llegan como `{ code, message }`). */
export function errorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as ApiError).message);
  return typeof e === 'string' ? e : 'Error desconocido';
}

/** Código del error de la IPC, si lo trae. */
export const errorCode = (e: unknown): ApiError['code'] | null =>
  e && typeof e === 'object' && 'code' in e ? ((e as ApiError).code) : null;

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
  stage: (path: string, files: string[]) => invoke<void>('stage', { path, files }),
  unstage: (path: string, files: string[]) => invoke<void>('unstage', { path, files }),
  discard: (path: string, files: string[]) => invoke<void>('discard', { path, files }),
  deleteUntracked: (path: string, files: string[]) => invoke<void>('delete_untracked', { path, files }),
  commit: (path: string, message: string, amend = false) => invoke<string>('commit', { path, message, amend }),
  undoCommit: (path: string, expected: string) => invoke<void>('undo_commit', { path, expected }),
  fetch: (path: string) => invoke<void>('fetch', { path }),
  pull: (path: string, rebase: boolean) => invoke<void>('pull', { path, rebase }),
  push: (path: string) => invoke<void>('push', { path }),
  stashList: (path: string) => invoke<StashEntry[]>('stash_list', { path }),
  stashSave: (path: string, message: string, includeUntracked: boolean) => invoke<void>('stash_save', { path, message, includeUntracked }),
  stashApply: (path: string, index: number, pop: boolean) => invoke<void>('stash_apply', { path, index, pop }),
  stashDrop: (path: string, index: number) => invoke<void>('stash_drop', { path, index }),
  merge: (path: string, branch: string) => invoke<void>('merge', { path, branch }),
  mergeAbort: (path: string) => invoke<void>('merge_abort', { path }),
  tagCreate: (path: string, name: string, target?: string) => invoke<void>('tag_create', { path, name, target: target ?? null }),
  tagDelete: (path: string, name: string) => invoke<void>('tag_delete', { path, name }),
  branches: (path: string) => invoke<BranchInfo[]>('branches', { path }),
  switchBranch: (path: string, name: string, o: { remote?: boolean; detach?: boolean; autoStash?: boolean } = {}) =>
    invoke<void>('switch_branch', { path, name, remote: !!o.remote, detach: !!o.detach, autoStash: !!o.autoStash }),
  createBranch: (path: string, name: string, from: string | null, switchTo: boolean) => invoke<void>('create_branch', { path, name, from, switchTo }),
  deleteBranch: (path: string, name: string, force: boolean) => invoke<void>('delete_branch', { path, name, force }),
  renameBranch: (path: string, old: string, name: string) => invoke<void>('rename_branch', { path, old, new: name }),
  runAllInfo: () => invoke<[string, RunInfo][]>('run_all_info'),
  runLogs: (path: string, since: number) => invoke<RunLog>('run_logs', { path, since }),
  runSuggest: (path: string) => invoke<string | null>('run_suggest', { path }),
  runStart: (path: string, command: string) => invoke<void>('run_start', { path, command }),
  runStop: (path: string) => invoke<void>('run_stop', { path }),
  runRestart: (path: string, command: string) => invoke<void>('run_restart', { path, command }),
  runClear: (path: string) => invoke<void>('run_clear', { path }),
  runCommands: () => invoke<Record<string, string>>('run_commands'),
  runSaveCommand: (path: string, command: string) => invoke<Record<string, string>>('run_save_command', { path, command }),
  onRunEvent: (cb: (e: RunEvent) => void) => listen<RunEvent>('run-event', (e) => cb(e.payload)),
  envList: (path: string) => invoke<EnvFile[]>('env_list', { path }),
  envRead: (path: string, file: string) => invoke<EnvContent>('env_read', { path, file }),
  envWrite: (path: string, file: string, content: string) => invoke<EnvContent>('env_write', { path, file, content }),
  /** Abre una dirección local en el navegador; solo http(s) (el permiso de Tauri lo limita a localhost). */
  openLocal: (url: string) => (/^https?:\/\//.test(url) ? openUrl(url) : Promise.reject(new Error('Dirección no permitida'))),
  watch: (path: string | null) => invoke<void>('watch_repo', { path }),
  /** Abre el selector de carpetas del sistema. */
  pickFolder: async (): Promise<string | null> => {
    const r = await open({ directory: true, multiple: false });
    return typeof r === 'string' ? r : null;
  },
  onRepoChanged: (cb: (path: string) => void) => listen<string>('repo-changed', (e) => cb(e.payload)),
};
