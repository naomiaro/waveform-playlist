/**
 * Every hand-written range of one package of this repository on another
 * (#893) has an upper end: sets `>=floor <ceiling-0` joined by `||`, each
 * ceiling a release that may break. A floor alone admits every later release
 * of the peer, breaking ones included, for any install. The release skill
 * ("Prereleases") says which sets a range has in pre mode and at a release.
 *
 * Reads every manifest under packages/, so a new package or range is covered
 * without editing this file. What it cannot see: whether a floor is the first
 * version with everything the package needs, and whether a stable release
 * gave a dependent a new version when its upper end moved
 * (`node scripts/release/check-version-run.mjs --stable` does that).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  isBreakingBoundary,
  parseVersion,
  readRange,
} from '../../../../scripts/release/ranges.mjs';

const packagesDir = join(__dirname, '../../..');
const FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const;

interface Manifest {
  name: string;
  version: string;
  [field: string]: unknown;
}

const manifests: Manifest[] = readdirSync(packagesDir, { withFileTypes: true })
  .filter(
    (entry) => entry.isDirectory() && existsSync(join(packagesDir, entry.name, 'package.json'))
  )
  .map((entry) => JSON.parse(readFileSync(join(packagesDir, entry.name, 'package.json'), 'utf8')));
const versions = new Map(manifests.map((pkg) => [pkg.name, pkg.version]));

/** `dependent -> peer: range` for every range on a package under packages/ that is not `workspace:`. */
const handWritten = manifests.flatMap((pkg) =>
  FIELDS.flatMap((field) =>
    Object.entries((pkg[field] ?? {}) as Record<string, string>)
      .filter(([name, range]) => versions.has(name) && !range.startsWith('workspace:'))
      .map(([name, range]) => ({ label: `${pkg.name} -> ${name}: "${range}"`, name, range }))
  )
);

describe('hand-written ranges between packages of this repository', () => {
  it('finds the ranges it checks', () => {
    // A control: an empty list would pass every test below.
    expect(handWritten.map((entry) => entry.label)).toContainEqual(
      expect.stringMatching(/^@dawcore\/components -> @dawcore\/transport: /)
    );
  });

  it('has an upper end in every set, at a release that may break, written -0', () => {
    const wrong = handWritten.filter(({ range }) => {
      const sets = readRange(range);
      return (
        !sets ||
        sets.some(
          ({ floor, ceiling }) =>
            !isBreakingBoundary(ceiling) || compareVersions(floor, ceiling) >= 0
        )
      );
    });
    expect(wrong.map((entry) => entry.label)).toEqual([]);
  });

  it("has a set whose upper end is above the peer's version in the manifests", () => {
    // A range the peer has outgrown: the next version run rewrites it.
    const outgrown = handWritten.filter(({ name, range }) => {
      const version = parseVersion(versions.get(name) ?? '');
      const sets = readRange(range);
      return (
        !version || !sets || sets.every(({ ceiling }) => compareVersions(version, ceiling) >= 0)
      );
    });
    expect(outgrown.map((entry) => entry.label)).toEqual([]);
  });
});
