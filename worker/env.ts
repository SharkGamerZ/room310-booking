/** Minimal structural types for the Cloudflare bindings used by the Worker. */

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<{
    results: T[];
    success: boolean;
    meta: unknown;
  }>;
  run(): Promise<{ success: boolean; meta: unknown }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

export interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Bindings {
  DB: D1Database;
  ASSETS: Fetcher;
  OFFICE_CODE?: string;
  ADMIN_CODE?: string;
  /** The switch of the office presence feature: only "on" turns it on (wrangler.jsonc, docs/presence.md). */
  PRESENCE_ENABLED?: string;
  /** Worker secret of the office presence feature (docs/presence.md). Without it the presence endpoints answer 503. */
  PRESENCE_SECRET?: string;
}

export type Env = { Bindings: Bindings };
