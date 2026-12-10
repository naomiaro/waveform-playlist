import { defineConfig } from 'tsup';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';
import { installSpecsDefine } from '../../scripts/build/install-specs.mjs';

// spectrogram is no peer of browser: the spectrogram hook's error names it.
const BROWSER_INSTALL_EXTRAS = ['@waveform-playlist/spectrogram'];

export default defineConfig({
  entry: ['src/index.tsx', 'src/tone.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  // What the install hints name (src/utils/installCommand.ts, scripts/build/install-specs.mjs)
  // and the docs site the messages link (src/utils/docsUrl.ts, scripts/build/docs-base.mjs).
  define: {
    ...installSpecsDefine('browser', BROWSER_INSTALL_EXTRAS),
    ...docsBaseDefine('browser'),
  },
});
