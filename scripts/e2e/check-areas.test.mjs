import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkListing,
  describeListFailure,
  findProblems,
  findSourceProblems,
  flattenSpecs,
  listSuite,
  run,
} from './check-areas.mjs';

const SURFACES = ['react', 'webcomponents'];
const SURFACE_SERVER = { react: 'website', webcomponents: 'dawcore-native' };
const AREAS = {
  react: { servers: ['website'], routes: ['/examples/midi', '/examples/recording'] },
  webcomponents: { servers: ['dawcore-native'], routes: [] },
  midi: { servers: ['website'], routes: ['/examples/midi'] },
  recording: { servers: ['website'], routes: ['/examples/recording'] },
};
const table = { areas: AREAS, surfaces: SURFACES, surfaceServer: SURFACE_SERVER };

const at = (tags, title = 'a test', file = 'x.spec.ts') => ({
  file,
  line: 7,
  titles: ['a group', title],
  tags,
});
// Tests that use every server each area lists, so only the case under test reports.
const base = [at(['react', 'midi']), at(['react', 'recording']), at(['webcomponents'])];

test('a correctly tagged suite has no problem', () => {
  assert.deepEqual(findProblems(base, table), []);
});

test('a test without a surface tag is reported with its file, line and title path', () => {
  const problems = findProblems([...base, at(['midi'], 'plays a note')], table);
  assert.deepEqual(problems, [
    'e2e/x.spec.ts:7 "a group › plays a note": no surface tag (@react or @webcomponents)',
  ]);
});

test('a test with both surface tags is reported', () => {
  const problems = findProblems([...base, at(['react', 'webcomponents'])], table);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /two surface tags/);
});

test('a tag the table does not hold is reported, a name inherited from Object too', () => {
  const problems = findProblems([...base, at(['react', 'mobile', 'constructor'])], table);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /unknown tag @mobile/);
  assert.match(problems[1], /unknown tag @constructor/);
});

test('an unknown tag is reported beside a surface problem on the same test', () => {
  const none = findProblems([...base, at(['mobile'])], table);
  assert.equal(none.length, 2);
  assert.match(none[0], /unknown tag @mobile/);
  assert.match(none[1], /no surface tag/);
  const two = findProblems([...base, at(['react', 'webcomponents', 'mobile'])], table);
  assert.equal(two.length, 2);
  assert.match(two[0], /unknown tag @mobile/);
  assert.match(two[1], /two surface tags/);
});

test('an @ in a title is refused: Playwright would read it as a tag', () => {
  const inTest = { ...at(['react', 'midi']), titles: ['a group', 'like the @react one'] };
  const inGroup = { ...at(['react', 'midi']), titles: ['mail a@b.c', 'a test'] };
  const problems = findProblems([...base, inTest, inGroup], table);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /like the @react one.*an @ in a title/);
  assert.match(problems[1], /mail a@b\.c.*an @ in a title/);
});

test('an area that does not list a server one of its tests needs is reported once', () => {
  const tests = [...base, at(['webcomponents', 'recording']), at(['webcomponents', 'recording'])];
  assert.deepEqual(findProblems(tests, table), [
    'the area recording does not list the server dawcore-native, which a test tagged @recording needs',
  ]);
});

test('an area that lists a server none of its tests needs is reported', () => {
  const wide = {
    ...table,
    areas: { ...AREAS, recording: { servers: ['website', 'dawcore-native'], routes: [] } },
  };
  assert.deepEqual(findProblems(base, wide), [
    'the area recording lists the server dawcore-native but no test tagged @recording needs it',
  ]);
});

test('an area no test carries is reported', () => {
  const problems = findProblems([at(['react', 'midi']), at(['webcomponents'])], table);
  assert.deepEqual(problems, ['no test is tagged @recording']);
});

test('flattenSpecs reads every spec of nested suites, with its title path, and strips the @', () => {
  const report = {
    suites: [
      {
        title: 'a.spec.ts',
        file: 'a.spec.ts',
        specs: [
          { title: 'top', file: 'a.spec.ts', line: 3, tags: ['@react'] },
          { title: 'top 2', file: 'a.spec.ts', line: 5, tags: ['@react'] },
        ],
        suites: [
          {
            title: 'group',
            specs: [{ title: 'inner', file: 'a.spec.ts', line: 9, tags: ['react', '@midi'] }],
            suites: [
              { title: 'deep', specs: [{ title: 'x', file: 'a.spec.ts', line: 12, tags: [] }] },
            ],
          },
        ],
      },
    ],
  };
  assert.deepEqual(flattenSpecs(report), [
    { file: 'a.spec.ts', line: 3, titles: ['top'], tags: ['react'] },
    { file: 'a.spec.ts', line: 5, titles: ['top 2'], tags: ['react'] },
    { file: 'a.spec.ts', line: 9, titles: ['group', 'inner'], tags: ['react', 'midi'] },
    { file: 'a.spec.ts', line: 12, titles: ['group', 'deep', 'x'], tags: [] },
  ]);
});

// --- what the spec's text says ---

const REACT_SRC = 'await page.goto(`${baseURL}/examples/midi`);';
const WC_SRC = "const BASE = process.env.DAWCORE_NATIVE_URL ?? '';";
const sources = {
  'x.spec.ts': REACT_SRC + '\n await page.goto(`${baseURL}/examples/recording`);',
  'wc.spec.ts': WC_SRC,
};
const tests = [
  at(['react', 'midi']),
  at(['react', 'recording']),
  at(['webcomponents'], 'a test', 'wc.spec.ts'),
];

test('specs whose text agrees with their tags have no source problem', () => {
  assert.deepEqual(findSourceProblems(tests, sources, table), []);
});

test('a @react test in a spec that never reads baseURL is reported', () => {
  const wrong = [...tests, at(['react'], 'mistagged', 'wc.spec.ts')];
  assert.deepEqual(findSourceProblems(wrong, sources, table), [
    'e2e/wc.spec.ts holds a test tagged @react and never reads baseURL: it cannot load a page of the website',
  ]);
});

test('a @webcomponents test in a spec that never reads DAWCORE_NATIVE_URL is reported', () => {
  const wrong = [...tests, at(['webcomponents'], 'mistagged')];
  assert.deepEqual(findSourceProblems(wrong, sources, table), [
    'e2e/x.spec.ts holds a test tagged @webcomponents and never reads DAWCORE_NATIVE_URL: it cannot load a page of the Vite example',
  ]);
});

test('a page a spec opens that react does not list is reported', () => {
  const more = {
    ...sources,
    'x.spec.ts': sources['x.spec.ts'] + ' goto(`${baseURL}/examples/new-page`)',
  };
  assert.deepEqual(findSourceProblems(tests, more, table), [
    'e2e/x.spec.ts opens /examples/new-page, which the area react does not list in e2e/areas.ts',
  ]);
});

test('a page opened by a spec whose every test carries a feature must be in that feature', () => {
  const midiOnly = [at(['react', 'midi'], 'a', 'm.spec.ts'), ...tests];
  const src = {
    ...sources,
    'm.spec.ts': 'goto(`${baseURL}/examples/midi`); goto(`${baseURL}/examples/recording`)',
  };
  assert.deepEqual(findSourceProblems(midiOnly, src, table), [
    'e2e/m.spec.ts opens /examples/recording, which the area midi does not list in e2e/areas.ts',
  ]);
});

test('a route of a feature that none of its specs opens is reported', () => {
  const wide = {
    ...table,
    areas: {
      ...AREAS,
      midi: { servers: ['website'], routes: ['/examples/midi', '/examples/recording'] },
    },
  };
  const split = [
    at(['react', 'midi'], 'a', 'm.spec.ts'),
    at(['react', 'recording'], 'b', 'r.spec.ts'),
    at(['webcomponents'], 'c', 'wc.spec.ts'),
  ];
  const src = {
    'm.spec.ts': 'goto(`${baseURL}/examples/midi`)',
    'r.spec.ts': 'goto(`${baseURL}/examples/recording`)',
    'wc.spec.ts': WC_SRC,
  };
  assert.deepEqual(findSourceProblems(split, src, wide), [
    'the area midi lists /examples/recording but no spec with a test tagged @midi opens it',
  ]);
});

test('a spec that reads AREAS.react.routes opens every route react lists', () => {
  const all = [
    at(['react', 'midi'], 'a', 'all.spec.ts'),
    at(['react', 'recording'], 'b', 'r.spec.ts'),
    at(['webcomponents'], 'c', 'wc.spec.ts'),
  ];
  const src = {
    'all.spec.ts': 'for (const r of AREAS.react.routes) goto(`${baseURL}${r}`)',
    'r.spec.ts': 'goto(`${baseURL}/examples/recording`)',
    'wc.spec.ts': WC_SRC,
  };
  // Every test of the spec carries midi, so midi must list every route react lists.
  assert.deepEqual(findSourceProblems(all, src, table), [
    'e2e/all.spec.ts opens /examples/recording, which the area midi does not list in e2e/areas.ts',
  ]);
  const wide = {
    ...table,
    areas: {
      ...AREAS,
      midi: { servers: ['website'], routes: ['/examples/midi', '/examples/recording'] },
    },
  };
  // A feature that lists them all is satisfied: the spec opens each of them.
  assert.deepEqual(findSourceProblems(all, src, wide), []);
});

test('text that is not a page of the site is not read as a route', () => {
  const src = {
    ...sources,
    'x.spec.ts':
      sources['x.spec.ts'] +
      ' // website/src/components/examples/demo.ts and ${baseURL}/examples/${route}',
  };
  assert.deepEqual(findSourceProblems(tests, src, table), []);
});

// --- the whole check ---

const spec = (title, line, tags) => ({ title, file: 'x.spec.ts', line, tags });
const goodReport = {
  errors: [],
  suites: [
    {
      title: 'x.spec.ts',
      file: 'x.spec.ts',
      specs: [spec('a', 1, ['@react', '@midi']), spec('b', 2, ['@react', '@recording'])],
    },
    {
      title: 'wc.spec.ts',
      file: 'wc.spec.ts',
      specs: [{ ...spec('c', 3, ['@webcomponents']), file: 'wc.spec.ts' }],
    },
  ],
};

test('checkListing: a good suite exits 0 and says how many tests it read', () => {
  const result = checkListing({ report: goodReport, sources, table });
  assert.equal(result.code, 0);
  assert.deepEqual(result.lines, ['check-areas: 3 tests, every one with its surface tag']);
});

test('checkListing: a problem exits 1 and is printed with the count', () => {
  const report = structuredClone(goodReport);
  report.suites[0].specs.push(spec('untagged', 9, []));
  const result = checkListing({ report, sources, table });
  assert.equal(result.code, 1);
  assert.equal(result.lines.length, 2);
  assert.match(result.lines[0], /e2e\/x\.spec\.ts:9 "untagged": no surface tag/);
  assert.equal(result.lines[1], 'check-areas: 1 problem(s) in 4 tests');
});

test('checkListing: a source problem exits 1 too', () => {
  const result = checkListing({
    report: goodReport,
    sources: { ...sources, 'wc.spec.ts': '' },
    table,
  });
  assert.equal(result.code, 1);
  assert.match(result.lines[0], /never reads DAWCORE_NATIVE_URL/);
});

test('checkListing: an empty listing exits 1', () => {
  const result = checkListing({ report: { errors: [], suites: [] }, sources: {}, table });
  assert.equal(result.code, 1);
  assert.deepEqual(result.lines, ['check-areas: playwright listed no tests']);
});

test('checkListing: errors in the report exit 1 with each message and place', () => {
  const report = {
    suites: [],
    errors: [
      { message: 'SyntaxError: nope', location: { file: '/r/e2e/a.spec.ts', line: 4, column: 2 } },
    ],
  };
  const result = checkListing({ report, sources: {}, table });
  assert.equal(result.code, 1);
  assert.deepEqual(result.lines, [
    'check-areas: playwright could not list the suite:',
    '/r/e2e/a.spec.ts:4: SyntaxError: nope',
  ]);
});

test('describeListFailure reads the errors out of the JSON a failed listing printed', () => {
  const stdout = JSON.stringify({
    errors: [{ message: 'focused item found', location: { file: '/r/e2e/a.spec.ts', line: 4 } }],
  });
  assert.deepEqual(describeListFailure({ stdout, stderr: '', message: 'Command failed' }), [
    'check-areas: playwright could not list the suite:',
    '/r/e2e/a.spec.ts:4: focused item found',
  ]);
});

test('describeListFailure falls back to what the command printed when it is not JSON', () => {
  const lines = describeListFailure({
    stdout: 'hello {',
    stderr: 'boom',
    message: 'Command failed: x',
  });
  assert.deepEqual(lines, [
    'check-areas: playwright test --list did not print a JSON report (Command failed: x)',
    'stdout: hello {',
    'stderr: boom',
  ]);
});

test('a page name with a digit is read whole, and a page opened twice is reported once', () => {
  const twice = ' goto(`${baseURL}/examples/web3-demo`); goto(`${baseURL}/examples/web3-demo`)';
  const more = { ...sources, 'x.spec.ts': sources['x.spec.ts'] + twice };
  assert.deepEqual(findSourceProblems(tests, more, table), [
    'e2e/x.spec.ts opens /examples/web3-demo, which the area react does not list in e2e/areas.ts',
  ]);
});

test('a surface may list a page no spec names literally (one opened through a variable)', () => {
  const wide = {
    ...table,
    areas: {
      ...AREAS,
      react: { servers: ['website'], routes: [...AREAS.react.routes, '/examples/looped'] },
    },
  };
  assert.deepEqual(findSourceProblems(tests, sources, wide), []);
});

test('an error without a message is printed as it is', () => {
  const result = checkListing({ report: { errors: [{ value: 'odd' }] }, sources: {}, table });
  assert.deepEqual(result.lines, [
    'check-areas: playwright could not list the suite:',
    '{"value":"odd"}',
  ]);
});

// --- the command and the files, handed in ---

test('listSuite does not pass on the variables that change what the listing prints', () => {
  let seen;
  const exec = (env) => {
    seen = env;
    return JSON.stringify(goodReport);
  };
  const listed = listSuite(exec, {
    PATH: '/bin',
    E2E_AREA: 'midi',
    PLAYWRIGHT_JSON_OUTPUT_FILE: '/dev/null',
    PLAYWRIGHT_JSON_OUTPUT_NAME: 'x.json',
  });
  assert.deepEqual(seen, { PATH: '/bin' });
  assert.deepEqual(listed, { report: goodReport });
});

test('listSuite reads the errors of a listing that exited non-zero from its stdout', () => {
  const exec = () => {
    const err = new Error('Command failed: pnpm exec playwright\nmore');
    err.stdout = JSON.stringify({
      errors: [{ message: 'SyntaxError: nope', location: { file: '/r/e2e/a.spec.ts', line: 4 } }],
    });
    err.stderr = '';
    throw err;
  };
  assert.deepEqual(listSuite(exec, {}), {
    failure: [
      'check-areas: playwright could not list the suite:',
      '/r/e2e/a.spec.ts:4: SyntaxError: nope',
    ],
  });
});

test('listSuite says so when the command printed something that is not JSON', () => {
  const listed = listSuite(() => 'hello {', {});
  assert.equal(listed.failure.length, 3);
  assert.match(listed.failure[0], /did not print a JSON report/);
  assert.equal(listed.failure[1], 'stdout: hello {');
});

test('run: a failed listing exits 1 with its errors', () => {
  const exec = () => {
    const err = new Error('Command failed');
    err.stdout = JSON.stringify({ errors: [{ message: 'boom' }] });
    throw err;
  };
  const result = run({ exec, env: {}, read: () => '', table });
  assert.deepEqual(result, {
    code: 1,
    lines: ['check-areas: playwright could not list the suite:', 'boom'],
  });
});

test('run: reads each listed spec once and checks it', () => {
  const asked = [];
  const read = (file) => {
    asked.push(file);
    return sources[file];
  };
  const good = run({ exec: () => JSON.stringify(goodReport), env: {}, read, table });
  assert.deepEqual(asked, ['x.spec.ts', 'wc.spec.ts']);
  assert.deepEqual(good, {
    code: 0,
    lines: ['check-areas: 3 tests, every one with its surface tag'],
  });
  const bad = run({ exec: () => JSON.stringify(goodReport), env: {}, read: () => '', table });
  assert.equal(bad.code, 1);
});
