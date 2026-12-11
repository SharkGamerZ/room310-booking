/**
 * The build stamp the page was built with. vite.config.ts replaces __BUILD_SHA__ and __BUILD_TIME__
 * at build time. Outside a vite build (some tests, tools) they are not defined, hence the typeof guards.
 */
declare const __BUILD_SHA__: string;
declare const __BUILD_TIME__: string;

export const BUILD_SHA: string = typeof __BUILD_SHA__ === 'string' ? __BUILD_SHA__ : 'dev';
export const BUILD_TIME: string = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '';

/** "ab12cd3" for a commit, "ab12cd3-dirty" when built from a dirty tree, "dev" outside a build. */
export function shortSha(sha: string): string {
  const match = /^([0-9a-f]{7,40})(-dirty)?$/.exec(sha);
  return match ? `${match[1].slice(0, 7)}${match[2] ?? ''}` : sha;
}

/**
 * Link to the commit on GitHub. The repository address is not decided yet (open point 7 of the character
 * customization spec): while it is empty the stamp is plain text. Set it to e.g. "https://github.com/<owner>/<repo>".
 */
export const REPO_URL = '';

export function commitUrl(sha: string, repoUrl: string = REPO_URL): string | null {
  const match = /^([0-9a-f]{7,40})(-dirty)?$/.exec(sha);
  if (!repoUrl || !match) return null;
  return `${repoUrl.replace(/\/+$/, '')}/commit/${match[1]}`;
}
