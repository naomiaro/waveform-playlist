export interface ParsedVersion {
  core: [number, number, number];
  pre: string[];
}
export interface RangeSet {
  floor: ParsedVersion;
  ceiling: ParsedVersion;
}
export function parseVersion(version: string): ParsedVersion | null;
export function formatVersion(version: ParsedVersion): string;
export function rangeProblem(range: string, peerVersion: string): string | null;
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number;
export function readRange(range: string): RangeSet[] | null;
export function satisfies(version: string, range: string): boolean | undefined;
export function caretCeiling(version: ParsedVersion): ParsedVersion;
export function isBreakingBoundary(version: ParsedVersion): boolean;
export interface ManifestEntry {
  name: string;
  manifest: { name: string; version: string; [field: string]: unknown };
}
export function stableRangeProblems(
  packages: readonly ManifestEntry[],
  readBefore: (name: string) => ManifestEntry['manifest'] | null
): string[];
