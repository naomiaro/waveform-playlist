import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Many tests play minutes of a song on the real Tone.js: a second here, over
    // the default 5 s on a busy CI runner.
    testTimeout: 60_000,
  },
});
