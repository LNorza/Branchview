// Aviso de versión nueva: consulta la última release publicada en GitHub. No descarga ni instala nada.

export interface UpdateResult { available: boolean; current: string; latest?: string; url?: string }

/** Lo mínimo que usamos de `fetch`, para poder probarlo sin red. */
export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) =>
  Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** "v1.2.3" o "1.2.3" (se ignora el sufijo de prerelease) → [1, 2, 3]. */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest), b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
}

/** "git+https://github.com/dueño/repo.git" o "git@github.com:dueño/repo.git" → "dueño/repo". */
export function repoFromUrl(url: string): string | null {
  const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Nunca lanza: sin conexión o con una respuesta rara simplemente no hay aviso. */
export async function checkForUpdate(current: string, repo: string, fetchFn: FetchLike = fetch as unknown as FetchLike): Promise<UpdateResult> {
  const none: UpdateResult = { available: false, current };
  try {
    const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { 'User-Agent': 'branchview-update-check', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return none;
    const data = (await res.json()) as { tag_name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown };
    if (data.draft === true || data.prerelease === true) return none;
    const tag = typeof data.tag_name === 'string' ? data.tag_name : '';
    const url = typeof data.html_url === 'string' ? data.html_url : '';
    // Solo se ofrecen enlaces a github.com (se abrirán en el navegador del usuario).
    if (!isNewer(tag, current) || !url.startsWith('https://github.com/')) return none;
    return { available: true, current, latest: tag.replace(/^v/, ''), url };
  } catch {
    return none;
  }
}
