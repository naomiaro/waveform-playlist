// Issue #510: both playout engines + tone must be OPTIONAL peer deps of
// @dawcore/react so consumers can use one path or bring their own
// PlayoutAdapter without installing the other engine.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRange } from '../../../../scripts/release/ranges.mjs';

const pkg = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json'), 'utf8')
);

const OPTIONAL_ENGINES = [
  '@waveform-playlist/playout',
  '@waveform-playlist/media-element-playout',
  'tone',
];

describe('optional playout engines (#510)', () => {
  it('does not list the engines as hard dependencies', () => {
    const deps = pkg.dependencies ?? {};
    for (const name of OPTIONAL_ENGINES) {
      expect(deps).not.toHaveProperty(name);
    }
  });

  it('declares the engines as optional peerDependencies', () => {
    const peers = pkg.peerDependencies ?? {};
    const meta = pkg.peerDependenciesMeta ?? {};
    for (const name of OPTIONAL_ENGINES) {
      expect(peers).toHaveProperty(name);
      expect(meta[name]).toEqual({ optional: true });
    }
  });

  it('writes the ranges on the sibling engine peers by hand', () => {
    // Not `workspace:*`, an exact pin, and not `workspace:^` either: for a
    // version run changesets reads that as a caret on the engine's version,
    // which no prerelease of its next minor satisfies, and a minor of the
    // engine then makes this package a major (release skill, "Prereleases").
    // handWrittenPeerRanges.test.ts checks the sets themselves.
    const peers = pkg.peerDependencies ?? {};
    for (const name of ['@waveform-playlist/playout', '@waveform-playlist/media-element-playout']) {
      expect(readRange(peers[name]), name).not.toBeNull();
    }
  });
});
