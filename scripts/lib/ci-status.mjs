/**
 * Helpers for the deploy workflow's first job (docs/DEPLOY.md): is this commit allowed to go live?
 * Plain Node, no dependencies.
 */

/**
 * The CI jobs that must be green on a commit before it is deployed. These are the job names in
 * .github/workflows/ci.yml and the three required checks of the branch protection on main
 * (tests/workflows.test.ts fails when this list and ci.yml drift apart).
 */
export const REQUIRED_CHECKS = ['Checks', 'Character pixel diff', 'Display program (tv-pi)'];

/**
 * Problems with the CI result of a commit. `runs` is the check_runs list of the GitHub API
 * (name, status, conclusion, started_at). A job that ran twice (a re-run) counts by its latest run.
 */
export function ciProblems(runs, required = REQUIRED_CHECKS) {
  const problems = [];
  for (const name of required) {
    const same = runs
      .filter((run) => run && run.name === name)
      .sort((a, b) => String(a.started_at ?? '').localeCompare(String(b.started_at ?? '')));
    const latest = same[same.length - 1];
    if (!latest) problems.push(`The CI job "${name}" has not run on this commit.`);
    else if (latest.status !== 'completed') problems.push(`The CI job "${name}" is still ${latest.status}.`);
    else if (latest.conclusion !== 'success') problems.push(`The CI job "${name}" ended with "${latest.conclusion}".`);
  }
  return problems;
}

/**
 * Whether a commit may be deployed, from the GitHub compare API status of `<sha>...main`
 * ("identical" or "ahead" mean main is at, or ahead of, the commit, so the commit is in main's history).
 */
export function onMain(compareStatus) {
  return compareStatus === 'identical' || compareStatus === 'ahead';
}
