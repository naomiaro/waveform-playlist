/**
 * The reader of the hand-written peer ranges (#893), shared by the build's
 * install hints and the release check. A hand-written range is one or more
 * sets `>=floor <ceiling-0` joined by `||`; the ceiling is the next version
 * that may break. The expected answers are npm's semver 7.8 (the copy
 * changesets loads), run on each case when this file was written.
 */
import { describe, expect, it } from 'vitest';
import {
  caretCeiling,
  isBreakingBoundary,
  formatVersion,
  parseVersion,
  rangeProblem,
  readRange,
  satisfies,
  stableRangeProblems,
} from '../../../../scripts/release/ranges.mjs';

const v = (version: string) => {
  const parsed = parseVersion(version);
  if (!parsed) throw new Error(`test version ${version} does not parse`);
  return parsed;
};

describe('readRange', () => {
  it('reads each set of floor and ceiling', () => {
    expect(readRange('>=13.0.0 <14.0.0-0 || >=14.0.0-0 <15.0.0-0')).toEqual([
      { floor: v('13.0.0'), ceiling: v('14.0.0-0') },
      { floor: v('14.0.0-0'), ceiling: v('15.0.0-0') },
    ]);
  });

  it('reads nothing from a set without a ceiling, a caret or a lone comparator', () => {
    expect(readRange('>=13.0.0')).toBeNull();
    expect(readRange('>=13.0.0 <14.0.0-0 || >=14.0.0-0')).toBeNull();
    expect(readRange('^13.0.0')).toBeNull();
    expect(readRange('<14.0.0')).toBeNull();
    expect(readRange('>=13.0.0 <=14.0.0')).toBeNull();
  });

  it('reads nothing that npm would not read as these two comparators', () => {
    expect(readRange('>=1.0.0<2.0.0-0')).toBeNull();
    expect(readRange('foo >=1.0.0 <2.0.0-0')).toBeNull();
    expect(readRange('>=1.0.0 <2.0.0-0 ||')).toBeNull();
    // Versions semver refuses: a leading zero, in the core or in a numeric
    // prerelease identifier, and a number past the safe integers.
    expect(readRange('>=01.0.0 <2.0.0-0')).toBeNull();
    expect(readRange('>=1.0.0-01 <2.0.0-0')).toBeNull();
    expect(readRange('>=9007199254740992.0.0 <9007199254740993.0.0-0')).toBeNull();
  });

  it('reads a prerelease identifier that only starts with a digit', () => {
    expect(readRange('>=1.0.0-0a <2.0.0-0')).toEqual([
      { floor: v('1.0.0-0a'), ceiling: v('2.0.0-0') },
    ]);
  });
});

describe('satisfies', () => {
  const PRE =
    '>=13.0.0 <14.0.0-0 || >=13.0.1-0 <14.0.0-0 || >=13.1.0-0 <14.0.0-0 || >=14.0.0-0 <15.0.0-0';

  it('admits a release between a floor and its ceiling', () => {
    expect(satisfies('13.0.0', '>=13.0.0 <14.0.0-0')).toBe(true);
    expect(satisfies('13.9.0', '>=13.0.0 <14.0.0-0')).toBe(true);
    expect(satisfies('12.9.0', '>=13.0.0 <14.0.0-0')).toBe(false);
    expect(satisfies('14.0.0', '>=13.0.0 <14.0.0-0')).toBe(false);
  });

  it("admits a prerelease only through a comparator with a prerelease on its own version (npm's rule)", () => {
    expect(satisfies('13.0.1-next.0', PRE)).toBe(true);
    expect(satisfies('13.1.0-next.3', PRE)).toBe(true);
    expect(satisfies('14.0.0-next.0', PRE)).toBe(true);
    expect(satisfies('14.1.0-next.0', PRE)).toBe(false);
    expect(satisfies('13.2.0-next.0', '>=13.0.0 <14.0.0-0')).toBe(false);
  });

  it('refuses the prereleases of the ceiling: the ceiling is written -0', () => {
    // The ceiling's comparator has a prerelease on 14.0.0, so npm compares;
    // 14.0.0-next.0 is above 14.0.0-0.
    expect(satisfies('14.0.0-next.0', '>=13.0.0 <14.0.0-0')).toBe(false);
    expect(satisfies('14.0.0-0', '>=13.0.0 <14.0.0-0')).toBe(false);
    expect(satisfies('15.0.0-next.0', PRE)).toBe(false);
    expect(satisfies('15.0.0', PRE)).toBe(false);
  });

  it('bounds a zerover peer at the next patch', () => {
    const transport = '>=0.0.16 <0.0.17-0 || >=0.0.17-0 <0.0.18-0';
    expect(satisfies('0.0.16', transport)).toBe(true);
    expect(satisfies('0.0.17-next.0', transport)).toBe(true);
    expect(satisfies('0.0.17', transport)).toBe(true);
    expect(satisfies('0.0.18-next.0', transport)).toBe(false);
    expect(satisfies('0.0.18', transport)).toBe(false);
    expect(satisfies('0.1.0', transport)).toBe(false);
  });

  it('orders prerelease identifiers by semver precedence', () => {
    expect(satisfies('1.0.0-next.10', '>=1.0.0-next.9 <2.0.0-0')).toBe(true);
    expect(satisfies('1.0.0-next.9', '>=1.0.0-next.10 <2.0.0-0')).toBe(false);
    expect(satisfies('1.0.0-1', '>=1.0.0-a <2.0.0-0')).toBe(false);
    expect(satisfies('1.0.0-a', '>=1.0.0-a.1 <2.0.0-0')).toBe(false);
    expect(satisfies('1.0.0-a.1', '>=1.0.0-a <2.0.0-0')).toBe(true);
    expect(satisfies('1.0.0-alpha', '>=1.0.0-beta <2.0.0-0')).toBe(false);
    expect(satisfies('1.0.0-beta', '>=1.0.0-alpha <2.0.0-0')).toBe(true);
  });

  it('admits a prerelease through the ceiling as well as the floor', () => {
    expect(satisfies('2.0.0-next.2', '>=1.0.0 <2.0.0-next.5')).toBe(true);
    expect(satisfies('2.0.0-next.6', '>=1.0.0 <2.0.0-next.5')).toBe(false);
  });

  it('says nothing about a range it cannot read, or a version that does not parse', () => {
    expect(satisfies('13.0.0', '>=13.0.0')).toBeUndefined();
    expect(satisfies('13.0.0', '^13.0.0')).toBeUndefined();
    expect(satisfies('13', '>=13.0.0 <14.0.0-0')).toBeUndefined();
  });
});

describe('caretCeiling', () => {
  it("is where npm's caret stops: the next major, or the next minor or patch below 1.0.0", () => {
    expect(caretCeiling(v('13.1.0'))).toEqual(v('14.0.0-0'));
    expect(caretCeiling(v('14.0.0-next.2'))).toEqual(v('15.0.0-0'));
    expect(caretCeiling(v('0.3.1'))).toEqual(v('0.4.0-0'));
    expect(caretCeiling(v('0.0.17'))).toEqual(v('0.0.18-0'));
    expect(caretCeiling(v('0.0.17-next.1'))).toEqual(v('0.0.18-0'));
  });
});

describe('isBreakingBoundary', () => {
  it('is true for a version that may break written -0, and nothing else', () => {
    expect(isBreakingBoundary(v('14.0.0-0'))).toBe(true);
    expect(isBreakingBoundary(v('0.4.0-0'))).toBe(true);
    expect(isBreakingBoundary(v('0.0.18-0'))).toBe(true);
    // Without -0 the ceiling's own prereleases pass under includePrerelease.
    expect(isBreakingBoundary(v('14.0.0'))).toBe(false);
    expect(isBreakingBoundary(v('13.5.0-0'))).toBe(false);
    expect(isBreakingBoundary(v('0.4.1-0'))).toBe(false);
    expect(isBreakingBoundary(v('14.0.0-next.0'))).toBe(false);
    expect(isBreakingBoundary(v('14.0.0-0.1'))).toBe(false);
  });
});

describe('formatVersion', () => {
  it('writes a parsed version back', () => {
    expect(formatVersion(v('14.0.0-0'))).toBe('14.0.0-0');
    expect(formatVersion(v('0.0.17-next.1'))).toBe('0.0.17-next.1');
    expect(formatVersion(v('13.1.0'))).toBe('13.1.0');
  });
});

describe('rangeProblem', () => {
  // What every hand-written range must be on dev, in pre mode or not.
  const CORE_PRE =
    '>=13.0.0 <14.0.0-0 || >=13.0.1-0 <14.0.0-0 || >=13.1.0-0 <14.0.0-0 || >=14.0.0-0 <15.0.0-0';

  it('passes the pre-mode form and the stable form', () => {
    expect(rangeProblem(CORE_PRE, '13.0.0')).toBeNull();
    expect(rangeProblem(CORE_PRE, '14.0.0-next.3')).toBeNull();
    expect(rangeProblem('>=13.0.0 <14.0.0-0', '13.4.0')).toBeNull();
    expect(rangeProblem('>=0.0.16 <0.0.17-0 || >=0.0.17-0 <0.0.18-0', '0.0.16')).toBeNull();
    // A floor raised before the peer's version step.
    expect(rangeProblem('>=0.0.17 <0.0.18-0', '0.0.16')).toBeNull();
  });

  it('refuses a set without an upper end, or a range of another shape', () => {
    expect(rangeProblem('>=13.0.0', '13.0.0')).toMatch(/is not sets >=floor <ceiling-0/);
    expect(rangeProblem('^13.0.0', '13.0.0')).toMatch(/is not sets >=floor <ceiling-0/);
  });

  it('refuses an upper end that is not a release that may break written -0, or not above its floor', () => {
    expect(rangeProblem('>=13.0.0 <14.0.0', '13.0.0')).toMatch(/not a release that may break/);
    expect(rangeProblem('>=13.0.0 <13.5.0-0', '13.0.0')).toMatch(/not a release that may break/);
    expect(rangeProblem('>=14.0.0 <14.0.0-0', '13.0.0')).toMatch(/not above its floor/);
  });

  it("refuses a range the peer's version has outgrown", () => {
    expect(rangeProblem('>=0.0.16 <0.0.17-0', '0.0.17')).toMatch(
      /0\.0\.17 is past every upper end/
    );
  });

  it('refuses an upper end past the second release that may break after the peer', () => {
    // A next-minor ceiling on a zerover peer admits every later 0.0.x.
    expect(rangeProblem('>=0.0.16 <0.1.0-0', '0.0.16')).toMatch(
      /reaches past 0\.0\.18-0, the second release after 0\.0\.16 that may break/
    );
    expect(rangeProblem('>=13.0.0 <16.0.0-0', '13.2.0')).toMatch(/reaches past 15\.0\.0-0/);
  });

  it('holds the limit while the peer is at a prerelease of its next major', () => {
    // From 14.0.0-next.0 alone the limit would be 16.0.0-0, and a set up to
    // 16 would admit 15.x, which nothing was tested against. Here a floor
    // raised to 14.0.0 ahead of its release, with a ceiling two majors on.
    expect(rangeProblem('>=13.0.0 <14.0.0-0 || >=14.0.0 <16.0.0-0', '14.0.0-next.0')).toMatch(
      /reaches past 15\.0\.0-0, the release that may break after the range's lowest upper end, 14\.0\.0-0/
    );
    // A collapse that spans two majors keeps its ceiling.
    expect(rangeProblem('>=13.0.0 <15.0.0-0', '14.3.1')).toBeNull();
    expect(
      rangeProblem(
        '>=13.0.0 <15.0.0-0 || >=14.0.1-0 <15.0.0-0 || >=15.0.0-0 <16.0.0-0',
        '15.0.0-next.0'
      )
    ).toBeNull();
  });

  it('refuses a set reaching past the next breaking release while the peer is at a prerelease', () => {
    expect(rangeProblem('>=13.0.0 <16.0.0-0', '14.0.0-next.0')).toMatch(
      /reaches past 14\.0\.0-0, where the stable versions below 14\.0\.0-next\.0 stop/
    );
    expect(rangeProblem('>=13.0.0 <16.0.0-0 || >=14.0.0-0 <15.0.0-0', '14.0.0-next.0')).toMatch(
      /reaches past 14\.0\.0-0/
    );
    expect(rangeProblem('>=13.0.0 <15.0.0-0', '13.1.0-next.2')).toMatch(/reaches past 14\.0\.0-0/);
    // Legitimate: a collapse across two majors plus pre enter, at each coming line.
    const collapsed =
      '>=13.0.0 <15.0.0-0 || >=14.0.1-0 <15.0.0-0 || >=14.1.0-0 <15.0.0-0 || >=15.0.0-0 <16.0.0-0';
    for (const version of ['14.0.0', '14.0.1-next.0', '14.1.0-next.3', '15.0.0-next.0']) {
      expect(rangeProblem(collapsed, version)).toBeNull();
    }
    // Legitimate: a floor raised to the coming version, and transport after a collapse.
    expect(rangeProblem('>=0.0.17 <0.0.18-0', '0.0.17-next.0')).toBeNull();
    expect(rangeProblem('>=0.0.16 <0.0.18-0 || >=0.0.18-0 <0.0.19-0', '0.0.18-next.4')).toBeNull();
  });

  it('refuses a set on a prerelease floor that reaches past where a caret on the floor stops', () => {
    expect(rangeProblem('>=13.0.0 <14.0.0-0 || >=14.0.0-0 <16.0.0-0', '14.0.0-next.0')).toMatch(
      /the set from 14\.0\.0-0 reaches past 15\.0\.0-0/
    );
    expect(rangeProblem('>=0.0.16 <0.0.17-0 || >=0.0.17-0 <0.0.19-0', '0.0.16')).toMatch(
      /the set from 0\.0\.17-0 reaches past 0\.0\.18-0/
    );
  });

  it('says so when the peer version does not parse', () => {
    expect(rangeProblem('>=13.0.0 <14.0.0-0', 'x')).toMatch(/version "x" does not parse/);
  });
});

describe('stableRangeProblems', () => {
  // The working tree after `pre exit`, the version run and the ranges set
  // to their stable form; `before` is the last stable release (origin/main).
  const pkg = (name: string, version: string, peerDependencies: Record<string, string> = {}) => ({
    name,
    manifest: { name, version, peerDependencies },
  });
  const run = (now: ReturnType<typeof pkg>[], before: ReturnType<typeof pkg>[]) =>
    stableRangeProblems(
      now,
      (name) => before.find((entry) => entry.name === name)?.manifest ?? null
    );

  const BEFORE = [
    pkg('@dawcore/transport', '0.0.16'),
    pkg('@dawcore/components', '0.0.39', { '@dawcore/transport': '>=0.0.16 <0.0.17-0' }),
  ];

  it('passes a range that admits the version released beside it, on a dependent with a new version', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/components', '0.0.40', { '@dawcore/transport': '>=0.0.16 <0.0.18-0' }),
    ];
    expect(run(now, BEFORE)).toEqual([]);
  });

  it('passes an unchanged range on a dependent with no new version', () => {
    const now = [pkg('@dawcore/transport', '0.0.16'), BEFORE[1]];
    expect(run(now, BEFORE)).toEqual([]);
  });

  it('refuses a widened range on a dependent the release does not version', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/components', '0.0.39', { '@dawcore/transport': '>=0.0.16 <0.0.18-0' }),
    ];
    expect(run(now, BEFORE)).toEqual([
      '@dawcore/components: its range on @dawcore/transport changed (">=0.0.16 <0.0.17-0" -> ">=0.0.16 <0.0.18-0") but its version did not (0.0.39): the new range would not be published. Add a patch changeset for @dawcore/components and run the version step again',
    ]);
  });

  it('refuses a range that does not admit the version released beside it', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/components', '0.0.40', { '@dawcore/transport': '>=0.0.16 <0.0.17-0' }),
    ];
    expect(run(now, BEFORE)).toEqual([
      '@dawcore/components: its range on @dawcore/transport, ">=0.0.16 <0.0.17-0", does not admit 0.0.17, the version released beside it',
    ]);
  });

  it('refuses a range left in its pre-mode form, or without an upper end', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/components', '0.0.40', {
        '@dawcore/transport': '>=0.0.16 <0.0.17-0 || >=0.0.17-0 <0.0.18-0',
      }),
      pkg('@waveform-playlist/engine', '15.0.0', { '@dawcore/transport': '>=0.0.17' }),
    ];
    const problems = run(now, BEFORE);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(
      /^@dawcore\/components: its range on @dawcore\/transport, ".*", is not one set >=floor <ceiling-0 on stable versions/
    );
    expect(problems[1]).toMatch(
      /^@waveform-playlist\/engine: its range on @dawcore\/transport, ">=0.0.17", is not one set/
    );
  });

  it('refuses a floor on a prerelease or a ceiling that is not a release that may break', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/components', '0.0.40', { '@dawcore/transport': '>=0.0.17-0 <0.0.18-0' }),
      pkg('@waveform-playlist/engine', '15.0.0', { '@dawcore/transport': '>=0.0.16 <0.0.18' }),
    ];
    expect(run(now, BEFORE)).toHaveLength(2);
  });

  it('leaves workspace ranges and ranges on packages from outside the repository alone', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/components', '0.0.40', {
        '@dawcore/transport': 'workspace:*',
        tone: '>=15.0.0',
      }),
    ];
    expect(run(now, BEFORE)).toEqual([]);
  });

  it('refuses an upper end past where a caret on the released version stops', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/components', '0.0.40', { '@dawcore/transport': '>=0.0.16 <0.0.19-0' }),
    ];
    expect(run(now, BEFORE)).toEqual([
      '@dawcore/components: its range on @dawcore/transport, ">=0.0.16 <0.0.19-0", reaches past 0.0.18-0, where a caret on 0.0.17, the version released beside it, stops',
    ]);
  });

  it('checks a range in dependencies as it checks a peer range', () => {
    const before = [
      pkg('@dawcore/transport', '0.0.16'),
      {
        name: 'x',
        manifest: {
          name: 'x',
          version: '1.0.0',
          dependencies: { '@dawcore/transport': '>=0.0.16 <0.0.17-0' },
        },
      },
    ];
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      {
        name: 'x',
        manifest: {
          name: 'x',
          version: '1.0.0',
          dependencies: { '@dawcore/transport': '>=0.0.16 <0.0.18-0' },
        },
      },
    ];
    expect(
      stableRangeProblems(now, (name) => before.find((e) => e.name === name)?.manifest ?? null)
    ).toEqual([
      'x: its range on @dawcore/transport changed (">=0.0.16 <0.0.17-0" -> ">=0.0.16 <0.0.18-0") but its version did not (1.0.0): the new range would not be published. Add a patch changeset for x and run the version step again',
    ]);
  });

  it('names a range the last stable release did not have as (none)', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.16'),
      pkg('@dawcore/midi', '0.0.6'),
      pkg('@dawcore/components', '0.0.39', {
        '@dawcore/transport': '>=0.0.16 <0.0.17-0',
        '@dawcore/midi': '>=0.0.6 <0.0.7-0',
      }),
    ];
    expect(run(now, BEFORE)).toEqual([
      '@dawcore/components: its range on @dawcore/midi changed ("(none)" -> ">=0.0.6 <0.0.7-0") but its version did not (0.0.39): the new range would not be published. Add a patch changeset for @dawcore/components and run the version step again',
    ]);
  });

  it('passes a range of a package the last stable release did not have', () => {
    const now = [
      pkg('@dawcore/transport', '0.0.17'),
      pkg('@dawcore/new', '0.0.1', { '@dawcore/transport': '>=0.0.17 <0.0.18-0' }),
    ];
    expect(run(now, BEFORE)).toEqual([]);
  });
});
