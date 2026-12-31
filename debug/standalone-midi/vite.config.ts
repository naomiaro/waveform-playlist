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
  // The docs site the React package's messages link, as its own build defines it
  // (packages/react/src/utils/docsUrl.ts).
  define: docsBaseDefine('react'),
  resolve: {
    // The aliased packages import bare `react` / `styled-components`: one copy,
    // or hooks fail across the alias boundary ("Invalid hook call").
    dedupe: ['react', 'react-dom', 'styled-components'],
    alias: {
      // The folder, not a file: `@dawcore/react/web-audio` is then `src/web-audio.ts`
      // and `@dawcore/react/ui` is `src/ui/index.tsx`, with no line per entry.
      '@dawcore/react': path.resolve(repoRoot, 'packages/react/src'),
      '@waveform-playlist/playout': path.resolve(repoRoot, 'packages/playout/src/index.ts'),
      '@waveform-playlist/core': path.resolve(repoRoot, 'packages/core/src/index.ts'),
      '@waveform-playlist/engine': path.resolve(repoRoot, 'packages/engine/src/index.ts'),
      '@dawcore/midi': path.resolve(repoRoot, 'packages/dawcore-midi/src/index.ts'),
    },
  },
  // `tone` must NOT be excluded from optimizeDeps: its CJS dependency
  // `automation-events` needs pre-bundling.
  server: {
    port: 5555,
  },
});
