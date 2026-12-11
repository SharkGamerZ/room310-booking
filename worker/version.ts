/**
 * GET /api/version: what is live. The values are Worker vars that scripts/deploy.mjs sets with
 * `wrangler deploy --var` from dist/version.json, so they cannot disagree with the static files
 * unless someone deploys by hand. scripts/verify-live.mjs compares the two.
 */

export interface VersionVars {
  GIT_SHA?: string;
  BUILT_AT?: string;
  SCHEMA_VERSION?: string;
  PARTS_HASH?: string;
  CHARACTERS_HASH?: string;
}

export interface VersionBody {
  sha: string;
  shortSha: string;
  builtAt: string | null;
  schemaVersion: number | null;
  partsHash: string | null;
  charactersHash: string | null;
}

export function versionBody(vars: VersionVars): VersionBody {
  const sha = vars.GIT_SHA && vars.GIT_SHA.length > 0 ? vars.GIT_SHA : 'dev';
  const schema = vars.SCHEMA_VERSION ? Number.parseInt(vars.SCHEMA_VERSION, 10) : Number.NaN;
  return {
    sha,
    shortSha: sha.slice(0, 7),
    builtAt: vars.BUILT_AT || null,
    schemaVersion: Number.isFinite(schema) ? schema : null,
    partsHash: vars.PARTS_HASH || null,
    charactersHash: vars.CHARACTERS_HASH || null
  };
}
