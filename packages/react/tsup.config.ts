import { defineConfig } from 'tsup';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';
import { installSpecsDefine } from '../../scripts/build/install-specs.mjs';

export default defineConfig({
  entry: {
    index: 'src/index.tsx',
    'web-audio': 'src/web-audio.ts',
    'media-element': 'src/media-element.ts',
    'tone-adapter': 'src/tone-adapter.ts',
    tone: 'src/tone.ts',
    ui: 'src/ui/index.tsx',
    annotations: 'src/annotations/index.ts',
    recording: 'src/recording/index.ts',
    spectrogram: 'src/spectrogram/index.ts',
  },
  format: ['cjs', 'esm'],
  dts: true,
  // Shared chunks: the entries share one copy of each module, so every context
  // object exists once whichever entry a component comes from. For `cjs` this
  // is tsup's own splitting (esbuild splits ESM only).
  splitting: true,
  // `import.meta.url` (the spectrogram worker's URL) is a syntax error in a
  // CommonJS file, so the `cjs` files get `undefined` in its place: the
  // provider's `new URL(…)` throws inside its `try` and it warns that the
  // worker is unavailable. Not tsup's `shims`: its replacement runs when any
  // entry is required and throws under a document whose URL is `about:blank`.
  esbuildOptions(options, context) {
    if (context.format === 'cjs') {
      options.define = { ...options.define, 'import.meta.url': 'undefined' };
    }
  },
  sourcemap: true,
  clean: true,
  // What the install hints name (src/utils/installCommand.ts, scripts/build/install-specs.mjs)
  // and the docs site the messages link (src/utils/docsUrl.ts, scripts/build/docs-base.mjs).
  define: {
    ...installSpecsDefine('react'),
    ...docsBaseDefine('react'),
  },
});
