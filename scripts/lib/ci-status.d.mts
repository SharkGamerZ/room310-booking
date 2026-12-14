export const REQUIRED_CHECKS: string[];
export interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  started_at?: string | null;
}
export function ciProblems(runs: CheckRun[], required?: string[]): string[];
export function onMain(compareStatus: string): boolean;
