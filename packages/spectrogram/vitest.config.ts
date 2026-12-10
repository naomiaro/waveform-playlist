import { defineConfig } from 'vitest/config';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';

export default defineConfig({
  // The same define as tsup.config.ts, so tests see the links a build prints.
  define: docsBaseDefine('spectrogram'),
  test: {
    environment: 'jsdom',
  },
});
