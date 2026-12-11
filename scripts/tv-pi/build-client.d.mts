export interface ClientFile {
  sha256: string;
  size: number;
}
export interface ClientManifest {
  schema: 1;
  version: string;
  files: Record<string, ClientFile>;
  install: Record<string, ClientFile>;
}
export const INSTALL_FILES: string[];
export const CODE_PATH: RegExp;
export function codeVersion(files: Record<string, { sha256: string }>): string;
export function collectClient(root?: string): { contents: Map<string, Buffer>; manifest: ClientManifest };
export function shaList(manifest: ClientManifest, manifestJson: Buffer): string;
export function buildClient(options: { root?: string; outDir: string }): ClientManifest;
