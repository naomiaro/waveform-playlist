// The hand-written peer ranges between packages of this repository, read
// without npm's semver (scripts/release/ imports node's own modules only).
//
// A hand-written range is one or more sets `>=floor <ceiling` joined by `||`.
// The ceiling is the next version that may break, written with `-0`
// (`<14.0.0-0`, `<0.0.18-0` for a zerover peer): without it, a reader that
// admits prereleases (pnpm) takes the ceiling's own prereleases. While `dev`
// is in pre mode a range has a set for each prerelease line the peer may get
// (.claude/skills/release/SKILL.md, "Prereleases"); a stable release has one.

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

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
