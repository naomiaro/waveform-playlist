import { defineConfig } from 'vite';
import path from 'node:path';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../..');

// Full multitrack starter: WebAudioProvider on the Tone.js engine. Unlike the
// media-element-player example, this path DOES resolve
// `@waveform-playlist/playout` and `tone`: the app imports `useToneAdapter`
// from `@dawcore/react/tone-adapter`, which loads playout (and with it tone)
// with a dynamic import. Workspace packages resolve from
// source so the dev page reflects edits without a rebuild. (In a standalone
// app you would instead `npm install` the published packages — see README.md.)
export default defineConfig({
  root: import.meta.dirname,
  // Audio stems are served from the shared website assets.
  publicDir: path.resolve(repoRoot, 'website/static'),
  // No @vitejs/plugin-react dependency needed — esbuild compiles TSX with the
  // automatic JSX runtime (React 17+). A standalone copy would add the plugin
  // for Fast Refresh (see README.md).
  esbuild: { jsx: 'automatic' },
  // The docs site the React package's messages link, as its own build defines it
  // (packages/react/src/utils/docsUrl.ts).
  define: docsBaseDefine('react'),
  resolve: {
    // Source-aliased workspace packages import bare `react`/`styled-components`;
    // force a single copy so hooks/context work across the alias boundary
    // (otherwise: "Invalid hook call" from duplicate React).
    dedupe: ['react', 'react-dom', 'styled-components'],
    alias: {
      // The folder, not a file: `@dawcore/react/web-audio` is then `src/web-audio.ts`
      // and `@dawcore/react/ui` is `src/ui/index.tsx`, with no line per entry.
      '@dawcore/react': path.resolve(repoRoot, 'packages/react/src'),
      '@waveform-playlist/playout': path.resolve(repoRoot, 'packages/playout/src/index.ts'),
      '@waveform-playlist/core': path.resolve(repoRoot, 'packages/core/src/index.ts'),
      '@waveform-playlist/engine': path.resolve(repoRoot, 'packages/engine/src/index.ts'),
    },
  },
  // NOTE: `tone` must NOT be excluded from optimizeDeps — its CJS dependency
  // `automation-events` needs pre-bundling or imports fail with "does not
  // provide an export named".
  server: {
    port: 5177,
    open: '/',
  },
});
