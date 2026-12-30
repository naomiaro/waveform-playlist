export interface EntryEngineRule {
  dynamic: string[];
  types: string[];
}
export const ENGINES: string[];
export const REACT_RULES: Record<string, EntryEngineRule>;
export function entryEngineProblems(
  distDir: string,
  rules: Record<string, EntryEngineRule>
): string[];
export const CONTEXTS_MARKER: string;
export function sharedModuleProblems(distDir: string, marker: string): string[];
export function commonJsSyntaxProblems(distDir: string): string[];
