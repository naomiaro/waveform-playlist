// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STABLE_DOCS_BASE,
  docsBaseDefine,
  docsBaseFor,
} from '../../../../scripts/build/docs-base.mjs';
import { docsUrl } from '../docsUrl';

// docsBaseFor itself is tested in browser's docsUrl.test.ts.
const srcDir = join(__dirname, '..');
const docsDir = join(__dirname, '../../../../website/docs');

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
  });

  it('links the stable docs where the source is compiled without the define', () => {
    expect(readFileSync(join(srcDir, 'docsUrl.ts'), 'utf8')).toContain(`? '${STABLE_DOCS_BASE}'`);
  });

  const sources = (readdirSync(srcDir, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__'))
    .map((file) => ({ file, text: readFileSync(join(srcDir, file), 'utf8') }));

  it('is how every message links the docs: no docs URL is written out', () => {
    for (const { file, text } of sources) {
      if (file.endsWith('docsUrl.ts')) continue;
      expect(text, file).not.toMatch(/naomiaro\.github\.io/);
    }
  });

  it('links pages that exist', () => {
    const paths = sources.flatMap(({ text }) =>
      [...text.matchAll(/docsUrl\('([^']+)'\)/g)].map((match) => match[1])
    );
    expect(paths.length).toBeGreaterThanOrEqual(1);
    for (const path of paths) {
      expect(existsSync(join(docsDir, `${path.split('#')[0]}.md`)), path).toBe(true);
    }
  });
});
