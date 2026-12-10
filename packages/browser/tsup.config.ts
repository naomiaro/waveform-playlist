import { defineConfig } from 'tsup';
import { browserDefines } from './build-defines.mjs';

export default defineConfig({
  entry: ['src/index.tsx', 'src/tone.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  // What the install hints name (src/utils/installCommand.ts, scripts/build/install-specs.mjs).
  define: browserDefines,
});
