/**
 * The build helper that tells a package which version of another package its
 * install hints should name (#884). Its rules copy pnpm's publish-time rewrite
 * of the `workspace:` protocol (`makePublishDependency` in pnpm 8.15, the
 * version the root `packageManager` pins), so a hint names the range the
 * published manifest has; a hand-written range (sets `>=floor <ceiling-0`)
 * becomes a caret on the version built with, when the caret lies inside the
 * set the version is in.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  hintRange,
  installSpecs,
  installSpecsDefine,
  publishedRange,
  workspaceVersions,
} from '../../../../scripts/build/install-specs.mjs';
import { satisfies } from '../../../../scripts/release/ranges.mjs';

const packagesDir = join(__dirname, '../../..');
const manifest = (dir: string) =>
  JSON.parse(readFileSync(join(packagesDir, dir, 'package.json'), 'utf8'));

describe('hintRange', () => {
  afterEach(() => vi.restoreAllMocks());
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

  const TRANSPORT = '>=0.0.16 <0.0.17-0 || >=0.0.17-0 <0.0.18-0';
  const CORE =
    '>=13.0.0 <14.0.0-0 || >=13.0.1-0 <14.0.0-0 || >=13.1.0-0 <14.0.0-0 || >=14.0.0-0 <15.0.0-0';

  it('names a caret on the version built with when the range admits it, silently', () => {
    const warn = quiet();
    expect(hintRange(TRANSPORT, '0.0.17-next.1', 'transport')).toBe('^0.0.17-next.1');
    expect(hintRange(TRANSPORT, '0.0.16', 'transport')).toBe('^0.0.16');
    expect(hintRange(CORE, '13.1.0-next.2', 'core')).toBe('^13.1.0-next.2');
    expect(hintRange(CORE, '14.0.0-next.0', 'core')).toBe('^14.0.0-next.0');
    expect(hintRange('>=13.0.0 <15.0.0-0', '14.2.0', 'core')).toBe('^14.2.0');
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps a range the version built with is outside of, and says so in the build log', () => {
    const warn = quiet();
    // A floor raised before the peer's version step.
    expect(hintRange(TRANSPORT, '0.0.15', 'transport')).toBe(TRANSPORT);
    // A peer versioned past the range's upper end.
    expect(hintRange(TRANSPORT, '0.0.18-next.0', 'transport')).toBe(TRANSPORT);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][0])).toContain(
      `transport names the peer range "${TRANSPORT}" as it is: the version in the manifests, 0.0.15, is outside it`
    );
    expect(String(warn.mock.calls[1][0])).toContain('0.0.18-next.0, is outside it');
  });

  it('keeps a range whose upper end a caret on the version would pass, and says so', () => {
    const warn = quiet();
    expect(hintRange('>=1.0.0 <1.5.0-0', '1.2.0', 'x')).toBe('>=1.0.0 <1.5.0-0');
    // The ceiling compared is the one of the set the version is in, not any set's.
    const two = '>=1.0.0 <1.5.0-0 || >=3.0.0 <5.0.0-0';
    expect(hintRange(two, '1.2.0', 'x')).toBe(two);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][0])).toContain(
      'a caret on 1.2.0 would pass the upper end of the set it is in'
    );
  });

  it('keeps a hand-written range of another shape on a workspace package, and says so', () => {
    const warn = quiet();
    expect(hintRange('^1.0.0', '1.2.0', 'x')).toBe('^1.0.0');
    // A floor without an upper end is not read either.
    expect(hintRange('>=0.0.16', '0.0.16', 'transport')).toBe('>=0.0.16');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][0])).toContain('not a range of >=floor <ceiling sets');
    expect(String(warn.mock.calls[1][0])).toContain('not a range of >=floor <ceiling sets');
  });

  it('keeps the range of a package not under packages/ without a warning', () => {
    const warn = quiet();
    expect(hintRange('>=15.0.0', undefined, 'tone')).toBe('>=15.0.0');
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives the published range for a workspace token, without a warning', () => {
    const warn = quiet();
    expect(hintRange('workspace:*', '2.0.0', 'x')).toBe('2.0.0');
    expect(hintRange('workspace:^', '2.0.0', 'x')).toBe('^2.0.0');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('publishedRange', () => {
  it('turns workspace:^ into a caret on the workspace version', () => {
    expect(publishedRange('workspace:^', '13.0.0-next.1')).toBe('^13.0.0-next.1');
  });

  it('turns workspace:~ into a tilde on the workspace version', () => {
    expect(publishedRange('workspace:~', '13.0.0')).toBe('~13.0.0');
  });

  it('turns workspace:* into the exact workspace version', () => {
    expect(publishedRange('workspace:*', '0.0.16-next.0')).toBe('0.0.16-next.0');
  });

  it('drops the protocol from a workspace range that names a version', () => {
    expect(publishedRange('workspace:^12.5.0', '13.0.0')).toBe('^12.5.0');
  });

  it('keeps a hand-written range as written', () => {
    const range = '>=0.0.16 <0.0.17-0 || >=0.0.17-0 <0.0.18-0';
    expect(publishedRange(range, '0.0.17-next.0')).toBe(range);
  });

  it('gives the exact version for a partial version ending in *, as pnpm does', () => {
    expect(publishedRange('workspace:1.*', '1.4.2')).toBe('1.4.2');
  });

  it('refuses a workspace alias or a path, which no hint can name', () => {
    expect(() => publishedRange('workspace:other@^1.0.0', '1.0.0')).toThrow(/no install hint/);
    expect(() => publishedRange('workspace:../other', '1.0.0')).toThrow(/no install hint/);
  });

  it('refuses a workspace token for a package that is not under packages/', () => {
    expect(() => publishedRange('workspace:^', undefined, 'website')).toThrow(
      /website has "workspace:\^" but is not a package under packages\//
    );
  });
});

describe('workspaceVersions', () => {
  it('skips a directory without a manifest instead of failing the build', () => {
    const root = mkdtempSync(join(tmpdir(), 'install-specs-'));
    try {
      mkdirSync(join(root, 'a'));
      writeFileSync(join(root, 'a', 'package.json'), '{"name":"a","version":"1.2.3"}');
      mkdirSync(join(root, 'leftover'));
      expect([...workspaceVersions(root)]).toEqual([['a', '1.2.3']]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('installSpecs', () => {
  it("names the React package's peers in this repository with a caret on the version in this commit", () => {
    const specs = installSpecs('react');
    const peers = manifest('react').peerDependencies;
    for (const [name, dir] of [
      ['@waveform-playlist/playout', 'playout'],
      ['@waveform-playlist/media-element-playout', 'media-element-playout'],
    ]) {
      const version = manifest(dir).version;
      // A floor raised before the peer is versioned keeps the range (hintRange).
      const expected = satisfies(version, peers[name]) ? `^${version}` : peers[name];
      expect(specs[name]).toBe(`${name}@${expected}`);
    }
    // `workspace:^`, as pnpm publishes it.
    expect(specs['@dawcore/wam']).toBe(`@dawcore/wam@^${manifest('dawcore-wam').version}`);
  });

  it("names a peer from outside the workspace with the React package's range for it", () => {
    expect(installSpecs('react').tone).toBe(`tone@${manifest('react').peerDependencies.tone}`);
  });

  it("names dawcore's hand-written ranges with a caret on the version in the same manifests", () => {
    const specs = installSpecs('dawcore', ['@waveform-playlist/playout']);
    const peers = manifest('dawcore').peerDependencies;
    for (const [name, dir] of [
      ['@dawcore/transport', 'transport'],
      ['@dawcore/midi', 'dawcore-midi'],
      ['@dawcore/wam', 'dawcore-wam'],
      ['@dawcore/faust', 'dawcore-faust'],
      ['@waveform-playlist/core', 'core'],
      ['@waveform-playlist/engine', 'engine'],
    ]) {
      const version = manifest(dir).version;
      // A floor raised before the peer is versioned keeps the range (hintRange).
      const expected = satisfies(version, peers[name]) ? `^${version}` : peers[name];
      expect(specs[name]).toBe(`${name}@${expected}`);
    }
  });

  it('names an extra workspace package that is not a peer with a caret on its version', () => {
    const specs = installSpecs('dawcore', ['@waveform-playlist/playout']);
    expect(specs['@waveform-playlist/playout']).toBe(
      `@waveform-playlist/playout@^${manifest('playout').version}`
    );
  });

  it('keeps the peer range for an extra name that is also a peer', () => {
    // tone is not under packages/: as an extra alone it would fail the build.
    const specs = installSpecs('react', ['tone']);
    expect(specs.tone).toBe(`tone@${manifest('react').peerDependencies.tone}`);
  });

  it('refuses an extra name that is neither a peer nor a workspace package', () => {
    expect(() => installSpecs('dawcore', ['left-pad'])).toThrow(/left-pad/);
  });
});

describe('installSpecsDefine', () => {
  it('hands the specs to a bundler define as one JSON string', () => {
    const define = installSpecsDefine('react');
    expect(JSON.parse(define.__INSTALL_SPECS__)).toEqual(installSpecs('react'));
  });
});
