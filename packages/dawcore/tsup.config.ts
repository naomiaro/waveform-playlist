import { defineConfig } from 'tsup';
import { installSpecsDefine } from '../../scripts/build/install-specs.mjs';

// playout is no peer of dawcore: the no-adapter error names it as one of two adapters.
const installSpecs = installSpecsDefine('dawcore', ['@waveform-playlist/playout']);

export default defineConfig({
  entry: ['src/index.ts', 'src/beats-axis.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  // Shared chunks: the registry of `beats-axis` exists once, whichever entry is loaded
  // first. For `cjs` this is tsup's own splitting (esbuild splits ESM only).
  splitting: true,
  sourcemap: true,
  clean: true,
  // What the install hints name (src/utils/install-command.ts, scripts/build/install-specs.mjs).
  define: installSpecs,
});
