export const STABLE_DOCS_BASE: string;
export function docsBaseForChannel(channel: 'stable' | 'next'): string;
export function docsBaseFor(version: string): string;
export function docsBaseDefine(dir: string): { __DOCS_BASE__: string };
