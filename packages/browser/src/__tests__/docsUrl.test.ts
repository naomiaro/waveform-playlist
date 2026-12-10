import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STABLE_DOCS_BASE,
  docsBaseDefine,
  docsBaseFor,
  docsBaseForChannel,
} from '../../../../scripts/build/docs-base.mjs';
import {
  docsLinks,
  docsUrlWithoutDefine,
  headingIds,
} from '../../../../scripts/build/docs-links-check.mjs';
import { docsUrl } from '../utils/docsUrl';

const srcDir = join(__dirname, '..');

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

describe('headingIds (scripts/build/docs-links-check.mjs)', () => {
  it('gives the ids github-slugger gives, as Docusaurus links them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'heading-ids-'));
    try {
      const page = join(dir, 'page.md');
      writeFileSync(
        page,
        [
          '# Title',
          '## Example',
          '```bash',
          '# install, a comment in code',
          '```js',
          '# still code: a fence with an info string does not close one',
          '```',
          '~~~',
          '````',
          '# still code: a backtick fence does not close a tilde one',
          '~~~',
          '````',
          '```',
          '# still code: a shorter fence does not close a longer one',
          '````',
          '## Example',
          '### `addTrack()` is not an undo step unless `{ undoable: true }`',
          '## A View Built From ui-components',
          '## Example',
        ].join('\n')
      );
      expect(headingIds(page)).toEqual([
        'title',
        'example',
        'example-1',
        'addtrack-is-not-an-undo-step-unless--undoable-true-',
        'a-view-built-from-ui-components',
        'example-2',
      ]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('docsUrl', () => {
  it("links the site of this package's version (the define vitest and tsup pass)", () => {
    const { version } = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8'));
    expect(docsBaseDefine('browser')).toEqual({
      __DOCS_BASE__: JSON.stringify(docsBaseFor(version)),
    });
    expect(docsUrl('react/upgrading')).toBe(`${docsBaseFor(version)}/docs/react/upgrading`);
    // Literal too, so a wrong rule in docsBaseFor cannot pass by comparing it with itself.
    expect(docsUrl('react/upgrading')).toBe(
      /-next\.\d+$/.test(version)
        ? 'https://naomiaro.github.io/waveform-playlist/next/docs/react/upgrading'
        : 'https://naomiaro.github.io/waveform-playlist/docs/react/upgrading'
    );
  });

  it('links the stable docs where the source is compiled without the define', () => {
    expect(docsUrlWithoutDefine(join(srcDir, 'utils/docsUrl.ts'))('react/upgrading')).toBe(
      'https://naomiaro.github.io/waveform-playlist/docs/react/upgrading'
    );
    expect(STABLE_DOCS_BASE).toBe('https://naomiaro.github.io/waveform-playlist');
  });

  it('is how every message links the docs, to pages and headings that exist', () => {
    const { paths, problems } = docsLinks(srcDir);
    expect(problems).toEqual([]);
    expect(paths.length).toBeGreaterThanOrEqual(3);
  });
});
