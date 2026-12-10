export function headingIds(page: string): string[];
export function docsLinks(srcDir: string): { paths: string[]; problems: string[] };
export function docsUrlWithoutDefine(file: string): (path: string) => string;
