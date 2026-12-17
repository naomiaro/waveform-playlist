// Core's workers (#683) leave a bundle that does not use them. The peaks
// worker's script is a string of about 6 kB inside core: a page that imports
// another name of core, or only `startSourceWorker` (as the transport does),
// must not carry it. esbuild bundles core's entry with tree-shaking, minified
// as for production, and the script's text is looked for in the result.
import { describe, it, expect } from 'vitest';
import { build } from 'esbuild';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const coreEntry = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'core',
  'src',
  'index.ts'
);

/** A name only the peaks worker's script holds. */
const WORKER_SCRIPT = 'calculateWaveformDataLength';
/** Text only `startSourceWorker` and `workerErrorText` hold. */
const SOURCE_WORKER = 'createObjectURL';

async function bundle(names: string[]): Promise<string> {
  const result = await build({
    stdin: {
      contents:
        'import { ' +
        names.join(', ') +
        ' } from ' +
        JSON.stringify(coreEntry) +
        ';\nglobalThis.used = [' +
        names.join(', ') +
        '];\n',
      resolveDir: dirname(coreEntry),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    minify: true,
    treeShaking: true,
    logLevel: 'silent',
  });
  return result.outputFiles[0].text;
}

describe("core's workers are left out of a bundle that does not use them (#683)", () => {
  it('a name of core without workers carries no worker', async () => {
    const code = await bundle(['clipTimeUnits', 'createTrack']);
    expect(code).not.toContain(WORKER_SCRIPT);
    expect(code).not.toContain(SOURCE_WORKER);
  });

  it('startSourceWorker alone (the transport) does not carry the peaks script', async () => {
    const code = await bundle(['startSourceWorker', 'workerErrorText']);
    expect(code).toContain(SOURCE_WORKER);
    expect(code).not.toContain(WORKER_SCRIPT);
  });

  it('createWaveformDataWorker carries it (the test can see the script)', async () => {
    const code = await bundle(['createWaveformDataWorker']);
    expect(code).toContain(WORKER_SCRIPT);
  });
});
