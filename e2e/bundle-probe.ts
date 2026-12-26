/**
 * A blank page that runs code bundled from the packages' sources, with
 * browser's own React and esbuild. Everything in the bundle shares one Tone.js,
 * and so its global context.
 */
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

const PACKAGES = process.cwd() + '/packages';
const browserDir = PACKAGES + '/browser';
const { build } = createRequire(browserDir + '/package.json')('esbuild');

const source = (name: string) => `${PACKAGES}/${name}/src/index.ts`;

/** Opens the page on `baseURL` and runs `contents` (TSX, resolved from `packages/browser`). */
export async function openBundleProbe(page: Page, baseURL: string | undefined, contents: string) {
  const bundle = await build({
    stdin: { resolveDir: browserDir, contents, loader: 'tsx' },
    alias: {
      '@waveform-playlist/core': source('core'),
      '@waveform-playlist/engine': source('engine'),
      '@waveform-playlist/playout': source('playout'),
      '@waveform-playlist/ui-components': `${PACKAGES}/ui-components/src/index.tsx`,
      '@waveform-playlist/worklets': source('worklets'),
      '@dawcore/components': source('dawcore'),
      '@dawcore/transport': source('transport'),
    },
    // Optional peers of dawcore, imported when a page uses them.
    external: ['@dawcore/wam', '@dawcore/faust', '@dawcore/midi'],
    define: { 'process.env.NODE_ENV': '"development"' },
    bundle: true,
    // The worklets' URLs are made from `import.meta.url`.
    format: 'esm',
    write: false,
  });
  await page.route('**/bundle-probe.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
  );
  await page.goto(`${baseURL}/bundle-probe.html`);
  await page.addScriptTag({ type: 'module', content: bundle.outputFiles[0].text });
}
