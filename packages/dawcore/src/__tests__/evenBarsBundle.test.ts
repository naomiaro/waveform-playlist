// The code of even bars is in the bundle of a page that asks for them, and in no other:
// only core's `beatsAxis.ts` and `tempoSteps.ts` hold it, and nothing else imports those.
// Core comes from its `dist`, as a page gets it.
import { describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..');

async function bundled(contents: string): Promise<string> {
  const result = await build({
    stdin: { contents, resolveDir: src, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
    plugins: [
      {
        name: 'only-core-is-bundled',
        setup: ({ onResolve }) =>
          onResolve({ filter: /^[^./]/ }, ({ path }) =>
            path === '@waveform-playlist/core' ? undefined : { path, external: true }
          ),
      },
    ],
  });
  return result.outputFiles[0].text;
}

describe('the code of even bars', () => {
  const ENTRY = "export * from './index';";

  it('is not in the bundle of a page that draws even time', async () => {
    const code = await bundled(ENTRY);
    expect(code).toContain('timeAxis');
    expect(code).not.toMatch(/TempoSteps|beatsAxis = /);
  });

  it('is in the one of a page that imports it', async () => {
    const code = await bundled(ENTRY + " import './beats-axis';");
    expect(code).toMatch(/TempoSteps/);
    expect(code).toMatch(/beatsAxis = /);
  });
});
