// Issue #510: the main entry (@dawcore/react → src/index.tsx), and each entry
// listed below, must have NO static (non-type) import of an engine anywhere
// in its TRANSITIVE graph, so MediaElement-only and custom-adapter consumers
// never resolve/bundle them under ANY bundler. esbuild does NOT tree-shake
// side-effectful external imports, so a clean esbuild bundle proves structural
// absence (not mere tree-shakeability). Dynamic import() is allowed.
import { describe, it, expect } from 'vitest';
import { build } from 'esbuild';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function staticEngineImportsInEntry(entry: string): Promise<string[]> {
  const result = await build({
    entryPoints: [join(pkgRoot, entry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    treeShaking: true,
    logLevel: 'silent',
    external: [
      'tone',
      '@waveform-playlist/*',
      'react',
      'react-dom',
      'react/jsx-runtime',
      'styled-components',
      '@dnd-kit/*',
      'waveform-data',
      '@dawcore/wam',
    ],
  });
  const code = result.outputFiles[0].text;
  // Static `… from "tone"` / `… from "@waveform-playlist/playout"`. Dynamic
  // import("…") has no `from` and is not matched.
  const re =
    /from\s*"(tone|@waveform-playlist\/playout|@waveform-playlist\/media-element-playout|@dawcore\/wam)"/g;
  return [...code.matchAll(re)].map((m) => m[1]);
}

describe('core barrel is engine-free (#510)', () => {
  // Every entry but `/tone` and `/recording`, which import playout statically
  // (#892): the provider entries, `/tone-adapter`, which reaches the Tone.js
  // engine through `import()` only, and the entries that use no engine.
  it.each([
    'src/index.tsx',
    'src/web-audio.ts',
    'src/media-element.ts',
    'src/tone-adapter.ts',
    'src/ui/index.tsx',
    'src/annotations/index.ts',
    'src/spectrogram/index.ts',
  ])('%s has no transitive static import of an engine', async (entry) => {
    const offenders = await staticEngineImportsInEntry(entry);
    expect(offenders).toEqual([]);
  });

  it.each(['src/tone.ts', 'src/recording/index.ts'])(
    '%s DOES pull an engine (sanity: proves the test detects them)',
    async (entry) => {
      const found = await staticEngineImportsInEntry(entry);
      expect(found.length).toBeGreaterThan(0);
    }
  );
});
