import { defineConfig } from 'vite';
import path from 'node:path';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../..');

// Full multitrack starter: WebAudioProvider on the default Tone.js
// engine. Unlike the media-element-player example, this path DOES resolve
// `@waveform-playlist/playout` and `tone` — the provider dynamically imports
// them when no `createAdapter` prop is given. Workspace packages resolve from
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
  // The docs site browser's messages link, as its own build defines it
  // (packages/browser/src/utils/docsUrl.ts).
  define: docsBaseDefine('browser'),
  resolve: {
    // Source-aliased workspace packages import bare `react`/`styled-components`;
    // force a single copy so hooks/context work across the alias boundary
    // (otherwise: "Invalid hook call" from duplicate React).
    dedupe: ['react', 'react-dom', 'styled-components'],
    alias: {
      // Subpath aliases come before the bare one, which would otherwise match them as a prefix.
      '@waveform-playlist/browser/tone': path.resolve(repoRoot, 'packages/browser/src/tone.ts'),
      '@waveform-playlist/browser/web-audio': path.resolve(
        repoRoot,
        'packages/browser/src/web-audio.ts'
      ),
      '@waveform-playlist/browser/tone-adapter': path.resolve(
        repoRoot,
        'packages/browser/src/tone-adapter.ts'
      ),
      '@waveform-playlist/browser': path.resolve(repoRoot, 'packages/browser/src/index.tsx'),
      '@waveform-playlist/playout': path.resolve(repoRoot, 'packages/playout/src/index.ts'),
      '@waveform-playlist/core': path.resolve(repoRoot, 'packages/core/src/index.ts'),
      '@waveform-playlist/engine': path.resolve(repoRoot, 'packages/engine/src/index.ts'),
      '@waveform-playlist/ui-components': path.resolve(
        repoRoot,
        'packages/ui-components/src/index.tsx'
      ),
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
