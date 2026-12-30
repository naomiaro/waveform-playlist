// The peaks worker (#683) is left out of a bundle that does not use it. Its
// script is a string of about 6 kB in @waveform-playlist/worklets; core holds
// only the start of a worker from script text (`startSourceWorker`, which the
// transport uses). esbuild bundles each package's entry with tree-shaking,
// minified as for production, and the script's text is looked for in the
// result. Core is bundled from its source; worklets from its source too, with
// core resolved through worklets' own dependency.
import { describe, it, expect } from 'vitest';
import { build } from 'esbuild';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const packages = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const coreEntry = join(packages, 'core', 'src', 'index.ts');
const workletsEntry = join(packages, 'worklets', 'src', 'index.ts');

/** A name only the peaks worker's script holds. */
const PEAKS_SCRIPT = 'calculateWaveformDataLength';
/** Text only core's `startSourceWorker` holds. */
const SOURCE_WORKER = 'createObjectURL';

async function bundle(entry: string, names: string[]): Promise<string> {
  const result = await build({
    stdin: {
      contents:
        'import { ' +
        names.join(', ') +
        ' } from ' +
        JSON.stringify(entry) +
        ';\nglobalThis.used = [' +
        names.join(', ') +
        '];\n',
      resolveDir: dirname(entry),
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

describe('the peaks worker is left out of a bundle that does not use it (#683)', () => {
  it('core: a name without workers carries no worker', async () => {
    const code = await bundle(coreEntry, ['clipTimeUnits', 'createTrack']);
    expect(code).not.toContain(PEAKS_SCRIPT);
    expect(code).not.toContain(SOURCE_WORKER);
  });

  it('core: startSourceWorker alone (the transport) carries no peaks script', async () => {
    const code = await bundle(coreEntry, ['startSourceWorker', 'workerErrorText']);
    expect(code).toContain(SOURCE_WORKER);
    expect(code).not.toContain(PEAKS_SCRIPT);
  });

  it('worklets: the metering and recording processors alone carry no peaks worker', async () => {
    const code = await bundle(workletsEntry, [
      'addMeterWorkletModule',
      'addRecordingWorkletModule',
      'meterProcessorUrl',
      'recordingProcessorUrl',
    ]);
    expect(code).toContain('meter-processor.worklet');
    expect(code).not.toContain(PEAKS_SCRIPT);
    expect(code).not.toContain(SOURCE_WORKER);
  });

  it('worklets: createWaveformDataWorker carries the script (the test can see it)', async () => {
    const code = await bundle(workletsEntry, ['createWaveformDataWorker']);
    expect(code).toContain(PEAKS_SCRIPT);
    expect(code).toContain(SOURCE_WORKER);
  });
});
