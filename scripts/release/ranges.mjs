// The hand-written peer ranges between packages of this repository, read
// without npm's semver (scripts/release/ imports node's own modules only).
//
// A hand-written range is one or more sets `>=floor <ceiling` joined by `||`.
// The ceiling is the next version that may break, written with `-0`
// (`<14.0.0-0`, `<0.0.18-0` for a zerover peer): without it, a reader that
// admits prereleases (pnpm) takes the ceiling's own prereleases. While `dev`
// is in pre mode a range has a set for each prerelease line the peer may get
// (.claude/skills/release/SKILL.md, "Prereleases"); a stable release has one.

const VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/** `{ core: [major, minor, patch], pre: [identifiers] }`, or null. */
export function parseVersion(version) {
  const match = VERSION.exec(version);
  return match && { core: match.slice(1, 4).map(Number), pre: match[4] ? match[4].split('.') : [] };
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

const RANGE_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];

/**
 * What is wrong with the hand-written ranges at a stable release, after the
 * version run and the ranges set to their stable form: one per line, none
 * when the release can be committed. `packages` is `[{ name, manifest }]` of
 * the working tree; `readBefore(name)` gives the manifest of the last stable
 * release, or null for a package it did not have. Each range on a package of
 * `packages` that is not `workspace:` must be one set on stable versions with a
 * ceiling that may break, admit the peer's version, and, when it differs
 * from the last stable release, sit in a manifest with a new version:
 * otherwise the new range is never published, and the dependent on npm keeps
 * refusing the peer released beside it.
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
            `${name}: its range on ${peer} changed ("${before[field]?.[peer]}" -> "${range}") but its version did not (${manifest.version}): the new range would not be published. Add a patch changeset for ${name} and run the version step again`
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
  return null;
}
