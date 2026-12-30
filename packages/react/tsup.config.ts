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
  // CommonJS file: the shim gives the `cjs` files a value in its place.
  shims: true,
  sourcemap: true,
  clean: true,
  // What the install hints name (src/utils/installCommand.ts, scripts/build/install-specs.mjs)
  // and the docs site the messages link (src/utils/docsUrl.ts, scripts/build/docs-base.mjs).
  define: {
    ...installSpecsDefine('react'),
    ...docsBaseDefine('react'),
  },
});
