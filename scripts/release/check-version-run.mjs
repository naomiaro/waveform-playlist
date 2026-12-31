#!/usr/bin/env node
// Run after `changeset version` in pre mode, before the result is committed.
// Compares the manifests in the working tree with the ones at HEAD and fails
// when the version run did something a prerelease must not do
// (.claude/skills/release/SKILL.md, "Prereleases: `@next` from dev"):
//
//   - rewrote a hand-written range on a package of this repository
//     (the range did not admit that package's new prerelease)
//   - gave a package a version that is not x.y.z-next.N
//   - took a zerover package (`@dawcore/*` but the React package) out of 0.0.x
//   - bumped a package npm has never seen: the workflow cannot publish a
//     package's first version (it has no trusted publisher yet), and the
//     packages after it would wait behind the failure
//
// With `--stable`, run instead at a stable release, after `pre exit`, the
// version run and the hand-written ranges set to their stable form ("From dev
// to main" in the release skill). It then fails when:
//
//   - a package got a prerelease version, or a zerover package left 0.0.x
//   - a hand-written range is not one set `>=floor <ceiling-0` on stable
//     versions, or does not admit the version of the peer released beside it
//   - a hand-written range differs from the last stable release (origin/main)
//     in a manifest whose version did not change: the range would never be
//     published (scripts/release/ranges.mjs, stableRangeProblems)
//
// Prints one line per bumped package, `name@version`, for the commit message.
import { execFileSync } from 'node:child_process';
import { stableRangeProblems } from './ranges.mjs';
import {
  isOnRegistry,
  isZerover,
  isPrerelease,
  readManifestAt,
  readPublicPackages,
  repoRoot,
} from './workspace.mjs';

const STABLE = process.argv.includes('--stable');
const LAST_STABLE = 'origin/main';

// Without the last stable release every package reads as new, and the check
// of a widened range in an unversioned manifest finds nothing.
if (STABLE) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${LAST_STABLE}^{commit}`], {
      cwd: repoRoot,
      stdio: 'ignore',
    });
  } catch {
    console.error(
      `${LAST_STABLE} does not resolve: run \`git fetch origin main\`, then this check again.`
    );
    process.exit(1);
  }
}

const RANGE_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];

const packages = readPublicPackages();
const names = new Set(packages.map((pkg) => pkg.name));
const problems = [];
const bumped = [];

for (const { name, dir, manifest } of packages) {
  const before = readManifestAt('HEAD', dir) ?? {};

  if (manifest.version !== before.version) {
    bumped.push(`${name}@${manifest.version}`);
    if (STABLE && manifest.version.includes('-')) {
      problems.push(
        `${name}: ${before.version} -> ${manifest.version} is a prerelease (is pre mode exited?)`
      );
    }
    if (!STABLE && !isPrerelease(manifest.version)) {
      problems.push(
        `${name}: ${before.version} -> ${manifest.version} is not a -next.N prerelease`
      );
    }
    if (isZerover(name) && !manifest.version.startsWith('0.0.')) {
      problems.push(
        `${name}: ${before.version} -> ${manifest.version} leaves 0.0.x` +
          (STABLE
            ? ' (a zerover package only ever gets a patch)'
            : ' (a peer range did not admit a prerelease)')
      );
    }
  }

  // Asked for every package the publish step would take, bumped by this run
  // or not: a package the merged pull request added is at HEAD already, and
  // may arrive with a prerelease version and no changeset.
  if (!STABLE && isPrerelease(manifest.version) && !(await isOnRegistry(name))) {
    problems.push(
      `${name}: npm has no package of this name. Publish its first version by hand, give it a trusted publisher entry, then merge it`
    );
  }

  // At a stable release the ranges are rewritten by hand, on purpose; they
  // are checked against the last stable release below.
  for (const field of STABLE ? [] : RANGE_FIELDS) {
    const rangesBefore = before[field] ?? {};
    const rangesNow = manifest[field] ?? {};
    for (const dep of new Set([...Object.keys(rangesBefore), ...Object.keys(rangesNow)])) {
      if (!names.has(dep)) continue;
      const was = rangesBefore[dep];
      const is = rangesNow[dep];
      if (was === is || (was ?? '').startsWith('workspace:')) continue;
      problems.push(`${name}: ${field} range on ${dep} was rewritten: "${was}" -> "${is}"`);
    }
  }
}

if (STABLE) {
  problems.push(
    ...stableRangeProblems(packages, (name) => {
      const pkg = packages.find((entry) => entry.name === name);
      return readManifestAt(LAST_STABLE, pkg.dir);
    })
  );
}

if (problems.length > 0) {
  console.error(
    `The version run is not publishable as ${STABLE ? 'a stable release' : 'a prerelease'}:\n`
  );
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(
    STABLE
      ? '\nFix each range as the line says (.claude/skills/release/SKILL.md, "From dev to main"),\n' +
          'or add the changeset it names, restore the tree and run the version step again.'
      : "\nFor a rewritten range: restore the tree, give the range a set for the package's\n" +
          'next version (.claude/skills/release/SKILL.md, "Prereleases"), and run the version\n' +
          'step again.'
  );
  process.exit(1);
}

for (const line of bumped) console.log(line);
