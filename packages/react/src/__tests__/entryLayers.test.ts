// What each entry of the package may reach in its own source (#670). The
// entries were five packages, and an app that imports one of them still loads
// only what that package held: the providers load no annotation, recording or
// spectrogram code, `/ui` is a kit that stands alone, and `/recording` needs no
// provider. A bundler follows every import an entry reaches, so one import in
// the wrong direction puts a folder in every app's bundle.
import { describe, it, expect } from 'vitest';
import { build } from 'esbuild';
import { join, dirname, relative, sep } from 'node:path';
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
