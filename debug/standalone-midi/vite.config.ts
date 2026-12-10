import { defineConfig } from 'vite';
import path from 'node:path';
import { docsBaseDefine } from '../../scripts/build/docs-base.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../..');

// MIDI tracks in WebAudioProvider on the Tone.js engine, outside Docusaurus.
// Workspace packages resolve from source, as in examples/react-starter.
export default defineConfig({
  root: import.meta.dirname,
  // The .mid file and the SoundFont are served from the website's assets.
  publicDir: path.resolve(repoRoot, 'website/static'),
  // No @vitejs/plugin-react: esbuild compiles TSX with the automatic runtime.
  esbuild: { jsx: 'automatic' },
  // The docs site browser's messages link, as its own build defines it
  // (packages/browser/src/utils/docsUrl.ts).
  define: docsBaseDefine('browser'),
  resolve: {
    // The aliased packages import bare `react` / `styled-components`: one copy,
    // or hooks fail across the alias boundary ("Invalid hook call").
    dedupe: ['react', 'react-dom', 'styled-components'],
    alias: {
      // The subpath alias comes before the bare one so `/tone` wins the match.
      '@waveform-playlist/browser/tone': path.resolve(repoRoot, 'packages/browser/src/tone.ts'),
      '@waveform-playlist/browser': path.resolve(repoRoot, 'packages/browser/src/index.tsx'),
      '@waveform-playlist/playout': path.resolve(repoRoot, 'packages/playout/src/index.ts'),
      '@waveform-playlist/core': path.resolve(repoRoot, 'packages/core/src/index.ts'),
      '@waveform-playlist/engine': path.resolve(repoRoot, 'packages/engine/src/index.ts'),
      '@waveform-playlist/ui-components': path.resolve(
        repoRoot,
        'packages/ui-components/src/index.tsx'
      ),
      '@dawcore/midi': path.resolve(repoRoot, 'packages/dawcore-midi/src/index.ts'),
    },
  },
  // `tone` must NOT be excluded from optimizeDeps: its CJS dependency
  // `automation-events` needs pre-bundling.
  server: {
    port: 5555,
  },
});
