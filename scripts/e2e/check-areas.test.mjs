import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProblems, flattenSpecs } from './check-areas.mjs';

const SURFACES = ['react', 'webcomponents'];
const SURFACE_SERVER = { react: 'website', webcomponents: 'dawcore-native' };
const AREAS = {
  react: { servers: ['website'], routes: [] },
  webcomponents: { servers: ['dawcore-native'], routes: [] },
  midi: { servers: ['website'], routes: [] },
  recording: { servers: ['website'], routes: [] },
};
const table = { areas: AREAS, surfaces: SURFACES, surfaceServer: SURFACE_SERVER };

const at = (tags, title = 'a test') => ({ file: 'x.spec.ts', title, tags });
// Tests that use every server each area lists, so only the case under test reports.
const base = [at(['react', 'midi']), at(['react', 'recording']), at(['webcomponents'])];

test('a correctly tagged suite has no problem', () => {
  assert.deepEqual(findProblems(base, table), []);
});

test('a test without a surface tag is reported with its file and title', () => {
  const problems = findProblems([...base, at(['midi'], 'plays a note')], table);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /x\.spec\.ts.*plays a note.*no surface tag/);
});

test('a test with both surface tags is reported', () => {
  const problems = findProblems([...base, at(['react', 'webcomponents'])], table);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /two surface tags/);
});

test('a tag the table does not hold is reported', () => {
  const problems = findProblems([...base, at(['react', 'mobile'])], table);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /unknown tag @mobile/);
});

test('an area that does not list a server one of its tests needs is reported once', () => {
  const tests = [...base, at(['webcomponents', 'recording']), at(['webcomponents', 'recording'])];
  const problems = findProblems(tests, table);
  assert.deepEqual(problems, [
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

test('flattenSpecs reads nested suites and strips the @ from tags', () => {
  const report = {
    suites: [
      {
        file: 'a.spec.ts',
        specs: [{ title: 'top', file: 'a.spec.ts', tags: ['@react'] }],
        suites: [
          {
            title: 'group',
            specs: [{ title: 'inner', file: 'a.spec.ts', tags: ['react', '@midi'] }],
            suites: [{ title: 'deep', specs: [{ title: 'x', file: 'a.spec.ts', tags: [] }] }],
          },
        ],
      },
    ],
  };
  assert.deepEqual(flattenSpecs(report), [
    { file: 'a.spec.ts', title: 'top', tags: ['react'] },
    { file: 'a.spec.ts', title: 'inner', tags: ['react', 'midi'] },
    { file: 'a.spec.ts', title: 'x', tags: [] },
  ]);
});
