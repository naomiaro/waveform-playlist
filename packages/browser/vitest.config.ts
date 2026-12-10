import { defineConfig } from 'vitest/config';
import { browserDefines } from './build-defines.mjs';

export default defineConfig({
  // The same define as tsup.config.ts, so tests see the hints a build prints.
  define: browserDefines,
  test: {
    environment: 'node',
  },
});
