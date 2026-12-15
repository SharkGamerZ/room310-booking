export const SCHEMA_VERSION: number;
export const HASH_EXCLUDE: Set<string>;

export interface GitInfo {
  sha: string;
  commitTime: string;
  dirty: boolean;
  branch: string;
}

export interface VersionFile {
  sha: string;
  builtAt: string;
  assetsHash: string;
  partsHash: string | null;
  charactersHash: string | null;
  schemaVersion: number;
}

export interface RepoState {
  clean: boolean;
  branch: string;
  head: string;
  originMain: string | null;
}

export function sha256Hex(data: string | Uint8Array): string;
export function hashEntries(entries: [string, string][]): string;
export function listFileHashes(dir: string, exclude?: Set<string>): [string, string][];
export function assetsHashOf(distDir: string): string;
export function partsHashOf(distDir: string): string | null;
export function charactersHashOf(distDir: string): string | null;
export function gitInfo(cwd: string, env?: Record<string, string | undefined>): GitInfo;
export function stampSha(info: GitInfo): string;
export function buildVersion(info: GitInfo, distDir: string): VersionFile;
export function workerVars(version: VersionFile): Record<string, string>;
export function deployProblems(state: RepoState): string[];
export function ciDeployProblems(state: { clean: boolean; head: string }, expectedSha: string | null | undefined): string[];
export function compareVersions(
  api: Record<string, unknown> | null,
  file: Record<string, unknown> | null,
  expectedSha: string | null
): string[];
