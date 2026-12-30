import { defineConfig } from 'tsup';
import { installSpecsDefine } from '../../scripts/build/install-specs.mjs';

// playout is no peer of dawcore: the no-adapter error names it as one of two adapters.
const installSpecs = installSpecsDefine('dawcore', ['@waveform-playlist/playout']);

export default defineConfig({
  entry: ['src/index.ts', 'src/beats-axis.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  // The entries share nothing but what `utils/beats-axis-registry.ts` keeps on the page.
  // Split, the CommonJS file keeps `import.meta` and does not load.
  splitting: false,
  sourcemap: true,
  clean: true,
  // What the install hints name (src/utils/install-command.ts, scripts/build/install-specs.mjs).
  define: installSpecs,
});
