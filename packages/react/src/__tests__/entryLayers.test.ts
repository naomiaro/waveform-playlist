// What each entry of the package may reach in its own source (#670). An app
// that imports an entry loads only that entry's layer: the providers load no
// annotation, recording or spectrogram code, `/ui` is a kit that stands alone,
// and `/recording` needs no provider. A bundler follows every import an entry
// reaches, so one import in the wrong direction puts a folder in every app's
// bundle. The bundle does not hold a type-only import, so the second block
// reads the specifiers of every source file: a type from the wrong layer puts
// that layer's declarations behind the entry's.
import { describe, it, expect } from 'vitest';
import { build } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The folders of `src` that are an entry of their own. */
const FOLDERS = ['ui', 'annotations', 'recording', 'spectrogram'] as const;
type Folder = (typeof FOLDERS)[number];

/**
 * Each entry with the entry folders it may reach, and whether it may reach the
 * rest of `src` (the providers, hooks and components of the main entries).
 */
const ENTRIES: Array<{ entry: string; folders: Folder[]; providers: boolean }> = [
  { entry: 'src/index.tsx', folders: ['ui'], providers: true },
  { entry: 'src/web-audio.ts', folders: ['ui'], providers: true },
  { entry: 'src/media-element.ts', folders: ['ui'], providers: true },
  { entry: 'src/tone-adapter.ts', folders: ['ui'], providers: true },
  { entry: 'src/tone.ts', folders: ['ui'], providers: true },
  { entry: 'src/ui/index.tsx', folders: ['ui'], providers: false },
  { entry: 'src/annotations/index.ts', folders: ['ui', 'annotations'], providers: true },
  { entry: 'src/recording/index.ts', folders: ['ui', 'recording'], providers: false },
  { entry: 'src/spectrogram/index.ts', folders: ['ui', 'spectrogram'], providers: true },
];

/** The files of `src` an entry reaches, as paths from `src` with `/`. */
async function reached(entry: string): Promise<string[]> {
  const result = await build({
    entryPoints: [join(pkgRoot, entry)],
    absWorkingDir: pkgRoot,
    bundle: true,
    write: false,
    outdir: 'out',
    format: 'esm',
    platform: 'browser',
    metafile: true,
    logLevel: 'silent',
    // Every dependency stays out: only the package's own source is followed.
    packages: 'external',
  });
  return Object.keys(result.metafile?.inputs ?? {}).map((input) =>
    relative(join(pkgRoot, 'src'), join(pkgRoot, input)).split(sep).join('/')
  );
}

const folderOf = (file: string): Folder | undefined =>
  FOLDERS.find((folder) => file.startsWith(`${folder}/`));

describe('what each entry reaches in the package (#670)', () => {
  it.each(ENTRIES)('$entry reaches only its own layers', async ({ entry, folders, providers }) => {
    const files = await reached(entry);
    // The scan must have followed the imports, or an empty result means nothing.
    expect(files.length).toBeGreaterThan(1);
    expect(files.every((file) => !file.startsWith('..'))).toBe(true);
    const outside = files.filter((file) => {
      const folder = folderOf(file);
      return folder === undefined ? !providers : !folders.includes(folder);
    });
    expect(outside).toEqual([]);
  });

  it('the scan sees the layers an entry does reach', async () => {
    const annotations = await reached('src/annotations/index.ts');
    expect(annotations.some((file) => folderOf(file) === 'ui')).toBe(true);
    expect(annotations.some((file) => folderOf(file) === undefined)).toBe(true);
    const providers = await reached('src/web-audio.ts');
    expect(providers).toContain('WebAudioProvider.tsx');
    expect(providers.some((file) => folderOf(file) === 'ui')).toBe(true);
  });
});

/** The source files of the package (no tests, stories or declarations), as paths from `src`. */
function sourceFiles(dir = join(pkgRoot, 'src')): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['__tests__', 'stories'].includes(entry.name) ? [] : sourceFiles(path);
    }
    if (!/\.tsx?$/.test(entry.name) || /\.(test|d)\.tsx?$/.test(entry.name)) return [];
    return [relative(join(pkgRoot, 'src'), path).split(sep).join('/')];
  });
}

/** The relative specifiers a file names: `from '…'`, `import '…'` and `import('…')`, types included. */
const RELATIVE_SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]*|\.{1,2})['"]/g;

/** What a file may name, by the layer it is in: the same table as ENTRIES, per folder. */
const MAY_NAME: Record<Folder | 'providers', { folders: Folder[]; providers: boolean }> = {
  providers: { folders: ['ui'], providers: true },
  ui: { folders: ['ui'], providers: false },
  annotations: { folders: ['ui', 'annotations'], providers: true },
  recording: { folders: ['ui', 'recording'], providers: false },
  spectrogram: { folders: ['ui', 'spectrogram'], providers: true },
};

/** `file -> specifier` for every relative specifier that leaves the file's layers. */
function specifiersOutsideTheLayer(files: Array<{ file: string; text: string }>): string[] {
  return files.flatMap(({ file, text }) => {
    const allowed = MAY_NAME[folderOf(file) ?? 'providers'];
    return [...text.matchAll(RELATIVE_SPECIFIER)]
      .map((match) => match[1])
      .filter((specifier) => {
        const target = relative(
          join(pkgRoot, 'src'),
          resolve(join(pkgRoot, 'src', dirname(file)), specifier)
        )
          .split(sep)
          .join('/');
        const folder = folderOf(`${target}/`);
        return folder === undefined ? !allowed.providers : !allowed.folders.includes(folder);
      })
      .map((specifier) => `${file} -> ${specifier}`);
  });
}

describe('what each source file names, type imports included (#670)', () => {
  const files = sourceFiles().map((file) => ({
    file,
    text: readFileSync(join(pkgRoot, 'src', file), 'utf8'),
  }));

  it('reads the source of every layer', () => {
    for (const layer of [...FOLDERS, undefined]) {
      expect(files.filter(({ file }) => folderOf(file) === layer).length).toBeGreaterThan(5);
    }
  });

  it('no file names a file outside its layers', () => {
    expect(specifiersOutsideTheLayer(files)).toEqual([]);
  });

  it('finds a type import in the wrong direction', () => {
    expect(
      specifiersOutsideTheLayer([
        { file: 'ui/index.tsx', text: "import type { A } from '../annotations/index';" },
        { file: 'recording/hooks/useX.ts', text: "export type { B } from '../../contexts/x';" },
        { file: 'hooks/useY.ts', text: "const m = import('../spectrogram');" },
        { file: 'ui/components/Clip.tsx', text: "import { C } from '../wfpl-theme';" },
      ])
    ).toEqual([
      'ui/index.tsx -> ../annotations/index',
      'recording/hooks/useX.ts -> ../../contexts/x',
      'hooks/useY.ts -> ../spectrogram',
    ]);
  });
});
