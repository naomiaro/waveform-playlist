export interface Manifest {
  name: string;
  version: string;
  private?: boolean;
  [field: string]: unknown;
}
export interface PublicPackage {
  name: string;
  dir: string;
  manifest: Manifest;
}
export const repoRoot: string;
export function isZerover(name: string): boolean;
export function readPublicPackages(): PublicPackage[];
export function readManifestAt(ref: string, dir: string): Manifest | null;
export function inDependencyOrder(packages: readonly PublicPackage[]): PublicPackage[];
export function isPrerelease(version: unknown): boolean;
export function fetchPackument(name: string): Promise<Record<string, unknown> | null>;
export function isOnRegistry(name: string): Promise<boolean>;
