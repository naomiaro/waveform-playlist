// The hand-written peer ranges between packages of this repository, read
// without npm's semver (scripts/release/ imports node's own modules only).
//
// A hand-written range is one or more sets `>=floor <ceiling` joined by `||`.
// The ceiling is the next version that may break, written with `-0`
// (`<14.0.0-0`, `<0.0.18-0` for a zerover peer): without it, a reader that
// admits prereleases (pnpm) takes the ceiling's own prereleases. While `dev`
// is in pre mode a range has a set for each prerelease line the peer may get
// (.claude/skills/release/SKILL.md, "Prereleases"); a stable release has one.

// semver's own rules: no leading zero in a number, in the core or in a
// numeric prerelease identifier.
const IDENTIFIER = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
const VERSION = new RegExp(
  `^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?$`
);

/**
 * `{ core: [major, minor, patch], pre: [identifiers] }`, or null for a string
 * semver does not read as a version (a number past the safe integers too).
 */
export function parseVersion(version) {
  const match = VERSION.exec(version);
  if (!match) return null;
  const core = match.slice(1, 4).map(Number);
  if (!core.every(Number.isSafeInteger)) return null;
  return { core, pre: match[4] ? match[4].split('.') : [] };
}

/** A parsed version written back: `14.0.0-0`. */
export function formatVersion({ core, pre }) {
  return core.join('.') + (pre.length ? `-${pre.join('.')}` : '');
}

function compareIdentifiers(a, b) {
  const numeric = (id) => /^\d+$/.test(id);
  if (numeric(a) && numeric(b)) return Number(a) - Number(b);
  if (numeric(a) !== numeric(b)) return numeric(a) ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** semver precedence of two parsed versions: negative, zero or positive. */
export function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const order = compareIdentifiers(a.pre[i], b.pre[i]);
    if (order !== 0) return order;
  }
  return a.pre.length - b.pre.length;
}

const SET = /^>=\s*(\S+)\s+<\s*(\S+)$/;

/**
 * The sets of a hand-written range, `[{ floor, ceiling }]` as parsed
 * versions, or null when any part is not `>=version <version`.
 */
export function readRange(range) {
  const sets = range.split('||').map((part) => {
    const match = SET.exec(part.trim());
    const floor = match && parseVersion(match[1]);
    const ceiling = match && parseVersion(match[2]);
    return floor && ceiling ? { floor, ceiling } : null;
  });
  return sets.every(Boolean) ? sets : null;
}

const sameCore = (a, b) => a.core.every((n, i) => n === b.core[i]);

/**
 * Whether `version` satisfies a hand-written range, by npm's rule: a
 * prerelease matches a set only when one of the set's two versions has a
 * prerelease on the same major.minor.patch. `undefined` when the range is
 * not one `readRange` reads, or the version does not parse.
 */
export function satisfies(version, range) {
  const parsed = parseVersion(version);
  const sets = readRange(range);
  if (!parsed || !sets) return undefined;
  return sets.some(({ floor, ceiling }) => {
    if (parsed.pre.length) {
      const opens = [floor, ceiling].some((end) => end.pre.length && sameCore(end, parsed));
      if (!opens) return false;
    }
    return compareVersions(parsed, floor) >= 0 && compareVersions(parsed, ceiling) < 0;
  });
}

/**
 * Where npm's caret on `version` stops, as a parsed `x.y.z-0`: the next
 * major, below 1.0.0 the next minor, below 0.1.0 the next patch.
 */
export function caretCeiling({ core: [major, minor, patch] }) {
  let core;
  if (major > 0) core = [major + 1, 0, 0];
  else if (minor > 0) core = [0, minor + 1, 0];
  else core = [0, 0, patch + 1];
  return { core, pre: ['0'] };
}

/**
 * Whether a parsed version is a ceiling as hand-written ranges write it: a
 * release that may break (`x.0.0`, below 1.0.0 `0.y.0`, below 0.1.0 any
 * `0.0.z`), with the prerelease `-0`.
 */
export function isBreakingBoundary({ core: [major, minor, patch], pre }) {
  if (pre.length !== 1 || pre[0] !== '0') return false;
  if (major > 0) return minor === 0 && patch === 0;
  if (minor > 0) return patch === 0;
  return true;
}

/**
 * What is wrong with a hand-written range on `dev`, in pre mode or not, given
 * the peer's version in the manifests; null when nothing is. Each set has a
 * ceiling above its floor that is a release that may break, written `-0`; one
 * ceiling is above the peer's version (else the next version run rewrites the
 * range); and no ceiling is past the second release after the peer's version
 * that may break (the set for the peer's next major in pre mode reaches
 * there, and nothing needs to reach further: a next-minor ceiling on a zerover
 * peer would admit every later 0.0.x), nor past the release that may break
 * after the range's lowest ceiling (the same limit while the peer is at a
 * prerelease of its next major, which would move the first one a major on).
 * While the peer is at a prerelease, a set on a stable floor below it ends
 * where the stable versions below the prerelease end; a set on a prerelease
 * floor ends where a caret on that floor stops.
 */
export function rangeProblem(range, peerVersion) {
  const sets = readRange(range);
  if (!sets) return 'is not sets >=floor <ceiling-0 joined by ||';
  for (const { floor, ceiling } of sets) {
    if (!isBreakingBoundary(ceiling)) {
      return `has the upper end ${formatVersion(ceiling)}, which is not a release that may break written -0`;
    }
    if (compareVersions(floor, ceiling) >= 0) {
      return `has a set whose upper end ${formatVersion(ceiling)} is not above its floor`;
    }
    // A set opened for a prerelease line reaches no further than that line's
    // stable versions go.
    if (floor.pre.length && compareVersions(ceiling, caretCeiling(floor)) > 0) {
      return `is too wide: the set from ${formatVersion(floor)} reaches past ${formatVersion(caretCeiling(floor))}, where a caret on its floor stops`;
    }
  }
  const version = parseVersion(peerVersion);
  if (!version) return `cannot be checked: the peer's version "${peerVersion}" does not parse`;
  if (sets.every(({ ceiling }) => compareVersions(version, ceiling) >= 0)) {
    return `is outgrown: ${peerVersion} is past every upper end`;
  }
  const stableLimit = version.pre.length ? stableVersionsEnd(version) : null;
  for (const { floor, ceiling } of stableLimit ? sets : []) {
    const below = !floor.pre.length && compareVersions(floor, { core: version.core, pre: [] }) < 0;
    if (below && compareVersions(ceiling, stableLimit) > 0) {
      return `reaches past ${formatVersion(stableLimit)}, where the stable versions below ${peerVersion} stop`;
    }
  }
  const highest = sets.reduce(
    (a, b) => (compareVersions(a, b.ceiling) >= 0 ? a : b.ceiling),
    sets[0].ceiling
  );
  const fromVersion = caretCeiling(caretCeiling(version));
  if (compareVersions(highest, fromVersion) > 0) {
    return `reaches past ${formatVersion(fromVersion)}, the second release after ${peerVersion} that may break`;
  }
  const lowest = sets.reduce(
    (a, b) => (compareVersions(a, b.ceiling) <= 0 ? a : b.ceiling),
    sets[0].ceiling
  );
  const fromLowest = caretCeiling(lowest);
  if (compareVersions(highest, fromLowest) > 0) {
    return `reaches past ${formatVersion(fromLowest)}, the release that may break after the range's lowest upper end, ${formatVersion(lowest)}`;
  }
  return null;
}

/**
 * For a prerelease `x.y.z-…`, where the stable versions below it end for a
 * set on a stable floor: at `x.y.z-0` when `x.y.z` may break (the set for its
 * line is another set), else where a caret on it stops.
 */
function stableVersionsEnd({ core }) {
  const boundary = { core, pre: ['0'] };
  return isBreakingBoundary(boundary) ? boundary : caretCeiling({ core, pre: [] });
}

const RANGE_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];

/**
 * What is wrong with the hand-written ranges at a stable release, after the
 * version run and the ranges set to their stable form: one per line, none
 * when the release can be committed. `packages` is `[{ name, manifest }]` of
 * the working tree; `readBefore(name)` gives the manifest of the last stable
 * release, or null for a package it did not have. Each range on a package of
 * `packages` that is not `workspace:` must be one set on stable versions with a
 * ceiling that may break, admit the peer's version with a ceiling exactly where
 * a caret on that version stops, and, when it differs from the last stable
 * release, sit in a manifest with a new version: otherwise the new range is
 * never published, and the dependent on npm keeps a range that does not admit
 * the peer released beside it.
 */
export function stableRangeProblems(packages, readBefore) {
  const versions = new Map(packages.map(({ name, manifest }) => [name, manifest.version]));
  const problems = [];
  for (const { name, manifest } of packages) {
    const before = readBefore(name);
    for (const field of RANGE_FIELDS) {
      for (const [peer, range] of Object.entries(manifest[field] ?? {})) {
        if (!versions.has(peer) || range.startsWith('workspace:')) continue;
        const problem = stableRangeProblem(range, versions.get(peer));
        if (problem) problems.push(`${name}: its range on ${peer}${problem}`);
        else if (before && before[field]?.[peer] !== range && before.version === manifest.version) {
          problems.push(
            `${name}: its range on ${peer} changed ("${before[field]?.[peer] ?? '(none)'}" -> "${range}") but its version did not (${manifest.version}): the new range would not be published. Add a patch changeset for ${name} and run the version step again`
          );
        }
      }
    }
  }
  return problems;
}

/** The end of a problem line for one range, or null. */
function stableRangeProblem(range, peerVersion) {
  const sets = readRange(range);
  const stable =
    sets?.length === 1 && sets[0].floor.pre.length === 0 && isBreakingBoundary(sets[0].ceiling);
  if (!stable) {
    return `, "${range}", is not one set >=floor <ceiling-0 on stable versions (.claude/skills/release/SKILL.md, "From dev to main")`;
  }
  if (!satisfies(peerVersion, range)) {
    return `, "${range}", does not admit ${peerVersion}, the version released beside it`;
  }
  // Admitted, the ceiling is at or past where the caret stops; past it, it
  // claims a breaking release nothing was checked against.
  const caret = caretCeiling(parseVersion(peerVersion));
  if (compareVersions(sets[0].ceiling, caret) > 0) {
    return `, "${range}", reaches past ${formatVersion(caret)}, where a caret on ${peerVersion}, the version released beside it, stops`;
  }
  return null;
}
