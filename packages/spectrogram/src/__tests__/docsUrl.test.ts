// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STABLE_DOCS_BASE,
  docsBaseDefine,
  docsBaseFor,
} from '../../../../scripts/build/docs-base.mjs';
import { docsLinks, docsUrlWithoutDefine } from '../../../../scripts/build/docs-links-check.mjs';
import { docsUrl } from '../docsUrl';

// docsBaseFor itself is tested in browser's docsUrl.test.ts.
const srcDir = join(__dirname, '..');

// The configs are outside `rootDir`; a computed path keeps tsc from compiling them.
const loadConfig = async (file: string): Promise<{ define?: unknown }> => {
  const mod = (await import(/* @vite-ignore */ `../../${file}`)) as { default: unknown };
  return mod.default as { define?: unknown };
};

describe('docsUrl', () => {
  it('tsup and vitest both define the docs base of this package', async () => {
    expect((await loadConfig('tsup.config.ts')).define).toEqual(docsBaseDefine('spectrogram'));
    expect((await loadConfig('vitest.config.ts')).define).toEqual(docsBaseDefine('spectrogram'));
  });

  it("links the site of this package's version", () => {
    const { version } = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8'));
    expect(docsUrl('react/upgrading')).toBe(`${docsBaseFor(version)}/docs/react/upgrading`);
    // Literal too, so a wrong rule in docsBaseFor cannot pass by comparing it with itself.
    expect(docsUrl('react/upgrading')).toBe(
      /-next\.\d+$/.test(version)
        ? 'https://naomiaro.github.io/waveform-playlist/next/docs/react/upgrading'
        : 'https://naomiaro.github.io/waveform-playlist/docs/react/upgrading'
    );
  });

  it('links the stable docs where the source is compiled without the define', () => {
    expect(docsUrlWithoutDefine(join(srcDir, 'docsUrl.ts'))('react/upgrading')).toBe(
      'https://naomiaro.github.io/waveform-playlist/docs/react/upgrading'
    );
    expect(STABLE_DOCS_BASE).toBe('https://naomiaro.github.io/waveform-playlist');
  });

  it('is how every message links the docs, to pages and headings that exist', () => {
    const { paths, problems } = docsLinks(srcDir);
    expect(problems).toEqual([]);
    expect(paths.length).toBeGreaterThanOrEqual(1);
  });
});
