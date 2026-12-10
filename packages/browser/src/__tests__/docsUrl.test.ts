import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STABLE_DOCS_BASE,
  docsBaseDefine,
  docsBaseFor,
  docsBaseForChannel,
} from '../../../../scripts/build/docs-base.mjs';
import { docsUrl } from '../utils/docsUrl';

const srcDir = join(__dirname, '..');
const docsDir = join(__dirname, '../../../../website/docs');

describe('docsBaseFor (scripts/build/docs-base.mjs)', () => {
  it('links a release to the stable docs', () => {
    expect(docsBaseFor('18.0.0')).toBe('https://naomiaro.github.io/waveform-playlist');
    expect(STABLE_DOCS_BASE).toBe('https://naomiaro.github.io/waveform-playlist');
  });

  it('links a next prerelease to the next docs', () => {
    expect(docsBaseFor('18.0.0-next.21')).toBe('https://naomiaro.github.io/waveform-playlist/next');
    expect(docsBaseFor('0.0.6-next.0')).toBe('https://naomiaro.github.io/waveform-playlist/next');
  });

  it('fails the build on a version of any other shape', () => {
    for (const version of ['18.0.0-rc.1', '18.0.0-next', '18.0.0-next.1+sha', 'v18.0.0', '']) {
      expect(() => docsBaseFor(version), version).toThrow(/neither a release/);
    }
  });

  it('names the two channels the website builds, and no other', () => {
    expect(docsBaseForChannel('stable')).toBe(docsBaseFor('1.0.0'));
    expect(docsBaseForChannel('next')).toBe(docsBaseFor('1.0.0-next.1'));
    expect(() => docsBaseForChannel('beta' as 'next')).toThrow(/stable or next/);
  });
});

describe('docsUrl', () => {
  it("links the site of this package's version (the define vitest and tsup pass)", () => {
    const { version } = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8'));
    expect(docsBaseDefine('browser')).toEqual({
      __DOCS_BASE__: JSON.stringify(docsBaseFor(version)),
    });
    expect(docsUrl('react/upgrading')).toBe(`${docsBaseFor(version)}/docs/react/upgrading`);
  });

  it('links the stable docs where the source is compiled without the define', () => {
    const source = readFileSync(join(srcDir, 'utils/docsUrl.ts'), 'utf8');
    expect(source).toContain(`? '${STABLE_DOCS_BASE}'`);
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
    expect(paths.length).toBeGreaterThanOrEqual(3);
    for (const path of paths) {
      expect(existsSync(join(docsDir, `${path.split('#')[0]}.md`)), path).toBe(true);
    }
  });
});
