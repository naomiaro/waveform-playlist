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

interface ProbePage {
  /** The page's HTML, without its module scripts: they are `contents`. */
  html?: string;
  /** Where the relative imports of `contents` start. */
  resolveDir?: string;
  /** With its `?`. */
  search?: string;
}

const BLANK = '<!doctype html><body></body>';

/** Opens the page on `baseURL` and runs `contents` (TSX, resolved from `packages/browser`). */
export async function openBundleProbe(
  page: Page,
  baseURL: string | undefined,
  contents: string,
  { html = BLANK, resolveDir = browserDir, search = '' }: ProbePage = {}
) {
  const bundle = await build({
    stdin: { resolveDir, contents, loader: 'tsx' },
    // For a page outside the packages.
    nodePaths: [browserDir + '/node_modules'],
    alias: {
      '@waveform-playlist/core': source('core'),
      '@waveform-playlist/engine': source('engine'),
      '@waveform-playlist/playout': source('playout'),
      '@waveform-playlist/ui-components': `${PACKAGES}/ui-components/src/index.tsx`,
      '@waveform-playlist/worklets': source('worklets'),
      '@dawcore/components': source('dawcore'),
      '@dawcore/transport': source('transport'),
      '@dawcore/midi': source('dawcore-midi'),
    },
    // Optional peers of dawcore, imported when a page uses them.
    external: ['@dawcore/wam', '@dawcore/faust'],
    define: { 'process.env.NODE_ENV': '"development"' },
    bundle: true,
    // The worklets' URLs are made from `import.meta.url`.
    format: 'esm',
    write: false,
  });
  // In the page, so that it runs again when the page loads itself again.
  const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script');
  await page.route('**/bundle-probe.html*', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: html.replace('</body>', () => `<script type="module">${script}</script></body>`),
    })
  );
  await page.goto(`${baseURL}/bundle-probe.html${search}`);
}
