/**
 * Every hand-written range of one package of this repository on another
 * (#893) has an upper end: sets `>=floor <ceiling-0` joined by `||`, each
 * ceiling a release that may break, none past the second such release after
 * the peer's version, one above the peer's version. A floor alone admits every later release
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
import { rangeProblem } from '../../../../scripts/release/ranges.mjs';
import { isZerover } from '../../../../scripts/release/workspace.mjs';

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

  it('has, in every set, an upper end at a release that may break, below the second one after the peer', () => {
    // rangeProblem (scripts/release/ranges.mjs) says what each rule is.
    const wrong = handWritten
      .map((entry) => ({
        ...entry,
        problem: rangeProblem(entry.range, versions.get(entry.name) ?? ''),
      }))
      .filter((entry) => entry.problem !== null)
      .map((entry) => `${entry.label} ${entry.problem}`);
    expect(wrong).toEqual([]);
  });
});

// The release scripts let a package that is not zerover take a minor or a
// major from the `@next` workflow (check-version-run.mjs, apply-version-bump.mjs).
describe('which packages are zerover (scripts/release/workspace.mjs)', () => {
  const names = manifests.map((pkg) => pkg.name);

  it('is every @dawcore package but @dawcore/react, and no other package', () => {
    const dawcore = names.filter((name) => name.startsWith('@dawcore/'));
    // A control: the list holds the packages the rule is about.
    expect(dawcore).toEqual(expect.arrayContaining(['@dawcore/components', '@dawcore/react']));
    expect(dawcore.filter((name) => !isZerover(name))).toEqual(['@dawcore/react']);
    expect(names.filter((name) => !name.startsWith('@dawcore/') && isZerover(name))).toEqual([]);
  });

  it('holds for the versions in the manifests: a zerover package is at 0.0.x', () => {
    const wrong = manifests
      .filter((pkg) => isZerover(pkg.name) !== /^0\.0\.\d+(-|$)/.test(pkg.version))
      .map((pkg) => `${pkg.name}@${pkg.version}`);
    expect(wrong).toEqual([]);
  });
});
