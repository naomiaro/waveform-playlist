import { defineConfig } from 'tsup';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';

// React Provider + UI only. The worker entry now ships from @dawcore/spectrogram.
export default defineConfig({
  entry: {
    index: 'src/index.ts',
  },
  format: ['cjs', 'esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  // The docs site the messages link (src/docsUrl.ts, scripts/build/docs-base.mjs).
  define: docsBaseDefine('spectrogram'),
});
