import { defineConfig } from 'vitest/config';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';
import { installSpecsDefine } from '../../scripts/build/install-specs.mjs';

// The tests of `/ui`, `/recording` and `/spectrogram` run in jsdom, as they did
// in their own packages; the others run in node and name jsdom per file.
const JSDOM_TESTS = [
  'src/ui/**/*.test.{ts,tsx}',
  'src/recording/**/*.test.{ts,tsx}',
  'src/spectrogram/**/*.test.{ts,tsx}',
];

export default defineConfig({
  define: {
    ...installSpecsDefine('react'),
    ...docsBaseDefine('react'),
  },
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: JSDOM_TESTS,
        },
      },
      {
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: JSDOM_TESTS,
        },
      },
    ],
  },
});
